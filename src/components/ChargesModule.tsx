import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  CreditCard,
  Eye,
  FileDown,
  Landmark,
  MessageCircle,
  Plus,
  QrCode,
  Search,
  Settings,
  Sparkles,
  Wand2,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { generateChargePdf } from '../lib/financialPdf';
import {
  CHARGE_STATUS_META,
  formatCentsForInput,
  formatCurrencyBRL,
  formatDateBR,
  formatDocument,
  parseCurrencyToCents,
} from '../lib/formatters';
import {
  AgencySummary,
  ChargeRecord,
  ContractRecord,
  ModuleKey,
  NotificationSettingsPayload,
  PersonRecord,
  ReadyChargeContractItem,
} from '../types/erp';

interface ChargesModuleProps {
  createSignal?: number;
  onNavigate?: (mod: ModuleKey) => void;
}

function normalizePhoneBr(raw?: string | null): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

function buildChargeWhatsappText(
  chg: ChargeRecord,
  agency: AgencySummary | null,
  isReceipt: boolean,
): string {
  const agencyName = agency?.name || 'Imobiliária';
  const divider = '────────────────────';
  if (isReceipt) {
    const paidVal = formatCurrencyBRL(
      chg.paidAmountCents > 0 ? chg.paidAmountCents : chg.amountCents,
    );
    const paidDate = chg.paidAt
      ? formatDateBR(chg.paidAt.slice(0, 10))
      : formatDateBR(new Date().toISOString().slice(0, 10));
    return [
      `*COMPROVANTE DE PAGAMENTO*`,
      agencyName,
      divider,
      '',
      `Olá, *${chg.payerName || 'cliente'}*!`,
      '',
      `Confirmamos o recebimento do seu pagamento via Pix.`,
      '',
      `• *Comprovante:* #${chg.id}`,
      `• *Referência:* ${chg.description}`,
      `• *Valor pago:* ${paidVal}`,
      `• *Data:* ${paidDate}`,
      '',
      divider,
      `Obrigado pela pontualidade!`,
      `_${agencyName}_`,
    ].join('\n');
  }

  const lines = [
    `*COBRANÇA PIX*`,
    agencyName,
    divider,
    '',
    `Olá, *${chg.payerName || 'cliente'}*!`,
    '',
    `Segue sua cobrança via Pix:`,
    '',
    `• *Referência:* ${chg.description}`,
    `• *Valor:* ${formatCurrencyBRL(chg.amountCents)}`,
    `• *Vencimento:* ${formatDateBR(chg.dueDate)}`,
  ];
  if (chg.pixCopyPaste) {
    lines.push(
      '',
      `*Pix Copia e Cola*`,
      `_Copie o código abaixo e pague no app do seu banco:_`,
      '',
      `\`\`\`${chg.pixCopyPaste}\`\`\``,
    );
  } else if (agency?.receivingAccount?.pixKey) {
    lines.push(
      '',
      `*Chave Pix (${agency.receivingAccount.pixKeyType || 'Pix'})*`,
      `\`\`\`${agency.receivingAccount.pixKey}\`\`\``,
    );
  }
  lines.push('', divider, `Qualquer dúvida, estamos à disposição.`, `_${agencyName}_`);
  return lines.join('\n');
}

function buildWaMeHref(chg: ChargeRecord, agency: AgencySummary | null, isReceipt: boolean): string | null {
  const phone = normalizePhoneBr(chg.payerWhatsapp || chg.payerPhone);
  if (!phone || phone.length < 10) return null;
  const text = buildChargeWhatsappText(chg, agency, isReceipt);
  return `https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(text)}`;
}

export function ChargesModule({ createSignal = 0, onNavigate }: ChargesModuleProps) {
  const { activeAgency, apiFetch, refreshSession, can } = useAuth();
  const { notify } = useToast();

  const [items, setItems] = useState<ChargeRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('unpaid');
  const [monthFilter, setMonthFilter] = useState('');
  const [counts, setCounts] = useState({ all: 0, unpaid: 0, paid: 0, cancelled: 0 });

  // Emissão simplificada por competência (1 clique)
  const [batchMonth, setBatchMonth] = useState(new Date().toISOString().slice(0, 7));
  const [readyContracts, setReadyContracts] = useState<ReadyChargeContractItem[]>([]);
  const [loadingReady, setLoadingReady] = useState(false);
  const [batchGenerating, setBatchGenerating] = useState(false);
  const [emittingContractId, setEmittingContractId] = useState<number | null>(null);
  const [runningAuto, setRunningAuto] = useState(false);

  // Status do envio automático
  const [notifSettings, setNotifSettings] = useState<NotificationSettingsPayload | null>(null);

  // Cadastro rápido de chave Pix direto na tela se ainda não configurado
  const [quickPixType, setQuickPixType] = useState('CNPJ');
  const [quickPixKey, setQuickPixKey] = useState('');
  const [savingQuickPix, setSavingQuickPix] = useState(false);

  const [emitOpen, setEmitOpen] = useState(false);
  const [selectedCharge, setSelectedCharge] = useState<ChargeRecord | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [sendingWaId, setSendingWaId] = useState<number | null>(null);

  const canManage = can('charges_emit');
  const canSettle = can('financial_settle');
  const hasPixKey = Boolean(activeAgency?.receivingAccount?.pixKey);
  const hasBankAccount = Boolean(
    activeAgency?.receivingAccount?.bankName || activeAgency?.receivingAccount?.bankAccount,
  );
  const canEditPix = can('integrations_manage') || can('team_manage');
  const hasWaApi = Boolean(
    notifSettings && notifSettings.whatsappProvider !== 'none' && notifSettings.whatsappApiUrl,
  );

  useEffect(() => {
    if (createSignal > 0) {
      setEmitOpen(true);
    }
  }, [createSignal]);

  useEffect(() => {
    if (!activeAgency) return;
    apiFetch<{ settings: NotificationSettingsPayload }>('/api/agency/notification-settings')
      .then((res) => setNotifSettings(res.settings))
      .catch(() => {});
  }, [activeAgency, apiFetch]);

  const loadCharges = useCallback(async () => {
    if (!activeAgency) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '20' });
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      if (monthFilter) params.set('referenceMonth', monthFilter);

      const data = await apiFetch<{
        items: ChargeRecord[];
        total: number;
        totalPages: number;
        counts?: { all: number; unpaid: number; paid: number; cancelled: number };
      }>(`/api/charges?${params.toString()}`);

      setItems(data.items);
      setTotal(data.total);
      setTotalPages(data.totalPages);
      if (data.counts) setCounts(data.counts);
    } catch (err: any) {
      notify(err.message || 'Falha ao carregar cobranças.', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeAgency, apiFetch, monthFilter, notify, page, search, statusFilter]);

  const loadReadyContracts = useCallback(async () => {
    if (!activeAgency) return;
    setLoadingReady(true);
    try {
      const data = await apiFetch<{
        items: ReadyChargeContractItem[];
      }>(`/api/charges/ready-contracts?month=${encodeURIComponent(batchMonth)}`);
      setReadyContracts(data.items || []);
    } catch {
      setReadyContracts([]);
    } finally {
      setLoadingReady(false);
    }
  }, [activeAgency, apiFetch, batchMonth]);

  useEffect(() => {
    const timer = window.setTimeout(() => loadCharges(), 180);
    return () => window.clearTimeout(timer);
  }, [loadCharges]);

  useEffect(() => {
    loadReadyContracts();
  }, [loadReadyContracts]);

  const handleSaveQuickPix = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPixKey.trim()) {
      notify('Digite sua chave Pix (CPF, CNPJ, E-mail, Celular ou Aleatória).', 'error');
      return;
    }
    setSavingQuickPix(true);
    try {
      await apiFetch('/api/agency/receiving-account', {
        method: 'PUT',
        body: JSON.stringify({
          pixKeyType: quickPixType,
          pixKey: quickPixKey.trim(),
          accountHolder: activeAgency?.name || null,
        }),
      });
      await refreshSession();
      setQuickPixKey('');
      notify('Chave Pix salva! Todas as cobranças agora geram QR Code Pix e Fatura PDF.', 'success');
    } catch (err: any) {
      notify(err.message || 'Falha ao salvar chave Pix.', 'error');
    } finally {
      setSavingQuickPix(false);
    }
  };

  const handleOneClickContractCharge = async (ctr: ReadyChargeContractItem) => {
    setEmittingContractId(ctr.id);
    try {
      const res = await apiFetch<{ charge: ChargeRecord }>('/api/charges', {
        method: 'POST',
        body: JSON.stringify({
          contractId: ctr.id,
          referenceMonth: batchMonth,
          paymentMethod: 'PIX',
        }),
      });
      notify(`Cobrança Pix gerada para ${ctr.clientName || ctr.code}.`, 'success');
      setSelectedCharge(res.charge);
      await Promise.all([loadCharges(), loadReadyContracts()]);
    } catch (err: any) {
      notify(err.message || 'Falha ao gerar cobrança Pix.', 'error');
    } finally {
      setEmittingContractId(null);
    }
  };

  const handleBatchGenerate = async () => {
    if (readyContracts.length === 0) return;
    setBatchGenerating(true);
    try {
      const res = await apiFetch<{
        generatedCount: number;
        skippedCount: number;
        errors: { code: string; reason: string }[];
      }>('/api/charges/batch-generate', {
        method: 'POST',
        body: JSON.stringify({ referenceMonth: batchMonth }),
      });
      if (res.generatedCount > 0) {
        notify(`${res.generatedCount} cobrança(s) Pix gerada(s) para ${batchMonth}.`, 'success');
      } else if (res.errors.length > 0) {
        notify(res.errors[0].reason, 'error');
      } else {
        notify('Nenhuma cobrança nova precisou ser gerada.', 'info');
      }
      await Promise.all([loadCharges(), loadReadyContracts()]);
    } catch (err: any) {
      notify(err.message || 'Falha ao gerar cobranças em lote.', 'error');
    } finally {
      setBatchGenerating(false);
    }
  };

  const handleRunAutoBilling = async () => {
    setRunningAuto(true);
    try {
      const res = await apiFetch<{
        checked: number;
        generated: number;
        dispatchedWhatsapps?: number;
      }>('/api/charges/run-auto-billing', { method: 'POST' });

      const parts: string[] = [];
      if (res.generated > 0) parts.push(`${res.generated} cobrança(s) Pix gerada(s)`);
      if (res.dispatchedWhatsapps && res.dispatchedWhatsapps > 0)
        parts.push(`${res.dispatchedWhatsapps} WhatsApp(s) enviado(s)`);

      if (parts.length > 0) {
        notify(`Recorrência concluída: ${parts.join(', ')}.`, 'success');
        await Promise.all([loadCharges(), loadReadyContracts()]);
      } else {
        notify('Todos os contratos e envios de WhatsApp já estão em dia.', 'info');
      }
    } catch (err: any) {
      notify(err.message || 'Falha ao verificar recorrência automática.', 'error');
    } finally {
      setRunningAuto(false);
    }
  };

  const handleCopyWhatsApp = (chg: ChargeRecord, isReceipt = false) => {
    const text = buildChargeWhatsappText(chg, activeAgency, isReceipt);
    navigator.clipboard.writeText(text);
    notify(
      isReceipt
        ? 'Comprovante pronto para WhatsApp copiado!'
        : 'Mensagem Pix pronta para WhatsApp copiada!',
      'success',
    );
  };

  const handleSendWhatsappApi = async (chg: ChargeRecord, isReceipt = false) => {
    setSendingWaId(chg.id);
    try {
      const res = await apiFetch<{ ok: boolean; recipient: string }>(
        `/api/charges/${chg.id}/send-whatsapp`,
        {
          method: 'POST',
          body: JSON.stringify({ type: isReceipt ? 'receipt' : 'charge' }),
        },
      );
      notify(
        `${isReceipt ? 'Comprovante' : 'Cobrança Pix'} enviado por WhatsApp (${res.recipient})!`,
        'success',
      );
    } catch (err: any) {
      notify(err.message || 'Falha ao enviar WhatsApp pela API.', 'error');
    } finally {
      setSendingWaId(null);
    }
  };

  const handleManualSettle = async (chg: ChargeRecord) => {
    setBusyId(chg.id);
    try {
      const res = await apiFetch<{
        charge: ChargeRecord;
        receiptDispatch?: { whatsappSent: boolean };
      }>(`/api/charges/${chg.id}/manual-settle`, {
        method: 'POST',
        body: JSON.stringify({ paidAmountCents: chg.amountCents }),
      });

      notify(
        res?.receiptDispatch?.whatsappSent
          ? 'Recebimento confirmado e comprovante enviado pelo WhatsApp!'
          : 'Recebimento confirmado e repasses calculados.',
        'success',
      );

      if (selectedCharge?.id === chg.id) {
        setSelectedCharge({
          ...chg,
          ...res.charge,
          status: 'received',
          effectiveStatus: 'received',
          paidAt: res.charge?.paidAt || new Date().toISOString(),
          paidAmountCents: res.charge?.paidAmountCents || chg.amountCents,
        });
      }
      loadCharges();
    } catch (err: any) {
      notify(err.message || 'Falha ao baixar cobrança.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (chg: ChargeRecord) => {
    setBusyId(chg.id);
    try {
      await apiFetch(`/api/charges/${chg.id}/cancel`, { method: 'POST' });
      notify('Cobrança cancelada.', 'success');
      if (selectedCharge?.id === chg.id) setSelectedCharge(null);
      await Promise.all([loadCharges(), loadReadyContracts()]);
    } catch (err: any) {
      notify(err.message || 'Erro ao cancelar cobrança.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Configuração rápida de Chave Pix diretamente no sistema */}
      {!hasPixKey && !hasBankAccount ? (
        <div className="rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/25 p-4 space-y-3">
          <div className="flex items-start gap-2.5">
            <QrCode className="h-5 w-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                Informe a Chave Pix da imobiliária para emitir cobranças pelo sistema
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                O sistema gera automaticamente o QR Code Pix, o código Pix Copia e Cola e a Fatura
                PDF pagável em qualquer banco, pronto para enviar por WhatsApp.
              </p>
            </div>
          </div>
          {canEditPix && (
            <form onSubmit={handleSaveQuickPix} className="flex flex-col sm:flex-row gap-2">
              <select
                value={quickPixType}
                onChange={(e) => setQuickPixType(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
              >
                <option value="CNPJ">CNPJ</option>
                <option value="CPF">CPF</option>
                <option value="EMAIL">E-mail</option>
                <option value="PHONE">Celular</option>
                <option value="EVP">Chave Aleatória</option>
              </select>
              <input
                type="text"
                value={quickPixKey}
                onChange={(e) => setQuickPixKey(e.target.value)}
                placeholder="Digite a chave Pix recebedora dos aluguéis..."
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono"
              />
              <button
                type="submit"
                disabled={savingQuickPix}
                className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white px-4 py-2 text-xs font-medium whitespace-nowrap cursor-pointer"
              >
                {savingQuickPix ? 'Salvando...' : 'Salvar Chave Pix'}
              </button>
            </form>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/60 dark:bg-emerald-950/20 px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <Landmark className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <div className="font-semibold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                <span>Cobrança Pix Ativa</span>
                {notifSettings && (
                  <span className="text-[11px] font-normal text-slate-600 dark:text-slate-300">
                    · WhatsApp auto:{' '}
                    <strong>{notifSettings.autoSendWhatsapp ? 'Ativo' : 'Manual 1 clique'}</strong>
                    {notifSettings.sendReceiptOnPaid && notifSettings.autoSendWhatsapp
                      ? ' (com comprovante na baixa)'
                      : ''}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                {hasPixKey && (
                  <span>
                    Chave Pix:{' '}
                    <strong className="font-mono">{activeAgency?.receivingAccount?.pixKey}</strong>
                  </span>
                )}
                {hasPixKey && hasBankAccount && ' · '}
                {hasBankAccount && (
                  <span>
                    {activeAgency?.receivingAccount?.bankName} Ag.{' '}
                    {activeAgency?.receivingAccount?.bankBranch || '—'} Cc.{' '}
                    {activeAgency?.receivingAccount?.bankAccount || '—'}
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canManage && (
              <button
                type="button"
                disabled={runningAuto}
                onClick={handleRunAutoBilling}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {runningAuto ? 'Verificando...' : 'Rodar Recorrência e Envios'}
              </button>
            )}
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-medium hover:bg-slate-50 cursor-pointer"
              >
                <Settings className="h-3.5 w-3.5" />
                Configurar Pix e WhatsApp
              </button>
            )}
          </div>
        </div>
      )}

      {/* Emissão em 1 Clique para Contratos do Mês */}
      {canManage && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Wand2 className="h-4 w-4 text-blue-600" />
                Gerar Cobranças Pix do Mês em 1 Clique ({readyContracts.length} pendente
                {readyContracts.length === 1 ? '' : 's'})
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Selecione a competência e gere o QR Code Pix, Copia e Cola e Fatura PDF sem
                preencher formulários.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                type="month"
                value={batchMonth}
                onChange={(e) => setBatchMonth(e.target.value)}
                aria-label="Mês de referência"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
              {readyContracts.length > 0 && (
                <button
                  type="button"
                  disabled={batchGenerating}
                  onClick={handleBatchGenerate}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white px-4 py-2 text-xs font-medium whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {batchGenerating ? 'Gerando...' : `Gerar Todas (${readyContracts.length})`}
                </button>
              )}
            </div>
          </div>

          {loadingReady ? (
            <div className="h-14 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
          ) : readyContracts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 py-3 px-4 text-xs text-slate-500">
              Todos os contratos ativos para a competência{' '}
              <strong className="font-mono">{batchMonth}</strong> já possuem cobrança Pix gerada.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {readyContracts.map((ctr) => (
                <div
                  key={ctr.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                        {ctr.code}
                      </span>
                      <span className="text-[10px] text-slate-400">·</span>
                      <span className="text-[11px] text-slate-500 truncate">
                        {ctr.propertyCode || 'Imóvel'}
                      </span>
                    </div>
                    <div className="font-medium text-slate-900 dark:text-white truncate mt-0.5">
                      {ctr.clientName || 'Inquilino'}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      {formatCurrencyBRL(ctr.totalCents)} · Venc. {formatDateBR(ctr.dueDate)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={emittingContractId === ctr.id}
                    onClick={() => handleOneClickContractCharge(ctr)}
                    className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white px-3 py-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {emittingContractId === ctr.id ? 'Gerando...' : 'Gerar Pix'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Abas de Separação: Não Pagas vs Pagas */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900 p-1">
          {[
            {
              key: 'unpaid',
              label: 'Não Pagas',
              count: counts.unpaid,
              activeCls: 'bg-white dark:bg-slate-800 text-amber-700 dark:text-amber-300 shadow-xs',
              badgeCls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
            },
            {
              key: 'paid',
              label: 'Pagas',
              count: counts.paid,
              activeCls: 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 shadow-xs',
              badgeCls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
            },
            {
              key: 'cancelled',
              label: 'Canceladas',
              count: counts.cancelled,
              activeCls: 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 shadow-xs',
              badgeCls: 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
            },
            {
              key: '',
              label: 'Todas',
              count: counts.all,
              activeCls: 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-300 shadow-xs',
              badgeCls: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300',
            },
          ].map((t) => {
            const isActive =
              statusFilter === t.key ||
              (t.key === 'unpaid' && (statusFilter === 'pending' || statusFilter === 'overdue')) ||
              (t.key === 'paid' && statusFilter === 'received');
            return (
              <button
                key={t.key || 'all'}
                type="button"
                onClick={() => {
                  setStatusFilter(t.key);
                  setPage(1);
                }}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  isActive
                    ? t.activeCls
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span>{t.label}</span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-mono tabular-nums ${
                    isActive
                      ? t.badgeCls
                      : 'bg-slate-200/60 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filtros e Ação Avulsa */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Buscar descrição, contrato ou código Pix..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium"
          >
            <option value="unpaid">Não Pagas (Abertas + Atrasadas)</option>
            <option value="pending">Somente Aguardando Pagamento</option>
            <option value="overdue">Somente Em Atraso</option>
            <option value="paid">Pagas / Recebidas</option>
            <option value="cancelled">Canceladas</option>
            <option value="">Todos os status</option>
          </select>

          <input
            type="month"
            value={monthFilter}
            onChange={(e) => {
              setMonthFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filtrar competência"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono"
          />
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => setEmitOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-white text-xs font-medium px-4 py-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Nova Cobrança Pix Avulsa
          </button>
        )}
      </div>

      {/* Tabela de Cobranças */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-12 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="py-14 px-6 text-center">
            <CreditCard className="h-9 w-9 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
              {statusFilter === 'unpaid'
                ? 'Nenhuma cobrança não paga encontrada'
                : statusFilter === 'paid' || statusFilter === 'received'
                  ? 'Nenhuma cobrança paga encontrada'
                  : statusFilter === 'overdue'
                    ? 'Nenhuma cobrança em atraso'
                    : statusFilter === 'cancelled'
                      ? 'Nenhuma cobrança cancelada'
                      : 'Nenhuma cobrança Pix emitida ainda'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mb-5">
              {statusFilter === 'paid' || statusFilter === 'received'
                ? 'Quando você der baixa em uma cobrança Pix, ela aparecerá automaticamente nesta aba.'
                : 'Use o botão "Gerar Todas" acima para emitir todas as cobranças Pix do mês de uma só vez, ou clique abaixo para criar uma cobrança avulsa.'}
            </p>
            {canManage && (
              <button
                type="button"
                onClick={() => setEmitOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-4 py-2 cursor-pointer"
              >
                <Plus className="h-4 w-4" /> Criar Cobrança Pix Avulsa
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-slate-500">
                  <th className="py-3 px-4 text-left font-medium">Cobrança e Contrato</th>
                  <th className="py-3 px-4 text-left font-medium">Pagador</th>
                  <th className="py-3 px-4 text-left font-medium">Vencimento</th>
                  <th className="py-3 px-4 text-left font-medium">Status</th>
                  <th className="py-3 px-4 text-right font-medium">Valor / Repasse</th>
                  <th className="py-3 px-4 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((chg) => {
                  const st = chg.effectiveStatus || chg.status;
                  const meta = CHARGE_STATUS_META[st] || CHARGE_STATUS_META.pending;
                  const isSettled = st === 'received' || st === 'confirmed';
                  const isCancelled = st === 'cancelled' || st === 'refunded';
                  const waHref = buildWaMeHref(chg, activeAgency, isSettled);

                  return (
                    <tr
                      key={chg.id}
                      onClick={() => setSelectedCharge(chg)}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer"
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-white hover:text-blue-600">
                          {chg.description}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {chg.contractCode ? `Contrato ${chg.contractCode}` : 'Avulsa'}
                          {chg.referenceMonth && ` · Comp. ${chg.referenceMonth}`}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium">{chg.payerName || '—'}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {formatDocument(chg.payerDocument)}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-medium flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                          <QrCode className="h-3.5 w-3.5 text-teal-600" />
                          Pix QR Code
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {isSettled && chg.paidAt
                            ? `Pago em ${formatDateBR(chg.paidAt.slice(0, 10))}`
                            : `Venc.: ${formatDateBR(chg.dueDate)}`}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium ${meta.className}`}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {formatCurrencyBRL(
                            isSettled && chg.paidAmountCents > 0
                              ? chg.paidAmountCents
                              : chg.amountCents,
                          )}
                        </div>
                        {chg.splitBreakdownJson && (
                          <div className="text-[10px] text-slate-500">
                            Repasse: {formatCurrencyBRL(chg.splitBreakdownJson.ownerPayoutCents)}
                          </div>
                        )}
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSelectedCharge(chg)}
                            title="Ver QR Code Pix e detalhes"
                            className="p-1.5 rounded-md text-slate-500 hover:text-blue-600 cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => generateChargePdf(chg, activeAgency)}
                            title={
                              isSettled ? 'Baixar Comprovante PDF' : 'Baixar Fatura Pix em PDF'
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 cursor-pointer"
                          >
                            <FileDown className="h-3 w-3" /> {isSettled ? 'Recibo PDF' : 'Fatura PDF'}
                          </button>
                          {!isCancelled &&
                            (hasWaApi ? (
                              <button
                                type="button"
                                disabled={sendingWaId === chg.id}
                                onClick={() => handleSendWhatsappApi(chg, isSettled)}
                                title={
                                  isSettled
                                    ? 'Enviar comprovante via WhatsApp'
                                    : 'Enviar cobrança Pix via WhatsApp'
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer disabled:opacity-40"
                              >
                                <MessageCircle className="h-3 w-3" />
                                {sendingWaId === chg.id
                                  ? 'Enviando...'
                                  : isSettled
                                    ? 'Recibo WhatsApp'
                                    : 'Enviar WhatsApp'}
                              </button>
                            ) : waHref ? (
                              <a
                                href={waHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={
                                  isSettled
                                    ? 'Enviar comprovante no WhatsApp'
                                    : 'Enviar cobrança Pix no WhatsApp'
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100"
                              >
                                <MessageCircle className="h-3 w-3" />
                                {isSettled ? 'Recibo WhatsApp' : 'Enviar WhatsApp'}
                              </a>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleCopyWhatsApp(chg, isSettled)}
                                title={
                                  isSettled
                                    ? 'Copiar comprovante para WhatsApp'
                                    : 'Copiar mensagem Pix para WhatsApp'
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer"
                              >
                                <MessageCircle className="h-3 w-3" />
                                {isSettled ? 'Copiar Recibo' : 'Enviar WhatsApp'}
                              </button>
                            ))}
                          {canSettle && !isSettled && !isCancelled && (
                            <button
                              type="button"
                              disabled={busyId === chg.id}
                              onClick={() => handleManualSettle(chg)}
                              title="Confirmar pagamento (dar baixa e enviar comprovante automático)"
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-40"
                            >
                              <CheckCircle2 className="h-3 w-3" /> Recebido
                            </button>
                          )}
                          {canManage && !isSettled && !isCancelled && (
                            <button
                              type="button"
                              disabled={busyId === chg.id}
                              onClick={() => handleCancel(chg)}
                              title="Cancelar cobrança"
                              className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 cursor-pointer disabled:opacity-40"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {total > 0 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500">
            <span className="tabular-nums">
              {total} cobrança(s) · Página {page} de {totalPages}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {emitOpen && (
        <ChargeEmitModal
          onClose={() => setEmitOpen(false)}
          onCreated={(charge) => {
            setEmitOpen(false);
            setSelectedCharge(charge);
            loadCharges();
            loadReadyContracts();
          }}
        />
      )}

      {selectedCharge && (
        <ChargeDetailModal
          charge={selectedCharge}
          agency={activeAgency}
          canSettle={canSettle}
          hasWaApi={hasWaApi}
          busy={busyId === selectedCharge.id}
          sendingWa={sendingWaId === selectedCharge.id}
          onClose={() => setSelectedCharge(null)}
          onSettle={() => handleManualSettle(selectedCharge)}
          onSendWhatsappApi={(isReceipt) => handleSendWhatsappApi(selectedCharge, isReceipt)}
          onCopyWhatsApp={(isReceipt) => handleCopyWhatsApp(selectedCharge, isReceipt)}
        />
      )}
    </div>
  );
}

function ChargeEmitModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (charge: ChargeRecord) => void;
}) {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const [contractsList, setContractsList] = useState<ContractRecord[]>([]);
  const [peopleList, setPeopleList] = useState<PersonRecord[]>([]);

  const [mode, setMode] = useState<'contract' | 'standalone'>('contract');
  const [contractId, setContractId] = useState('');
  const [payerPersonId, setPayerPersonId] = useState('');
  const [referenceMonth, setReferenceMonth] = useState(new Date().toISOString().slice(0, 7));
  const [dueDate, setDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      apiFetch<{ items: ContractRecord[] }>('/api/contracts?limit=100'),
      apiFetch<{ items: PersonRecord[] }>('/api/people?limit=100'),
    ])
      .then(([ct, pe]) => {
        setContractsList(
          ct.items.filter((c) => c.status === 'active' || c.status === 'awaiting_signature'),
        );
        setPeopleList(pe.items);
      })
      .catch(() => {});
  }, [apiFetch]);

  const selectedContract = contractsList.find((c) => String(c.id) === contractId) || null;

  const handleContractChange = (val: string, monthVal = referenceMonth) => {
    setContractId(val);
    const ctr = contractsList.find((c) => String(c.id) === val);
    if (!ctr) return;

    const totalCents =
      ctr.type === 'rent'
        ? Number(ctr.monthlyRentCents || 0) +
          Number(ctr.condoFeeCents || 0) +
          Number(ctr.iptuCents || 0)
        : Number(ctr.negotiatedValueCents || 0);

    setAmount(formatCentsForInput(totalCents));
    const [y, m] = monthVal.split('-');
    setDescription(`Aluguel + encargos · Contrato ${ctr.code} (${m}/${y})`);
    if (y && m) {
      const safeDay = String(Math.min(Math.max(1, ctr.dueDay || 10), 28)).padStart(2, '0');
      setDueDate(`${y}-${m}-${safeDay}`);
    }
  };

  const amountCents = parseCurrencyToCents(amount);
  const splitPreview = selectedContract
    ? (() => {
        const rentBase = Number(selectedContract.monthlyRentCents || amountCents);
        const agPct = Number(selectedContract.agencyCommissionPercent || 0);
        const brPct = Number(selectedContract.brokerCommissionPercent || 0);
        const agFee = Math.round(rentBase * (agPct / 100));
        const brFee = Math.round(rentBase * (brPct / 100));
        const ownerNet = Math.max(0, amountCents - agFee - brFee);
        return { agFee, brFee, ownerNet, agPct, brPct };
      })()
    : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload =
        mode === 'contract'
          ? {
              contractId: Number(contractId),
              referenceMonth,
              paymentMethod: 'PIX',
              dueDate,
              amountCents,
              description: description.trim(),
            }
          : {
              payerPersonId: Number(payerPersonId),
              paymentMethod: 'PIX',
              dueDate,
              amountCents,
              description: description.trim(),
            };

      const res = await apiFetch<{ charge: ChargeRecord }>('/api/charges', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      notify('Cobrança Pix gerada com sucesso!', 'success');
      onCreated(res.charge);
    } catch (err: any) {
      notify(err.message || 'Falha ao gerar cobrança Pix.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-base font-semibold">
            Gerar Cobrança Pix (QR Code + Fatura PDF)
          </h3>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-950 text-xs">
            <button
              type="button"
              onClick={() => setMode('contract')}
              className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                mode === 'contract'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500'
              }`}
            >
              A partir de Contrato
            </button>
            <button
              type="button"
              onClick={() => setMode('standalone')}
              className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                mode === 'standalone'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500'
              }`}
            >
              Cobrança Avulsa
            </button>
          </div>

          {mode === 'contract' ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium mb-1">Contrato *</label>
                <select
                  required
                  value={contractId}
                  onChange={(e) => handleContractChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="">Selecione o contrato...</option>
                  {contractsList.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.clientName} ({c.propertyCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Competência *</label>
                <input
                  type="month"
                  required
                  value={referenceMonth}
                  onChange={(e) => {
                    setReferenceMonth(e.target.value);
                    if (contractId) handleContractChange(contractId, e.target.value);
                  }}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium mb-1">Pagador *</label>
              <select
                required
                value={payerPersonId}
                onChange={(e) => setPayerPersonId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">Selecione a pessoa...</option>
                {peopleList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} {p.documentNumber ? `(${formatDocument(p.documentNumber)})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Vencimento *</label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Valor Total (R$) *</label>
              <input
                type="text"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="2.500,00"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Descrição da Cobrança Pix *</label>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex.: Aluguel e encargos · Competência 12/2026"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>

          {splitPreview && amountCents > 0 && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 text-xs space-y-1.5">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                Prévia de Divisão do Recebimento
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 font-mono tabular-nums">
                <div>
                  <span className="block text-[10px] font-sans text-slate-500">
                    Taxa Adm ({splitPreview.agPct}%)
                  </span>
                  <span>{formatCurrencyBRL(splitPreview.agFee)}</span>
                </div>
                <div>
                  <span className="block text-[10px] font-sans text-slate-500">
                    Corretor ({splitPreview.brPct}%)
                  </span>
                  <span>{formatCurrencyBRL(splitPreview.brFee)}</span>
                </div>
                <div>
                  <span className="block text-[10px] font-sans text-slate-500">
                    Líquido Proprietário
                  </span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    {formatCurrencyBRL(splitPreview.ownerNet)}
                  </span>
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 px-5 py-2 text-sm font-medium text-white cursor-pointer"
            >
              {saving ? 'Gerando...' : 'Gerar Cobrança Pix'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ChargeDetailModal({
  charge,
  agency,
  canSettle,
  hasWaApi,
  busy,
  sendingWa,
  onClose,
  onSettle,
  onSendWhatsappApi,
  onCopyWhatsApp,
}: {
  charge: ChargeRecord;
  agency: AgencySummary | null;
  canSettle: boolean;
  hasWaApi: boolean;
  busy: boolean;
  sendingWa: boolean;
  onClose: () => void;
  onSettle: () => void;
  onSendWhatsappApi: (isReceipt: boolean) => void;
  onCopyWhatsApp: (isReceipt: boolean) => void;
}) {
  const { notify } = useToast();
  const st = charge.effectiveStatus || charge.status;
  const meta = CHARGE_STATUS_META[st] || CHARGE_STATUS_META.pending;
  const isSettled = st === 'received' || st === 'confirmed';
  const isCancelled = st === 'cancelled' || st === 'refunded';
  const waHref = buildWaMeHref(charge, agency, isSettled);

  const copyPix = () => {
    if (!charge.pixCopyPaste) return;
    navigator.clipboard.writeText(charge.pixCopyPaste);
    notify('Código Pix Copia e Cola copiado!', 'success');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-display text-base font-semibold">
                {isSettled ? `Comprovante Pix #${charge.id}` : `Cobrança Pix #${charge.id}`}
              </h3>
              <span
                className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium ${meta.className}`}
              >
                {meta.label}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">{charge.description}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 text-xs">
          {/* Resumo */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3">
              <div className="text-[10px] uppercase text-slate-500">Valor</div>
              <div className="font-mono font-semibold text-sm mt-0.5">
                {formatCurrencyBRL(
                  isSettled && charge.paidAmountCents > 0
                    ? charge.paidAmountCents
                    : charge.amountCents,
                )}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3">
              <div className="text-[10px] uppercase text-slate-500">
                {isSettled ? 'Pago em' : 'Vencimento'}
              </div>
              <div className="font-mono font-semibold text-sm mt-0.5">
                {isSettled && charge.paidAt
                  ? formatDateBR(charge.paidAt.slice(0, 10))
                  : formatDateBR(charge.dueDate)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3">
              <div className="text-[10px] uppercase text-slate-500">Pagador</div>
              <div className="font-semibold truncate mt-0.5">{charge.payerName || '—'}</div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3">
              <div className="text-[10px] uppercase text-slate-500">Contrato</div>
              <div className="font-mono font-semibold mt-0.5">{charge.contractCode || 'Avulsa'}</div>
            </div>
          </div>

          {/* WhatsApp do pagador */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
            <span>
              <strong>WhatsApp / Telefone do cliente:</strong>{' '}
              {charge.payerWhatsapp || charge.payerPhone || 'Não cadastrado no perfil da pessoa'}
            </span>
          </div>

          {/* Comprovante de quitação */}
          {isSettled ? (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/25 p-5 space-y-3">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold text-sm">
                <CheckCircle2 className="h-5 w-5" />
                Pagamento Confirmado via Pix
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Recebimento de{' '}
                <strong className="font-mono">
                  {formatCurrencyBRL(
                    charge.paidAmountCents > 0 ? charge.paidAmountCents : charge.amountCents,
                  )}
                </strong>{' '}
                confirmado em{' '}
                <strong className="font-mono">
                  {charge.paidAt ? formatDateBR(charge.paidAt.slice(0, 10)) : 'hoje'}
                </strong>
                . Você pode enviar ou reenviar o comprovante pelo WhatsApp ou baixar o PDF abaixo.
              </p>
            </div>
          ) : (
            /* QR Code Pix + Copia e Cola */
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-5 flex flex-col sm:flex-row items-center gap-5">
              {charge.pixQrCodeBase64 ? (
                <img
                  src={`data:image/png;base64,${charge.pixQrCodeBase64}`}
                  alt="QR Code Pix"
                  className="h-44 w-44 rounded-lg border border-slate-200 bg-white p-2 shrink-0"
                />
              ) : (
                <div className="h-44 w-44 rounded-lg border border-dashed border-slate-300 flex items-center justify-center text-slate-400 text-center p-4 shrink-0">
                  Configure uma Chave Pix nas configurações para gerar o QR Code
                </div>
              )}

              <div className="flex-1 min-w-0 w-full space-y-3">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-400 mb-1">
                    Pix Copia e Cola (Banco Central)
                  </div>
                  {charge.pixCopyPaste ? (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 font-mono text-[11px] break-all max-h-28 overflow-y-auto select-all">
                      {charge.pixCopyPaste}
                    </div>
                  ) : (
                    <p className="text-slate-500">Chave Pix ainda não configurada.</p>
                  )}
                </div>
                {charge.pixCopyPaste && (
                  <button
                    type="button"
                    onClick={copyPix}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white px-3.5 py-2 text-xs font-medium cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copiar Código Pix
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Rateio */}
          {charge.splitBreakdownJson && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
              <div>
                <span className="block text-[10px] font-sans text-slate-500">Aluguel Base</span>
                <span>{formatCurrencyBRL(charge.splitBreakdownJson.rentCents)}</span>
              </div>
              <div>
                <span className="block text-[10px] font-sans text-slate-500">
                  Taxa Adm ({charge.splitBreakdownJson.agencyFeePercent}%)
                </span>
                <span>{formatCurrencyBRL(charge.splitBreakdownJson.agencyFeeCents)}</span>
              </div>
              <div>
                <span className="block text-[10px] font-sans text-slate-500">
                  Corretor ({charge.splitBreakdownJson.brokerCommissionPercent}%)
                </span>
                <span>{formatCurrencyBRL(charge.splitBreakdownJson.brokerCommissionCents)}</span>
              </div>
              <div>
                <span className="block text-[10px] font-sans text-slate-500">
                  Repasse Proprietário
                </span>
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  {formatCurrencyBRL(charge.splitBreakdownJson.ownerPayoutCents)}
                </span>
              </div>
            </div>
          )}

          {/* Barra de ações de envio e baixa */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => generateChargePdf(charge, agency)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FileDown className="h-3.5 w-3.5" />
                {isSettled ? 'Baixar Recibo PDF' : 'Baixar Fatura PDF'}
              </button>

              {!isCancelled && (
                <>
                  {hasWaApi ? (
                    <button
                      type="button"
                      disabled={sendingWa}
                      onClick={() => onSendWhatsappApi(isSettled)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2 text-xs font-medium cursor-pointer disabled:opacity-50"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      {sendingWa
                        ? 'Enviando...'
                        : isSettled
                          ? 'Enviar Comprovante por WhatsApp'
                          : 'Enviar por WhatsApp'}
                    </button>
                  ) : waHref ? (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2 text-xs font-medium"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      {isSettled ? 'Enviar Comprovante por WhatsApp' : 'Enviar por WhatsApp'}
                    </a>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => onCopyWhatsApp(isSettled)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copiar Texto
                  </button>
                </>
              )}
            </div>

            {canSettle && !isSettled && !isCancelled && (
              <button
                type="button"
                disabled={busy}
                onClick={onSettle}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white px-4 py-2 text-xs font-medium cursor-pointer"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {busy ? 'Baixando...' : 'Dar Baixa (Recebido)'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
