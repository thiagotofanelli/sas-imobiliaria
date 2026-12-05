import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  agencies,
  agencyNotificationSettings,
  chargeDispatches,
  charges,
  contracts,
  people,
} from '../db/schema.ts';
import { decryptSecret, normalizeDigits } from '../lib/crypto.ts';

export type DispatchTriggerType =
  | 'auto_monthly'
  | 'reminder'
  | 'overdue'
  | 'manual'
  | 'receipt'
  | 'receipt_manual';

export const DEFAULT_WHATSAPP_MESSAGE_TEMPLATE = `*COBRANÇA PIX*
{{imobiliaria}}
────────────────────

Olá, *{{cliente}}*!

Segue sua cobrança via Pix:

• *Referência:* {{descricao}}
• *Valor:* {{valor}}
• *Vencimento:* {{vencimento}}

*Pix Copia e Cola*
_Copie o código abaixo e pague no app do seu banco:_

\`\`\`{{pix_copia_cola}}\`\`\`

────────────────────
Qualquer dúvida, estamos à disposição.
_{{imobiliaria}}_`;

export const DEFAULT_RECEIPT_WHATSAPP_MESSAGE_TEMPLATE = `*COMPROVANTE DE PAGAMENTO*
{{imobiliaria}}
────────────────────

Olá, *{{cliente}}*!

Confirmamos o recebimento do seu pagamento via Pix.

• *Comprovante:* #{{codigo_cobranca}}
• *Referência:* {{descricao}}
• *Valor pago:* {{valor_pago}}
• *Data:* {{data_pagamento}}

────────────────────
Obrigado pela pontualidade!
_{{imobiliaria}}_`;

function formatBRL(cents: number): string {
  return (Number(cents || 0) / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function formatDateBr(iso?: string | Date | null): string {
  if (!iso) return '—';
  if (iso instanceof Date) {
    return iso.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
  }
  const clean = String(iso).slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function isSafeWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function normalizeBrWhatsappPhone(raw?: string | null): string {
  const digits = normalizeDigits(raw);
  if (!digits) return '';
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

function interpolateTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_, key: string) => {
    return vars[key.toLowerCase()] ?? '';
  });
}

async function loadChargeContext(agencyId: number, chargeId: number) {
  const [chg] = await db
    .select()
    .from(charges)
    .where(and(eq(charges.agencyId, agencyId), eq(charges.id, chargeId)))
    .limit(1);

  if (!chg) {
    throw new Error('Cobrança não encontrada.');
  }

  const [[agency], [payer], [contract], [settings]] = await Promise.all([
    db.select().from(agencies).where(eq(agencies.id, agencyId)).limit(1),
    db
      .select()
      .from(people)
      .where(and(eq(people.agencyId, agencyId), eq(people.id, chg.payerPersonId)))
      .limit(1),
    chg.contractId
      ? db
          .select({ code: contracts.code })
          .from(contracts)
          .where(and(eq(contracts.agencyId, agencyId), eq(contracts.id, chg.contractId)))
          .limit(1)
      : Promise.resolve([undefined]),
    db
      .select()
      .from(agencyNotificationSettings)
      .where(eq(agencyNotificationSettings.agencyId, agencyId))
      .limit(1),
  ]);

  if (!agency) {
    throw new Error('Imobiliária não encontrada.');
  }

  const pixKey =
    agency.receivingPixKey?.trim() ||
    (agency.cnpj ? agency.cnpj.replace(/\D+/g, '') : '') ||
    agency.email?.trim() ||
    'Não configurada';

  const vars: Record<string, string> = {
    cliente: payer?.fullName || 'Cliente',
    descricao: chg.description || 'Cobrança Pix',
    valor: formatBRL(chg.amountCents),
    valor_pago: formatBRL(chg.paidAmountCents > 0 ? chg.paidAmountCents : chg.amountCents),
    vencimento: formatDateBr(chg.dueDate),
    data_pagamento: formatDateBr(chg.paidAt || new Date()),
    contrato: contract?.code || 'Avulso',
    codigo_cobranca: String(chg.id),
    pix_copia_cola: chg.pixCopyPaste || '(Configure sua chave Pix nas configurações)',
    chave_pix: pixKey,
    imobiliaria: agency.name,
  };

  return { chg, agency, payer, contract, settings: settings ?? null, vars };
}

async function logDispatch(params: {
  agencyId: number;
  chargeId: number;
  triggerType: DispatchTriggerType;
  recipient: string;
  status: 'sent' | 'failed' | 'skipped';
  errorMessage?: string | null;
}) {
  await db.insert(chargeDispatches).values({
    agencyId: params.agencyId,
    chargeId: params.chargeId,
    channel: 'whatsapp',
    triggerType: params.triggerType,
    recipient: params.recipient || '—',
    status: params.status,
    errorMessage: params.errorMessage ? params.errorMessage.slice(0, 500) : null,
  });
}

async function hasAlreadySent(
  agencyId: number,
  chargeId: number,
  triggerType: DispatchTriggerType,
): Promise<boolean> {
  const [found] = await db
    .select({ id: chargeDispatches.id })
    .from(chargeDispatches)
    .where(
      and(
        eq(chargeDispatches.agencyId, agencyId),
        eq(chargeDispatches.chargeId, chargeId),
        eq(chargeDispatches.channel, 'whatsapp'),
        eq(chargeDispatches.triggerType, triggerType),
        eq(chargeDispatches.status, 'sent'),
      ),
    )
    .limit(1);
  return Boolean(found);
}

async function postWhatsappViaProvider(params: {
  settings: typeof agencyNotificationSettings.$inferSelect;
  phoneDigits: string;
  recipientName: string;
  message: string;
  event: 'charge' | 'receipt' | 'test';
  meta?: Record<string, unknown>;
}) {
  const { settings, phoneDigits, recipientName, message, event, meta } = params;
  const provider = settings.whatsappProvider || 'none';
  if (provider === 'none') {
    throw new Error(
      'API de WhatsApp não configurada. Use o envio em 1 clique pelo WhatsApp ou configure em Configurações → WhatsApp Automático.',
    );
  }
  const rawUrl = settings.whatsappApiUrl?.trim() || '';
  if (!rawUrl || !isSafeWebhookUrl(rawUrl)) {
    throw new Error('URL da API de WhatsApp inválida. Informe uma URL HTTPS pública.');
  }

  const token = settings.whatsappApiTokenEnc ? decryptSecret(settings.whatsappApiTokenEnc) : '';
  const baseUrl = rawUrl.replace(/\/+$/, '');

  let targetUrl = baseUrl;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  let body: Record<string, unknown>;

  if (provider === 'evolution') {
    const instance = encodeURIComponent((settings.whatsappInstanceName || 'default').trim());
    targetUrl = `${baseUrl}/message/sendText/${instance}`;
    if (token) headers['apikey'] = token;
    body = {
      number: phoneDigits,
      text: message,
      textMessage: { text: message },
    };
  } else if (provider === 'zapi') {
    targetUrl = baseUrl.endsWith('/send-text') ? baseUrl : `${baseUrl}/send-text`;
    if (token) headers['Client-Token'] = token;
    body = {
      phone: phoneDigits,
      message,
    };
  } else {
    if (token) headers['Authorization'] = `Bearer ${token}`;
    body = {
      event,
      channel: 'whatsapp',
      phone: phoneDigits,
      recipientName,
      message,
      ...(meta || {}),
    };
  }

  const response = await fetch(targetUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(
      `API WhatsApp retornou HTTP ${response.status}${errText ? `: ${errText.slice(0, 180)}` : ''}`,
    );
  }
}

export async function sendChargeWhatsapp(params: {
  agencyId: number;
  chargeId: number;
  triggerType: DispatchTriggerType;
  isReceipt?: boolean;
  overridePhone?: string | null;
}): Promise<{ ok: boolean; recipient: string; error?: string; fallbackWaUrl?: string }> {
  const { agencyId, chargeId, triggerType, isReceipt = false } = params;
  const { chg, agency, payer, settings, vars } = await loadChargeContext(agencyId, chargeId);
  const phoneDigits = normalizeBrWhatsappPhone(
    params.overridePhone || payer?.whatsapp || payer?.phone || '',
  );

  const msgTpl = isReceipt
    ? settings?.receiptWhatsappMessageTemplate?.trim() || DEFAULT_RECEIPT_WHATSAPP_MESSAGE_TEMPLATE
    : settings?.whatsappMessageTemplate?.trim() || DEFAULT_WHATSAPP_MESSAGE_TEMPLATE;
  const message = interpolateTemplate(msgTpl, vars);
  const fallbackWaUrl = phoneDigits
    ? `https://api.whatsapp.com/send?phone=${phoneDigits}&text=${encodeURIComponent(message)}`
    : undefined;

  if (!phoneDigits || phoneDigits.length < 10) {
    const msg = 'Cliente sem WhatsApp/telefone cadastrado.';
    await logDispatch({
      agencyId,
      chargeId,
      triggerType,
      recipient: phoneDigits || 'sem-whatsapp',
      status: 'failed',
      errorMessage: msg,
    });
    return { ok: false, recipient: phoneDigits, error: msg };
  }

  if (!settings || settings.whatsappProvider === 'none') {
    const msg = 'API de WhatsApp não configurada (use o link direto do WhatsApp).';
    return { ok: false, recipient: phoneDigits, error: msg, fallbackWaUrl };
  }

  try {
    await postWhatsappViaProvider({
      settings,
      phoneDigits,
      recipientName: vars.cliente,
      message,
      event: isReceipt ? 'receipt' : 'charge',
      meta: {
        chargeId: chg.id,
        description: chg.description,
        amountCents: chg.amountCents,
        paidAmountCents: chg.paidAmountCents,
        dueDate: chg.dueDate,
        paidAt: chg.paidAt ? new Date(chg.paidAt).toISOString() : null,
        pixCopyPaste: isReceipt ? null : chg.pixCopyPaste,
        agencyName: agency.name,
      },
    });

    await logDispatch({
      agencyId,
      chargeId,
      triggerType,
      recipient: phoneDigits,
      status: 'sent',
    });
    return { ok: true, recipient: phoneDigits };
  } catch (err: any) {
    const msg = err?.message || 'Erro ao enviar WhatsApp.';
    await logDispatch({
      agencyId,
      chargeId,
      triggerType,
      recipient: phoneDigits,
      status: 'failed',
      errorMessage: msg,
    });
    return { ok: false, recipient: phoneDigits, error: msg, fallbackWaUrl };
  }
}

export async function dispatchChargeNotifications(
  agencyId: number,
  chargeId: number,
  triggerType: 'auto_monthly' | 'reminder' | 'overdue',
): Promise<{ whatsappSent: boolean }> {
  const [settings] = await db
    .select()
    .from(agencyNotificationSettings)
    .where(eq(agencyNotificationSettings.agencyId, agencyId))
    .limit(1);

  if (!settings || !settings.autoSendWhatsapp) return { whatsappSent: false };
  if (triggerType === 'auto_monthly' && !settings.sendOnGenerate) return { whatsappSent: false };
  if (triggerType === 'overdue' && !settings.sendOverdueReminder) return { whatsappSent: false };
  if (settings.whatsappProvider === 'none' || !settings.whatsappApiUrl) {
    return { whatsappSent: false };
  }

  const already = await hasAlreadySent(agencyId, chargeId, triggerType);
  if (already) return { whatsappSent: false };

  const res = await sendChargeWhatsapp({ agencyId, chargeId, triggerType, isReceipt: false });
  return { whatsappSent: res.ok };
}

export async function dispatchChargeReceiptNotifications(
  agencyId: number,
  chargeId: number,
): Promise<{ whatsappSent: boolean }> {
  const [settings] = await db
    .select()
    .from(agencyNotificationSettings)
    .where(eq(agencyNotificationSettings.agencyId, agencyId))
    .limit(1);

  if (
    !settings ||
    !settings.sendReceiptOnPaid ||
    !settings.autoSendWhatsapp ||
    settings.whatsappProvider === 'none' ||
    !settings.whatsappApiUrl
  ) {
    return { whatsappSent: false };
  }

  const already = await hasAlreadySent(agencyId, chargeId, 'receipt');
  if (already) return { whatsappSent: false };

  const res = await sendChargeWhatsapp({
    agencyId,
    chargeId,
    triggerType: 'receipt',
    isReceipt: true,
  });
  return { whatsappSent: res.ok };
}

export async function sendTestWhatsapp(agencyId: number, toPhone: string): Promise<void> {
  const [[settings], [agency]] = await Promise.all([
    db
      .select()
      .from(agencyNotificationSettings)
      .where(eq(agencyNotificationSettings.agencyId, agencyId))
      .limit(1),
    db.select({ name: agencies.name }).from(agencies).where(eq(agencies.id, agencyId)).limit(1),
  ]);

  if (!settings || settings.whatsappProvider === 'none') {
    throw new Error('Salve as configurações da API de WhatsApp antes de enviar um teste.');
  }

  const phoneDigits = normalizeBrWhatsappPhone(toPhone);
  if (phoneDigits.length < 10) {
    throw new Error('Informe um número de WhatsApp válido com DDD.');
  }

  const agencyName = agency?.name || 'Imobiliária';
  await postWhatsappViaProvider({
    settings,
    phoneDigits,
    recipientName: 'Teste',
    message: `*TESTE DE ENVIO — WHATSAPP*\n${agencyName}\n────────────────────\n\nSua integração automática de WhatsApp para cobranças Pix e comprovantes está funcionando perfeitamente.`,
    event: 'test',
    meta: { agencyName },
  });
}
