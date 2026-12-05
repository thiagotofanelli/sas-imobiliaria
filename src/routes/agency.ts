import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  agencies,
  agencyMembers,
  agencyNotificationSettings,
  auditLogs,
  chargeDispatches,
  charges,
  financialCategories,
  plans,
  saasSubscriptions,
  users,
} from '../db/schema.ts';
import { AuthRequest, requireAgency, requireAuth, requirePermission } from '../middleware/auth.ts';
import { encryptSecret, isValidCNPJ, isValidCPF, normalizeDigits } from '../lib/crypto.ts';
import { hasPermission } from '../lib/permissions.ts';
import {
  DEFAULT_RECEIPT_WHATSAPP_MESSAGE_TEMPLATE,
  DEFAULT_WHATSAPP_MESSAGE_TEMPLATE,
  isSafeWebhookUrl,
  sendTestWhatsapp,
} from '../services/chargeDispatcher.ts';

const router = Router();

const DEFAULT_PLANS = [
  {
    code: 'basic',
    name: 'Básico',
    description: 'Ideal para imobiliárias em estruturação operacional.',
    monthlyPriceCents: 19900,
    maxUsers: 5,
    maxProperties: 150,
    featuresJson: [
      'Cadastro de imóveis e pessoas',
      'Gestão de contratos',
      'Financeiro básico',
      'Cobranças Pix e faturas PDF sob demanda',
    ],
  },
  {
    code: 'pro',
    name: 'Profissional',
    description: 'Operação completa com cobrança recorrente e processos.',
    monthlyPriceCents: 44900,
    maxUsers: 20,
    maxProperties: 1000,
    featuresJson: [
      'Todos os recursos do Básico',
      'Cobranças recorrentes automáticas',
      'Processos administrativos Kanban',
      'Repositório de documentos e equipe',
    ],
  },
  {
    code: 'enterprise',
    name: 'Empresarial',
    description: 'Escala avançada, permissões granulares e automações.',
    monthlyPriceCents: 89900,
    maxUsers: 100,
    maxProperties: 10000,
    featuresJson: [
      'Todos os recursos do Profissional',
      'Identidade visual personalizada',
      'Permissões avançadas e auditoria',
      'Indicadores gerenciais e suporte prioritário',
    ],
  },
];

const DEFAULT_CATEGORIES = [
  { name: 'Aluguéis', kind: 'income', isSystem: true },
  { name: 'Taxas Administrativas', kind: 'income', isSystem: true },
  { name: 'Comissões de Venda', kind: 'income', isSystem: true },
  { name: 'Multas e Juros', kind: 'income', isSystem: true },
  { name: 'Repasse a Proprietários', kind: 'expense', isSystem: true },
  { name: 'Comissões de Corretores', kind: 'expense', isSystem: true },
  { name: 'Manutenção e Reformas', kind: 'expense', isSystem: true },
  { name: 'Impostos e Taxas', kind: 'expense', isSystem: true },
  { name: 'Despesas Administrativas', kind: 'expense', isSystem: true },
];

async function ensurePlansSeeded() {
  try {
    const existing = await db.select().from(plans).limit(1);
    if (existing.length > 0) {
      return await db.select().from(plans);
    }
    for (const plan of DEFAULT_PLANS) {
      await db
        .insert(plans)
        .values(plan)
        .onConflictDoNothing({ target: plans.code });
    }
    return await db.select().from(plans);
  } catch (error) {
    console.error('Erro ao garantir planos padrão:', error);
    throw new Error('Falha ao carregar planos comerciais.', { cause: error });
  }
}

router.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const availablePlans = await ensurePlansSeeded();

    const memberships = await db
      .select({
        agencyId: agencies.id,
        name: agencies.name,
        legalName: agencies.legalName,
        cnpj: agencies.cnpj,
        email: agencies.email,
        phone: agencies.phone,
        creci: agencies.creci,
        city: agencies.city,
        state: agencies.state,
        primaryColor: agencies.primaryColor,
        status: agencies.status,
        receivingPixKeyType: agencies.receivingPixKeyType,
        receivingPixKey: agencies.receivingPixKey,
        receivingBankName: agencies.receivingBankName,
        receivingBankBranch: agencies.receivingBankBranch,
        receivingBankAccount: agencies.receivingBankAccount,
        receivingBankAccountType: agencies.receivingBankAccountType,
        receivingAccountHolder: agencies.receivingAccountHolder,
        receivingAccountDocument: agencies.receivingAccountDocument,
        role: agencyMembers.role,
        permissions: agencyMembers.permissionsJson,
      })
      .from(agencyMembers)
      .innerJoin(agencies, eq(agencyMembers.agencyId, agencies.id))
      .where(
        and(
          eq(agencyMembers.userId, req.dbUser!.id),
          eq(agencyMembers.isActive, true),
        ),
      );

    const formattedAgencies = memberships.map((m) => ({
      id: m.agencyId,
      name: m.name,
      legalName: m.legalName,
      cnpj: m.cnpj,
      email: m.email,
      phone: m.phone,
      creci: m.creci,
      city: m.city,
      state: m.state,
      primaryColor: m.primaryColor,
      status: m.status,
      role: m.role,
      permissions: m.permissions,
      receivingAccount: {
        pixKeyType: m.receivingPixKeyType ?? null,
        pixKey: m.receivingPixKey ?? null,
        bankName: m.receivingBankName ?? null,
        bankBranch: m.receivingBankBranch ?? null,
        bankAccount: m.receivingBankAccount ?? null,
        bankAccountType: m.receivingBankAccountType ?? null,
        accountHolder: m.receivingAccountHolder ?? null,
        accountDocument: m.receivingAccountDocument ?? null,
      },
    }));

    res.json({
      user: req.dbUser,
      agencies: formattedAgencies,
      plans: availablePlans,
    });
  } catch (error: any) {
    console.error('Falha em GET /api/me:', error);
    res.status(500).json({ error: error.message || 'Erro ao carregar sessão.' });
  }
});

router.post('/agencies', requireAuth, async (req: AuthRequest, res) => {
  const { name, legalName, cnpj, email, phone, creci, city, state, planCode } = req.body ?? {};

  if (!name || typeof name !== 'string' || name.trim().length < 2) {
    return res.status(400).json({ error: 'Informe o nome comercial da imobiliária.' });
  }

  const normalizedCnpj = cnpj ? normalizeDigits(String(cnpj)) : '';
  if (normalizedCnpj && !isValidCNPJ(normalizedCnpj)) {
    return res.status(400).json({ error: 'O CNPJ informado é inválido.' });
  }

  try {
    const allPlans = await ensurePlansSeeded();
    const chosenPlan =
      allPlans.find((p) => p.code === (planCode || 'pro')) ?? allPlans[0];

    const createdAgency = await db.transaction(async (tx) => {
      const [agency] = await tx
        .insert(agencies)
        .values({
          name: name.trim(),
          legalName: legalName ? String(legalName).trim() : null,
          cnpj: normalizedCnpj || null,
          email: email ? String(email).trim() : req.dbUser!.email,
          phone: phone ? String(phone).trim() : null,
          creci: creci ? String(creci).trim() : null,
          city: city ? String(city).trim() : null,
          state: state ? String(state).trim().toUpperCase().slice(0, 2) : null,
        })
        .returning();

      await tx.insert(agencyMembers).values({
        agencyId: agency.id,
        userId: req.dbUser!.id,
        role: 'admin',
        permissionsJson: { all: true },
        isActive: true,
      });

      const periodEnd = new Date();
      periodEnd.setDate(periodEnd.getDate() + 30);

      await tx.insert(saasSubscriptions).values({
        agencyId: agency.id,
        planId: chosenPlan.id,
        status: 'active',
        amountCents: chosenPlan.monthlyPriceCents,
        currentPeriodEnd: periodEnd,
      });

      await tx.insert(financialCategories).values(
        DEFAULT_CATEGORIES.map((cat) => ({
          agencyId: agency.id,
          name: cat.name,
          kind: cat.kind,
          isSystem: cat.isSystem,
        })),
      );

      await tx.insert(auditLogs).values({
        agencyId: agency.id,
        actorUserId: req.dbUser!.id,
        action: 'create',
        entityType: 'agency',
        entityId: String(agency.id),
        summary: `Imobiliária "${agency.name}" criada no plano ${chosenPlan.name}.`,
        afterJson: { name: agency.name, plan: chosenPlan.code },
      });

      return agency;
    });

    res.status(201).json({
      agency: {
        ...createdAgency,
        role: 'admin',
        receivingAccount: {
          pixKeyType: null,
          pixKey: null,
          bankName: null,
          bankBranch: null,
          bankAccount: null,
          bankAccountType: null,
          accountHolder: null,
          accountDocument: null,
        },
      },
    });
  } catch (error: any) {
    console.error('Erro ao criar imobiliária:', error);
    res.status(500).json({ error: error.message || 'Falha ao cadastrar imobiliária.' });
  }
});

router.patch(
  '/agency',
  requireAuth,
  requireAgency,
  requirePermission('integrations_manage'),
  async (req: AuthRequest, res) => {
    const { name, legalName, cnpj, email, phone, creci, city, state, primaryColor } =
      req.body ?? {};

    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      return res.status(400).json({ error: 'Nome da imobiliária é obrigatório.' });
    }

    const normalizedCnpj = cnpj ? normalizeDigits(String(cnpj)) : '';
    if (normalizedCnpj && !isValidCNPJ(normalizedCnpj)) {
      return res.status(400).json({ error: 'CNPJ inválido.' });
    }

    const safeColor =
      typeof primaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(primaryColor)
        ? primaryColor
        : '#2563EB';

    try {
      const [updated] = await db
        .update(agencies)
        .set({
          name: name.trim(),
          legalName: legalName ? String(legalName).trim() : null,
          cnpj: normalizedCnpj || null,
          email: email ? String(email).trim() : null,
          phone: phone ? String(phone).trim() : null,
          creci: creci ? String(creci).trim() : null,
          city: city ? String(city).trim() : null,
          state: state ? String(state).trim().toUpperCase().slice(0, 2) : null,
          primaryColor: safeColor,
          updatedAt: new Date(),
        })
        .where(eq(agencies.id, req.agencyId!))
        .returning();

      await db.insert(auditLogs).values({
        agencyId: req.agencyId!,
        actorUserId: req.dbUser!.id,
        action: 'update',
        entityType: 'agency',
        entityId: String(req.agencyId!),
        summary: `Dados cadastrais da imobiliária "${updated.name}" atualizados.`,
      });

      res.json({
        agency: {
          id: updated.id,
          name: updated.name,
          legalName: updated.legalName,
          cnpj: updated.cnpj,
          email: updated.email,
          phone: updated.phone,
          creci: updated.creci,
          city: updated.city,
          state: updated.state,
          primaryColor: updated.primaryColor,
          status: updated.status,
          role: req.memberRole,
          receivingAccount: {
            pixKeyType: updated.receivingPixKeyType,
            pixKey: updated.receivingPixKey,
            bankName: updated.receivingBankName,
            bankBranch: updated.receivingBankBranch,
            bankAccount: updated.receivingBankAccount,
            bankAccountType: updated.receivingBankAccountType,
            accountHolder: updated.receivingAccountHolder,
            accountDocument: updated.receivingAccountDocument,
          },
        },
      });
    } catch (error) {
      console.error('Erro ao atualizar imobiliária:', error);
      res.status(500).json({ error: 'Falha ao salvar dados da imobiliária.' });
    }
  },
);

const VALID_PIX_TYPES = new Set(['CPF', 'CNPJ', 'EMAIL', 'PHONE', 'EVP']);
const VALID_BANK_ACCOUNT_TYPES = new Set(['checking', 'savings', 'payment']);

router.put('/agency/receiving-account', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  if (
    !hasPermission(req.memberRole, req.memberPermissions, 'integrations_manage') &&
    !hasPermission(req.memberRole, req.memberPermissions, 'team_manage')
  ) {
    return res.status(403).json({
      error: 'Apenas gestores autorizados podem configurar a conta e chave Pix de recebimento.',
    });
  }

  const body = req.body ?? {};
  const pixKeyType =
    typeof body.pixKeyType === 'string' && VALID_PIX_TYPES.has(body.pixKeyType.trim())
      ? body.pixKeyType.trim()
      : null;
  const pixKey =
    typeof body.pixKey === 'string' && body.pixKey.trim().length > 0
      ? body.pixKey.trim().slice(0, 140)
      : null;
  const bankName =
    typeof body.bankName === 'string' && body.bankName.trim().length > 0
      ? body.bankName.trim().slice(0, 120)
      : null;
  const bankBranch =
    typeof body.bankBranch === 'string' && body.bankBranch.trim().length > 0
      ? body.bankBranch.trim().slice(0, 20)
      : null;
  const bankAccount =
    typeof body.bankAccount === 'string' && body.bankAccount.trim().length > 0
      ? body.bankAccount.trim().slice(0, 30)
      : null;
  const bankAccountType =
    typeof body.bankAccountType === 'string' &&
    VALID_BANK_ACCOUNT_TYPES.has(body.bankAccountType.trim())
      ? body.bankAccountType.trim()
      : 'checking';
  const accountHolder =
    typeof body.accountHolder === 'string' && body.accountHolder.trim().length > 0
      ? body.accountHolder.trim().slice(0, 140)
      : null;
  const rawDoc =
    typeof body.accountDocument === 'string' ? normalizeDigits(body.accountDocument) : '';

  if (rawDoc) {
    const validDoc =
      (rawDoc.length === 11 && isValidCPF(rawDoc)) ||
      (rawDoc.length === 14 && isValidCNPJ(rawDoc));
    if (!validDoc) {
      return res.status(400).json({
        error: 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido para o titular da conta.',
      });
    }
  }

  if (pixKey && !pixKeyType) {
    return res.status(400).json({ error: 'Selecione o tipo da chave Pix informada.' });
  }

  if ((bankBranch || bankAccount) && !bankName) {
    return res.status(400).json({ error: 'Informe o nome ou código do banco recebedor.' });
  }

  try {
    const [updated] = await db
      .update(agencies)
      .set({
        receivingPixKeyType: pixKey ? pixKeyType : null,
        receivingPixKey: pixKey,
        receivingBankName: bankName,
        receivingBankBranch: bankBranch,
        receivingBankAccount: bankAccount,
        receivingBankAccountType: bankName || bankAccount ? bankAccountType : null,
        receivingAccountHolder: accountHolder,
        receivingAccountDocument: rawDoc || null,
        updatedAt: new Date(),
      })
      .where(eq(agencies.id, req.agencyId!))
      .returning();

    await db.insert(auditLogs).values({
      agencyId: req.agencyId!,
      actorUserId: req.dbUser!.id,
      action: 'configure',
      entityType: 'receiving_account',
      entityId: String(req.agencyId!),
      summary: `Dados de recebimento atualizados (${pixKey ? `Pix ${pixKeyType}` : 'sem Pix'}${bankName ? `, Banco ${bankName}` : ''}).`,
    });

    res.json({
      receivingAccount: {
        pixKeyType: updated.receivingPixKeyType,
        pixKey: updated.receivingPixKey,
        bankName: updated.receivingBankName,
        bankBranch: updated.receivingBankBranch,
        bankAccount: updated.receivingBankAccount,
        bankAccountType: updated.receivingBankAccountType,
        accountHolder: updated.receivingAccountHolder,
        accountDocument: updated.receivingAccountDocument,
      },
    });
  } catch (error) {
    console.error('Erro ao salvar conta e Pix de recebimento:', error);
    res.status(500).json({ error: 'Falha ao salvar dados de recebimento da imobiliária.' });
  }
});

router.get('/agency/audit-logs', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  if (
    !hasPermission(req.memberRole, req.memberPermissions, 'team_manage') &&
    !hasPermission(req.memberRole, req.memberPermissions, 'integrations_manage')
  ) {
    return res.status(403).json({ error: 'Permissão insuficiente para visualizar auditoria.' });
  }
  try {
    const rows = await db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        summary: auditLogs.summary,
        createdAt: auditLogs.createdAt,
        actorName: users.fullName,
        actorEmail: users.email,
      })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.actorUserId, users.id))
      .where(eq(auditLogs.agencyId, req.agencyId!))
      .orderBy(desc(auditLogs.createdAt))
      .limit(50);

    res.json({ logs: rows });
  } catch (error) {
    console.error('Erro ao listar auditoria:', error);
    res.status(500).json({ error: 'Falha ao carregar registros de auditoria.' });
  }
});

router.get('/agency/subscription', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  if (
    !hasPermission(req.memberRole, req.memberPermissions, 'team_manage') &&
    !hasPermission(req.memberRole, req.memberPermissions, 'integrations_manage')
  ) {
    return res.status(403).json({ error: 'Permissão insuficiente para visualizar dados da assinatura.' });
  }
  try {
    const [sub] = await db
      .select({
        id: saasSubscriptions.id,
        status: saasSubscriptions.status,
        amountCents: saasSubscriptions.amountCents,
        currentPeriodStart: saasSubscriptions.currentPeriodStart,
        currentPeriodEnd: saasSubscriptions.currentPeriodEnd,
        planCode: plans.code,
        planName: plans.name,
        maxUsers: plans.maxUsers,
        maxProperties: plans.maxProperties,
        features: plans.featuresJson,
      })
      .from(saasSubscriptions)
      .innerJoin(plans, eq(saasSubscriptions.planId, plans.id))
      .where(eq(saasSubscriptions.agencyId, req.agencyId!))
      .orderBy(desc(saasSubscriptions.createdAt))
      .limit(1);

    res.json({ subscription: sub ?? null });
  } catch (error) {
    console.error('Erro ao buscar assinatura:', error);
    res.status(500).json({ error: 'Falha ao carregar assinatura da imobiliária.' });
  }
});

const VALID_WA_PROVIDERS = new Set(['none', 'webhook', 'evolution', 'zapi']);

function formatNotificationSettings(
  row?: typeof agencyNotificationSettings.$inferSelect | null,
) {
  return {
    autoSendWhatsapp: Boolean(row?.autoSendWhatsapp ?? false),
    sendOnGenerate: row?.sendOnGenerate ?? true,
    sendReminderDaysBefore: Number(row?.sendReminderDaysBefore ?? 3),
    sendOverdueReminder: Boolean(row?.sendOverdueReminder ?? false),
    sendReceiptOnPaid: row?.sendReceiptOnPaid ?? true,
    whatsappMessageTemplate: row?.whatsappMessageTemplate || DEFAULT_WHATSAPP_MESSAGE_TEMPLATE,
    receiptWhatsappMessageTemplate:
      row?.receiptWhatsappMessageTemplate || DEFAULT_RECEIPT_WHATSAPP_MESSAGE_TEMPLATE,
    whatsappProvider: (row?.whatsappProvider as 'none' | 'webhook' | 'evolution' | 'zapi') || 'none',
    whatsappApiUrl: row?.whatsappApiUrl ?? '',
    whatsappApiTokenConfigured: Boolean(row?.whatsappApiTokenEnc),
    whatsappInstanceName: row?.whatsappInstanceName ?? '',
    updatedAt: row?.updatedAt ?? null,
  };
}

router.get(
  '/agency/notification-settings',
  requireAuth,
  requireAgency,
  async (req: AuthRequest, res) => {
    try {
      const [row] = await db
        .select()
        .from(agencyNotificationSettings)
        .where(eq(agencyNotificationSettings.agencyId, req.agencyId!))
        .limit(1);

      res.json({ settings: formatNotificationSettings(row) });
    } catch (error) {
      console.error('Erro ao carregar configurações de WhatsApp:', error);
      res.status(500).json({ error: 'Falha ao carregar configurações de WhatsApp.' });
    }
  },
);

router.put(
  '/agency/notification-settings',
  requireAuth,
  requireAgency,
  async (req: AuthRequest, res) => {
    if (
      !hasPermission(req.memberRole, req.memberPermissions, 'integrations_manage') &&
      !hasPermission(req.memberRole, req.memberPermissions, 'team_manage')
    ) {
      return res.status(403).json({
        error: 'Apenas gestores autorizados podem alterar o envio automático por WhatsApp.',
      });
    }

    const body = req.body ?? {};
    const whatsappProvider =
      typeof body.whatsappProvider === 'string' && VALID_WA_PROVIDERS.has(body.whatsappProvider)
        ? body.whatsappProvider
        : 'none';
    const whatsappApiUrl =
      typeof body.whatsappApiUrl === 'string' ? body.whatsappApiUrl.trim().slice(0, 400) : '';

    if (whatsappProvider !== 'none' && whatsappApiUrl && !isSafeWebhookUrl(whatsappApiUrl)) {
      return res.status(400).json({
        error: 'A URL da API de WhatsApp deve ser um endereço HTTPS público válido.',
      });
    }

    const sendReminderDaysBefore = Math.min(
      30,
      Math.max(0, Math.round(Number(body.sendReminderDaysBefore ?? 3))),
    );

    try {
      const [existing] = await db
        .select()
        .from(agencyNotificationSettings)
        .where(eq(agencyNotificationSettings.agencyId, req.agencyId!))
        .limit(1);

      let whatsappApiTokenEnc = existing?.whatsappApiTokenEnc ?? null;
      if (body.clearWhatsappToken === true) {
        whatsappApiTokenEnc = null;
      } else if (
        typeof body.whatsappApiToken === 'string' &&
        body.whatsappApiToken.trim().length > 0
      ) {
        whatsappApiTokenEnc = encryptSecret(body.whatsappApiToken.trim());
      }

      const payload = {
        autoSendEmail: false,
        autoSendWhatsapp: Boolean(body.autoSendWhatsapp),
        sendOnGenerate: body.sendOnGenerate !== false,
        sendReminderDaysBefore,
        sendOverdueReminder: Boolean(body.sendOverdueReminder),
        sendReceiptOnPaid: body.sendReceiptOnPaid !== false,
        whatsappMessageTemplate:
          typeof body.whatsappMessageTemplate === 'string' && body.whatsappMessageTemplate.trim()
            ? body.whatsappMessageTemplate.trim().slice(0, 4000)
            : DEFAULT_WHATSAPP_MESSAGE_TEMPLATE,
        receiptWhatsappMessageTemplate:
          typeof body.receiptWhatsappMessageTemplate === 'string' &&
          body.receiptWhatsappMessageTemplate.trim()
            ? body.receiptWhatsappMessageTemplate.trim().slice(0, 4000)
            : DEFAULT_RECEIPT_WHATSAPP_MESSAGE_TEMPLATE,
        whatsappProvider,
        whatsappApiUrl: whatsappApiUrl || null,
        whatsappApiTokenEnc,
        whatsappInstanceName:
          typeof body.whatsappInstanceName === 'string' && body.whatsappInstanceName.trim()
            ? body.whatsappInstanceName.trim().slice(0, 120)
            : null,
        updatedAt: new Date(),
      };

      let saved: typeof agencyNotificationSettings.$inferSelect;
      if (existing) {
        [saved] = await db
          .update(agencyNotificationSettings)
          .set(payload)
          .where(eq(agencyNotificationSettings.agencyId, req.agencyId!))
          .returning();
      } else {
        [saved] = await db
          .insert(agencyNotificationSettings)
          .values({ agencyId: req.agencyId!, ...payload })
          .returning();
      }

      // Atualiza também o telefone/WhatsApp principal da imobiliária se informado
      if (typeof body.senderPhone === 'string' && body.senderPhone.trim()) {
        await db
          .update(agencies)
          .set({ phone: body.senderPhone.trim().slice(0, 40), updatedAt: new Date() })
          .where(eq(agencies.id, req.agencyId!));
      }

      await db.insert(auditLogs).values({
        agencyId: req.agencyId!,
        actorUserId: req.dbUser!.id,
        action: 'configure',
        entityType: 'notification_settings',
        entityId: String(req.agencyId!),
        summary: `WhatsApp automático atualizado (${saved.autoSendWhatsapp ? 'ativo' : 'inativo'}, comprovante na baixa: ${saved.sendReceiptOnPaid ? 'ativo' : 'inativo'}).`,
      });

      res.json({ settings: formatNotificationSettings(saved) });
    } catch (error) {
      console.error('Erro ao salvar configurações de WhatsApp:', error);
      res.status(500).json({ error: 'Falha ao salvar configurações de WhatsApp.' });
    }
  },
);

router.post(
  '/agency/notification-settings/test-whatsapp',
  requireAuth,
  requireAgency,
  async (req: AuthRequest, res) => {
    if (
      !hasPermission(req.memberRole, req.memberPermissions, 'integrations_manage') &&
      !hasPermission(req.memberRole, req.memberPermissions, 'team_manage')
    ) {
      return res.status(403).json({ error: 'Permissão insuficiente.' });
    }
    const toPhone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    if (!toPhone) {
      return res.status(400).json({ error: 'Informe um número de WhatsApp com DDD para teste.' });
    }
    try {
      await sendTestWhatsapp(req.agencyId!, toPhone);
      res.json({ ok: true, message: `Mensagem de teste enviada para ${toPhone}.` });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Falha ao enviar teste de WhatsApp.' });
    }
  },
);

router.get(
  '/agency/dispatch-logs',
  requireAuth,
  requireAgency,
  async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select({
          id: chargeDispatches.id,
          chargeId: chargeDispatches.chargeId,
          channel: chargeDispatches.channel,
          triggerType: chargeDispatches.triggerType,
          recipient: chargeDispatches.recipient,
          status: chargeDispatches.status,
          errorMessage: chargeDispatches.errorMessage,
          sentAt: chargeDispatches.sentAt,
          chargeDescription: charges.description,
        })
        .from(chargeDispatches)
        .leftJoin(charges, eq(chargeDispatches.chargeId, charges.id))
        .where(
          and(
            eq(chargeDispatches.agencyId, req.agencyId!),
            eq(chargeDispatches.channel, 'whatsapp'),
          ),
        )
        .orderBy(desc(chargeDispatches.sentAt))
        .limit(50);

      res.json({ logs: rows });
    } catch (error) {
      console.error('Erro ao listar histórico de envios:', error);
      res.status(500).json({ error: 'Falha ao carregar histórico de envios.' });
    }
  },
);

export default router;
