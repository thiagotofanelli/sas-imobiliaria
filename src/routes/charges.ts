import { Router } from 'express';
import { and, desc, eq, ilike, inArray, lt, ne, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  agencies,
  auditLogs,
  charges,
  contracts,
  financialTransactions,
  notifications,
  people,
  properties,
} from '../db/schema.ts';
import { AuthRequest, requireAgency, requireAuth, requirePermission } from '../middleware/auth.ts';
import { BillingError, issueAgencyCharge } from '../services/billingEngine.ts';
import { runDailyBillingSweep } from '../services/billingScheduler.ts';
import { settleChargeAndDistribute } from '../services/billingSettlement.ts';
import {
  dispatchChargeReceiptNotifications,
  sendChargeWhatsapp,
} from '../services/chargeDispatcher.ts';

const router = Router();

const VALID_METHODS = new Set(['PIX']);
const VALID_STATUSES = new Set([
  'unpaid',
  'paid',
  'pending',
  'received',
  'confirmed',
  'overdue',
  'cancelled',
  'refunded',
  'failed',
]);

router.get('/charges', requireAuth, requireAgency, requirePermission('charges'), async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  const status =
    typeof req.query.status === 'string' && VALID_STATUSES.has(req.query.status)
      ? req.query.status
      : '';
  const paymentMethod =
    typeof req.query.paymentMethod === 'string' && VALID_METHODS.has(req.query.paymentMethod)
      ? req.query.paymentMethod
      : '';
  const referenceMonth =
    typeof req.query.referenceMonth === 'string' ? req.query.referenceMonth.trim() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
  const offset = (page - 1) * limit;

  try {
    const todayIso = new Date().toISOString().slice(0, 10);
    const baseConditions = [eq(charges.agencyId, agencyId)];
    if (paymentMethod) baseConditions.push(eq(charges.paymentMethod, paymentMethod));
    if (referenceMonth) baseConditions.push(eq(charges.referenceMonth, referenceMonth));
    if (search) {
      const pattern = `%${search}%`;
      const cond = or(
        ilike(charges.description, pattern),
        ilike(charges.pixCopyPaste, pattern),
      );
      if (cond) baseConditions.push(cond);
    }

    const conditions = [...baseConditions];
    if (status === 'unpaid') {
      conditions.push(inArray(charges.status, ['pending', 'overdue']));
    } else if (status === 'paid') {
      conditions.push(inArray(charges.status, ['received', 'confirmed']));
    } else if (status === 'overdue') {
      const cond = or(
        eq(charges.status, 'overdue'),
        and(eq(charges.status, 'pending'), lt(charges.dueDate, todayIso)),
      );
      if (cond) conditions.push(cond);
    } else if (status) {
      conditions.push(eq(charges.status, status));
    }

    const baseWhereClause = and(...baseConditions);
    const whereClause = and(...conditions);

    const [[{ total }], [countsRow]] = await Promise.all([
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(charges)
        .where(whereClause),
      db
        .select({
          all: sql<number>`count(*)::int`,
          unpaid: sql<number>`count(*) filter (where ${charges.status} in ('pending', 'overdue'))::int`,
          paid: sql<number>`count(*) filter (where ${charges.status} in ('received', 'confirmed'))::int`,
          cancelled: sql<number>`count(*) filter (where ${charges.status} = 'cancelled')::int`,
        })
        .from(charges)
        .where(baseWhereClause),
    ]);

    const rows = await db
      .select()
      .from(charges)
      .where(whereClause)
      .orderBy(desc(charges.dueDate), desc(charges.id))
      .limit(limit)
      .offset(offset);

    const personIds = Array.from(
      new Set(
        rows
          .flatMap((r) => [r.payerPersonId, r.ownerPersonId])
          .filter((id): id is number => id !== null),
      ),
    );
    const propIds = Array.from(
      new Set(rows.map((r) => r.propertyId).filter((id): id is number => id !== null)),
    );
    const contractIds = Array.from(
      new Set(rows.map((r) => r.contractId).filter((id): id is number => id !== null)),
    );

    const [ppl, props, ctrs] = await Promise.all([
      personIds.length > 0
        ? db
            .select({
              id: people.id,
              fullName: people.fullName,
              documentNumber: people.documentNumber,
              email: people.email,
              phone: people.phone,
              whatsapp: people.whatsapp,
            })
            .from(people)
            .where(and(eq(people.agencyId, agencyId), inArray(people.id, personIds)))
        : Promise.resolve([]),
      propIds.length > 0
        ? db
            .select({ id: properties.id, internalCode: properties.internalCode, title: properties.title })
            .from(properties)
            .where(and(eq(properties.agencyId, agencyId), inArray(properties.id, propIds)))
        : Promise.resolve([]),
      contractIds.length > 0
        ? db
            .select({ id: contracts.id, code: contracts.code })
            .from(contracts)
            .where(and(eq(contracts.agencyId, agencyId), inArray(contracts.id, contractIds)))
        : Promise.resolve([]),
    ]);

    const personMap = new Map(ppl.map((p) => [p.id, p]));
    const propMap = new Map(props.map((p) => [p.id, p]));
    const ctrMap = new Map(ctrs.map((c) => [c.id, c.code]));

    res.json({
      items: rows.map((r) => ({
        ...r,
        effectiveStatus: r.status === 'pending' && r.dueDate < todayIso ? 'overdue' : r.status,
        payerName: personMap.get(r.payerPersonId)?.fullName ?? null,
        payerDocument: personMap.get(r.payerPersonId)?.documentNumber ?? null,
        payerEmail: personMap.get(r.payerPersonId)?.email ?? null,
        payerPhone: personMap.get(r.payerPersonId)?.phone ?? null,
        payerWhatsapp: personMap.get(r.payerPersonId)?.whatsapp ?? null,
        ownerName: r.ownerPersonId ? personMap.get(r.ownerPersonId)?.fullName ?? null : null,
        propertyCode: r.propertyId ? propMap.get(r.propertyId)?.internalCode ?? null : null,
        propertyTitle: r.propertyId ? propMap.get(r.propertyId)?.title ?? null : null,
        contractCode: r.contractId ? ctrMap.get(r.contractId) ?? null : null,
      })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      counts: countsRow || { all: 0, unpaid: 0, paid: 0, cancelled: 0 },
    });
  } catch (error) {
    console.error('Erro ao listar cobranças:', error);
    res.status(500).json({ error: 'Falha ao carregar cobranças.' });
  }
});

// Contratos prontos para gerar cobrança Pix no mês selecionado (sem duplicidade)
router.get(
  '/charges/ready-contracts',
  requireAuth,
  requireAgency,
  requirePermission('charges'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const month =
      typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month.trim())
        ? req.query.month.trim()
        : new Date().toISOString().slice(0, 7);

    try {
      const [agencyRow, agencyContracts] = await Promise.all([
        db
          .select({
            receivingPixKey: agencies.receivingPixKey,
            receivingBankAccount: agencies.receivingBankAccount,
            receivingBankName: agencies.receivingBankName,
          })
          .from(agencies)
          .where(eq(agencies.id, agencyId))
          .limit(1),
        db
          .select()
          .from(contracts)
          .where(
            and(
              eq(contracts.agencyId, agencyId),
              inArray(contracts.status, ['active', 'awaiting_signature']),
            ),
          )
          .orderBy(desc(contracts.createdAt)),
      ]);

      const existingMonthCharges = await db
        .select({ contractId: charges.contractId })
        .from(charges)
        .where(
          and(
            eq(charges.agencyId, agencyId),
            eq(charges.referenceMonth, month),
            ne(charges.status, 'cancelled'),
          ),
        );

      const alreadyChargedIds = new Set(
        existingMonthCharges.map((c) => c.contractId).filter((id): id is number => id !== null),
      );

      const pendingContracts = agencyContracts.filter((c) => {
        if (alreadyChargedIds.has(c.id)) return false;
        const totalCents =
          c.type === 'rent'
            ? Number(c.monthlyRentCents || 0) + Number(c.condoFeeCents || 0) + Number(c.iptuCents || 0)
            : Number(c.negotiatedValueCents || 0);
        return totalCents > 0;
      });

      const propIds = Array.from(new Set(pendingContracts.map((c) => c.propertyId)));
      const clientIds = Array.from(new Set(pendingContracts.map((c) => c.clientPersonId)));

      const [propsRows, pplRows] = await Promise.all([
        propIds.length > 0
          ? db
              .select({ id: properties.id, internalCode: properties.internalCode, title: properties.title })
              .from(properties)
              .where(and(eq(properties.agencyId, agencyId), inArray(properties.id, propIds)))
          : Promise.resolve([]),
        clientIds.length > 0
          ? db
              .select({ id: people.id, fullName: people.fullName, documentNumber: people.documentNumber })
              .from(people)
              .where(and(eq(people.agencyId, agencyId), inArray(people.id, clientIds)))
          : Promise.resolve([]),
      ]);

      const propMap = new Map(propsRows.map((p) => [p.id, p]));
      const pplMap = new Map(pplRows.map((p) => [p.id, p]));

      const [yy, mm] = month.split('-');
      const items = pendingContracts.map((c) => {
        const totalCents =
          c.type === 'rent'
            ? Number(c.monthlyRentCents || 0) + Number(c.condoFeeCents || 0) + Number(c.iptuCents || 0)
            : Number(c.negotiatedValueCents || 0);
        const safeDay = String(Math.min(Math.max(1, c.dueDay || 10), 28)).padStart(2, '0');
        const prop = propMap.get(c.propertyId);
        const client = pplMap.get(c.clientPersonId);

        return {
          id: c.id,
          code: c.code,
          type: c.type,
          status: c.status,
          dueDay: c.dueDay,
          dueDate: `${yy}-${mm}-${safeDay}`,
          billingPaymentMethod: 'PIX',
          autoGenerateBilling: c.autoGenerateBilling,
          totalCents,
          propertyCode: prop?.internalCode ?? null,
          propertyTitle: prop?.title ?? null,
          clientName: client?.fullName ?? null,
          clientDocument: client?.documentNumber ?? null,
        };
      });

      const rec = agencyRow[0];
      res.json({
        month,
        directReceivingConfigured: Boolean(
          rec?.receivingPixKey || rec?.receivingBankAccount || rec?.receivingBankName,
        ),
        items,
      });
    } catch (error) {
      console.error('Erro ao listar contratos prontos para cobrança:', error);
      res.status(500).json({ error: 'Falha ao verificar contratos para cobrança.' });
    }
  },
);

router.post(
  '/charges',
  requireAuth,
  requireAgency,
  requirePermission('charges_emit'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const body = req.body ?? {};
    const paymentMethod = VALID_METHODS.has(body.paymentMethod) ? body.paymentMethod : null;

    try {
      const created = await issueAgencyCharge({
        agencyId,
        contractId: body.contractId ? Number(body.contractId) : null,
        sourceTransactionId: body.sourceTransactionId ? Number(body.sourceTransactionId) : null,
        payerPersonId: body.payerPersonId ? Number(body.payerPersonId) : null,
        ownerPersonId: body.ownerPersonId ? Number(body.ownerPersonId) : null,
        propertyId: body.propertyId ? Number(body.propertyId) : null,
        referenceMonth: typeof body.referenceMonth === 'string' ? body.referenceMonth.trim() : null,
        paymentMethod,
        dueDate: typeof body.dueDate === 'string' ? body.dueDate.trim() : null,
        amountCents: body.amountCents !== undefined ? Number(body.amountCents) : null,
        description: typeof body.description === 'string' ? body.description.trim() : null,
        finePercent: body.finePercent !== undefined ? Number(body.finePercent) : null,
        dailyInterestPercent:
          body.dailyInterestPercent !== undefined ? Number(body.dailyInterestPercent) : null,
        agencyCommissionPercent:
          body.agencyCommissionPercent !== undefined ? Number(body.agencyCommissionPercent) : null,
        brokerCommissionPercent:
          body.brokerCommissionPercent !== undefined ? Number(body.brokerCommissionPercent) : null,
        actorUserId: req.dbUser!.id,
      });

      res.status(201).json({ charge: created });
    } catch (error: any) {
      if (error instanceof BillingError) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error('Erro ao emitir cobrança:', error);
      res.status(500).json({ error: error.message || 'Falha ao gerar cobrança.' });
    }
  },
);

// Emissão em lote com 1 clique para os contratos pendentes do mês
router.post(
  '/charges/batch-generate',
  requireAuth,
  requireAgency,
  requirePermission('charges_emit'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const body = req.body ?? {};
    const referenceMonth =
      typeof body.referenceMonth === 'string' && /^\d{4}-\d{2}$/.test(body.referenceMonth.trim())
        ? body.referenceMonth.trim()
        : new Date().toISOString().slice(0, 7);
    const filterIds: number[] = Array.isArray(body.contractIds)
      ? body.contractIds.map((v: unknown) => Number(v)).filter((n: number) => Number.isInteger(n) && n > 0)
      : [];

    try {
      const targetContracts = await db
        .select()
        .from(contracts)
        .where(
          filterIds.length > 0
            ? and(eq(contracts.agencyId, agencyId), inArray(contracts.id, filterIds))
            : and(
                eq(contracts.agencyId, agencyId),
                inArray(contracts.status, ['active', 'awaiting_signature']),
              ),
        );

      const generated: any[] = [];
      const errors: { contractId: number; code: string; reason: string }[] = [];
      let skippedCount = 0;

      for (const ctr of targetContracts) {
        const totalCents =
          ctr.type === 'rent'
            ? Number(ctr.monthlyRentCents || 0) +
              Number(ctr.condoFeeCents || 0) +
              Number(ctr.iptuCents || 0)
            : Number(ctr.negotiatedValueCents || 0);

        if (totalCents <= 0) {
          skippedCount++;
          continue;
        }

        try {
          const chg = await issueAgencyCharge({
            agencyId,
            contractId: ctr.id,
            referenceMonth,
            actorUserId: req.dbUser!.id,
          });
          generated.push(chg);
        } catch (err: any) {
          if (err instanceof BillingError && err.statusCode === 409) {
            skippedCount++;
          } else {
            errors.push({
              contractId: ctr.id,
              code: ctr.code,
              reason: err?.message || 'Erro ao emitir cobrança.',
            });
          }
        }
      }

      res.json({
        referenceMonth,
        generatedCount: generated.length,
        skippedCount,
        items: generated,
        errors,
      });
    } catch (error) {
      console.error('Erro na emissão em lote:', error);
      res.status(500).json({ error: 'Falha ao gerar cobranças em lote.' });
    }
  },
);

// Gerar cobrança Pix em 1 clique a partir de uma conta a receber do Financeiro
router.post(
  '/charges/from-transaction/:txId',
  requireAuth,
  requireAgency,
  requirePermission('charges_emit'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const txId = Number(req.params.txId);
    if (!Number.isInteger(txId) || txId <= 0) {
      return res.status(400).json({ error: 'Lançamento financeiro inválido.' });
    }

    const body = req.body ?? {};
    const paymentMethod = VALID_METHODS.has(body.paymentMethod) ? body.paymentMethod : null;

    try {
      const created = await issueAgencyCharge({
        agencyId,
        sourceTransactionId: txId,
        paymentMethod,
        actorUserId: req.dbUser!.id,
      });
      res.status(201).json({ charge: created });
    } catch (error: any) {
      if (error instanceof BillingError) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error('Erro ao gerar cobrança de lançamento:', error);
      res.status(500).json({ error: error.message || 'Falha ao gerar cobrança.' });
    }
  },
);

// Disparo manual da rotina automática para a imobiliária ativa
router.post(
  '/charges/run-auto-billing',
  requireAuth,
  requireAgency,
  requirePermission('charges_emit'),
  async (req: AuthRequest, res) => {
    try {
      const result = await runDailyBillingSweep(req.agencyId!);
      res.json(result);
    } catch (error) {
      console.error('Erro ao executar recorrência manual:', error);
      res.status(500).json({ error: 'Falha ao executar rotina de recorrência.' });
    }
  },
);

// Enviar cobrança Pix ou comprovante de pagamento por WhatsApp (API configurada ou link direto)
router.post(
  '/charges/:id/send-whatsapp',
  requireAuth,
  requireAgency,
  requirePermission('charges'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }
    const isReceipt = req.body?.type === 'receipt';
    const overridePhone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : null;
    try {
      const result = await sendChargeWhatsapp({
        agencyId,
        chargeId: id,
        triggerType: isReceipt ? 'receipt_manual' : 'manual',
        isReceipt,
        overridePhone,
      });
      if (!result.ok) {
        return res.status(400).json({
          error: result.error || 'Falha ao enviar WhatsApp.',
          fallbackWaUrl: result.fallbackWaUrl,
        });
      }
      res.json(result);
    } catch (error: any) {
      console.error('Erro ao enviar WhatsApp da cobrança:', error);
      res.status(500).json({ error: error?.message || 'Falha ao enviar WhatsApp.' });
    }
  },
);

router.post(
  '/charges/:id/manual-settle',
  requireAuth,
  requireAgency,
  requirePermission('financial_settle'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }

    const body = req.body ?? {};
    try {
      const [charge] = await db
        .select()
        .from(charges)
        .where(and(eq(charges.agencyId, agencyId), eq(charges.id, id)))
        .limit(1);
      if (!charge) return res.status(404).json({ error: 'Cobrança não encontrada.' });
      if (charge.status === 'received' || charge.status === 'confirmed') {
        return res.status(409).json({ error: 'Esta cobrança já foi liquidada.' });
      }

      const paidAmountCents = Math.max(
        0,
        Math.round(Number(body.paidAmountCents || charge.amountCents)),
      );
      const paidAt = body.paidAt ? new Date(`${body.paidAt}T12:00:00Z`) : new Date();

      const updated = await settleChargeAndDistribute({
        agencyId,
        chargeId: charge.id,
        paidAmountCents,
        paidAt: Number.isNaN(paidAt.getTime()) ? new Date() : paidAt,
        sourceLabel: 'Baixa manual na imobiliária',
        actorUserId: req.dbUser!.id,
      });

      await db
        .insert(notifications)
        .values({
          agencyId,
          type: 'payment_received',
          level: 'success',
          title: 'Recebimento confirmado',
          message: `${charge.description} — R$ ${(paidAmountCents / 100).toFixed(2).replace('.', ',')}.`,
          entityType: 'charge',
          entityId: String(charge.id),
          dedupKey: `payment_received:${agencyId}:${charge.id}`,
        })
        .onConflictDoNothing();

      let receiptDispatch = { whatsappSent: false };
      try {
        receiptDispatch = await dispatchChargeReceiptNotifications(agencyId, charge.id);
      } catch (err) {
        console.warn('[ReceiptDispatch] Erro ao enviar comprovante WhatsApp na baixa:', err);
      }

      res.json({ charge: updated, receiptDispatch });
    } catch (error: any) {
      console.error('Erro na baixa manual da cobrança:', error);
      res.status(500).json({ error: error.message || 'Falha ao confirmar recebimento.' });
    }
  },
);

router.post(
  '/charges/:id/cancel',
  requireAuth,
  requireAgency,
  requirePermission('charges_emit'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }

    try {
      const [charge] = await db
        .select()
        .from(charges)
        .where(and(eq(charges.agencyId, agencyId), eq(charges.id, id)))
        .limit(1);
      if (!charge) return res.status(404).json({ error: 'Cobrança não encontrada.' });
      if (charge.status === 'received' || charge.status === 'confirmed') {
        return res.status(409).json({ error: 'Cobranças já pagas não podem ser canceladas.' });
      }

      await db.transaction(async (tx) => {
        await tx
          .update(charges)
          .set({ status: 'cancelled', updatedAt: new Date() })
          .where(and(eq(charges.agencyId, agencyId), eq(charges.id, id)));

        await tx
          .update(financialTransactions)
          .set({ status: 'cancelled', updatedAt: new Date() })
          .where(
            and(
              eq(financialTransactions.agencyId, agencyId),
              eq(financialTransactions.chargeId, id),
              eq(financialTransactions.type, 'receivable'),
            ),
          );

        await tx.insert(auditLogs).values({
          agencyId,
          actorUserId: req.dbUser!.id,
          action: 'cancel_charge',
          entityType: 'charge',
          entityId: String(id),
          summary: `Cobrança "${charge.description}" cancelada.`,
        });
      });

      res.json({ cancelledId: id });
    } catch (error: any) {
      console.error('Erro ao cancelar cobrança:', error);
      res.status(500).json({ error: error.message || 'Falha ao cancelar cobrança.' });
    }
  },
);

export default router;
