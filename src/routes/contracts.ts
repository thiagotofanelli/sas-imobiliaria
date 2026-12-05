import { Router } from 'express';
import { and, desc, eq, ilike, inArray, ne, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  contractHistory,
  contractReadjustments,
  contracts,
  documents,
  financialCategories,
  financialTransactions,
  notifications,
  people,
  properties,
  propertyHistory,
  users,
} from '../db/schema.ts';
import { AuthRequest, requireAgency, requireAuth, requirePermission } from '../middleware/auth.ts';

const router = Router();

const VALID_STATUSES = new Set([
  'draft',
  'awaiting_docs',
  'awaiting_signature',
  'active',
  'suspended',
  'ended',
  'cancelled',
]);

function computeContractAlerts(contract: typeof contracts.$inferSelect) {
  const alerts: { code: string; level: 'warning' | 'danger' | 'info'; message: string }[] = [];
  const today = new Date();
  const todayIso = today.toISOString().slice(0, 10);
  const in60Days = new Date(today.getTime() + 60 * 86400000).toISOString().slice(0, 10);

  if (contract.status === 'awaiting_docs') {
    alerts.push({
      code: 'pending_docs',
      level: 'warning',
      message: 'Aguardando documentação obrigatória.',
    });
  }
  if (contract.status === 'awaiting_signature') {
    alerts.push({
      code: 'pending_signature',
      level: 'info',
      message: 'Pronto e aguardando assinatura das partes.',
    });
  }
  if (
    contract.status === 'active' &&
    contract.endDate &&
    contract.endDate >= todayIso &&
    contract.endDate <= in60Days
  ) {
    alerts.push({
      code: 'expiring_soon',
      level: 'warning',
      message: `Vencimento previsto em ${contract.endDate.split('-').reverse().join('/')}.`,
    });
  }
  if (contract.status === 'active' && contract.endDate && contract.endDate < todayIso) {
    alerts.push({
      code: 'expired',
      level: 'danger',
      message: 'Prazo contratual vencido — verificar renovação ou encerramento.',
    });
  }
  if (
    contract.status === 'active' &&
    contract.type === 'rent' &&
    contract.readjustmentBaseMonth
  ) {
    const currentMonth = String(today.getMonth() + 1).padStart(2, '0');
    if (contract.readjustmentBaseMonth.startsWith(currentMonth)) {
      alerts.push({
        code: 'readjustment_due',
        level: 'info',
        message: `Mês-base de reajuste (${contract.readjustmentIndex}) vigente.`,
      });
    }
  }
  return alerts;
}

async function ensureInitialReceivableForContract(
  tx: any,
  agencyId: number,
  ctr: typeof contracts.$inferSelect,
) {
  if (ctr.status !== 'active') return;

  const amountCents =
    ctr.type === 'rent'
      ? Number(ctr.monthlyRentCents || 0) +
        Number(ctr.condoFeeCents || 0) +
        Number(ctr.iptuCents || 0)
      : Number(ctr.negotiatedValueCents || 0);

  if (amountCents <= 0) return;

  const currentMonth = new Date().toISOString().slice(0, 7);
  const startMonth = ctr.startDate.slice(0, 7);
  const referenceMonth =
    ctr.type === 'rent' ? (startMonth > currentMonth ? startMonth : currentMonth) : startMonth;

  const [existing] = await tx
    .select({ id: financialTransactions.id })
    .from(financialTransactions)
    .where(
      and(
        eq(financialTransactions.agencyId, agencyId),
        eq(financialTransactions.contractId, ctr.id),
        eq(financialTransactions.referenceMonth, referenceMonth),
        ne(financialTransactions.status, 'cancelled'),
      ),
    )
    .limit(1);

  if (existing) return;

  const incomeCats = await tx
    .select()
    .from(financialCategories)
    .where(
      and(
        eq(financialCategories.agencyId, agencyId),
        eq(financialCategories.kind, 'income'),
      ),
    );

  const keyword = ctr.type === 'rent' ? 'alugu' : 'vend';
  const matchedCat =
    incomeCats.find((c: typeof financialCategories.$inferSelect) =>
      c.name.toLowerCase().includes(keyword),
    ) || incomeCats[0];

  const dueDate =
    ctr.type === 'rent'
      ? `${referenceMonth}-${String(Math.min(28, Math.max(1, ctr.dueDay || 10))).padStart(2, '0')}`
      : ctr.startDate;

  const [monthY, monthM] = referenceMonth.split('-');
  const description =
    ctr.type === 'rent'
      ? `Aluguel + encargos · Contrato ${ctr.code} (${monthM}/${monthY})`
      : `Venda de imóvel · Contrato ${ctr.code}`;

  await tx.insert(financialTransactions).values({
    agencyId,
    type: 'receivable',
    categoryId: matchedCat?.id ?? null,
    description,
    contractId: ctr.id,
    propertyId: ctr.propertyId,
    personId: ctr.clientPersonId,
    referenceMonth,
    paymentMethod: ctr.billingPaymentMethod || 'PIX',
    dueDate,
    amountCents,
    paidAmountCents: 0,
    status: 'pending',
  });
}

router.get('/contracts', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const type = typeof req.query.type === 'string' ? req.query.type.trim() : '';
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(5, Number(req.query.limit || 15)));

  try {
    const conditions = [eq(contracts.agencyId, agencyId)];
    if (status && VALID_STATUSES.has(status)) {
      conditions.push(eq(contracts.status, status));
    }
    if (type === 'rent' || type === 'sale') {
      conditions.push(eq(contracts.type, type));
    }
    if (search) {
      const pattern = `%${search}%`;
      const cond = or(ilike(contracts.code, pattern), ilike(contracts.notes, pattern));
      if (cond) conditions.push(cond);
    }

    const matched = await db
      .select()
      .from(contracts)
      .where(and(...conditions))
      .orderBy(desc(contracts.createdAt));

    const total = matched.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;
    const paged = matched.slice(offset, offset + limit);

    const propIds = Array.from(new Set(paged.map((c) => c.propertyId)));
    const personIds = Array.from(
      new Set(
        paged
          .flatMap((c) => [c.ownerPersonId, c.clientPersonId, c.guarantorPersonId, c.brokerPersonId])
          .filter((id): id is number => id !== null),
      ),
    );

    const [propsRows, peopleRows] = await Promise.all([
      propIds.length > 0
        ? db
            .select({
              id: properties.id,
              internalCode: properties.internalCode,
              title: properties.title,
            })
            .from(properties)
            .where(and(eq(properties.agencyId, agencyId), inArray(properties.id, propIds)))
        : Promise.resolve([]),
      personIds.length > 0
        ? db
            .select({ id: people.id, fullName: people.fullName })
            .from(people)
            .where(and(eq(people.agencyId, agencyId), inArray(people.id, personIds)))
        : Promise.resolve([]),
    ]);

    const propMap = new Map(propsRows.map((p) => [p.id, p]));
    const personMap = new Map(peopleRows.map((p) => [p.id, p.fullName]));

    res.json({
      items: paged.map((c) => {
        const prop = propMap.get(c.propertyId);
        return {
          ...c,
          propertyCode: prop?.internalCode ?? null,
          propertyTitle: prop?.title ?? null,
          ownerName: c.ownerPersonId ? personMap.get(c.ownerPersonId) ?? null : null,
          clientName: personMap.get(c.clientPersonId) ?? null,
          guarantorName: c.guarantorPersonId ? personMap.get(c.guarantorPersonId) ?? null : null,
          brokerName: c.brokerPersonId ? personMap.get(c.brokerPersonId) ?? null : null,
          alerts: computeContractAlerts(c),
        };
      }),
      total,
      page,
      limit,
      totalPages,
    });
  } catch (error) {
    console.error('Erro ao listar contratos:', error);
    res.status(500).json({ error: 'Falha ao consultar contratos.' });
  }
});

router.get('/contracts/:id', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Identificador inválido.' });
  }

  try {
    const [contract] = await db
      .select()
      .from(contracts)
      .where(and(eq(contracts.agencyId, agencyId), eq(contracts.id, id)))
      .limit(1);
    if (!contract) {
      return res.status(404).json({ error: 'Contrato não encontrado.' });
    }

    const personIds = [
      contract.ownerPersonId,
      contract.clientPersonId,
      contract.guarantorPersonId,
      contract.brokerPersonId,
    ].filter((pid): pid is number => pid !== null);

    const [propRows, peopleRows, history, linkedDocs, readjustments] = await Promise.all([
      db
        .select()
        .from(properties)
        .where(and(eq(properties.agencyId, agencyId), eq(properties.id, contract.propertyId)))
        .limit(1),
      personIds.length > 0
        ? db
            .select()
            .from(people)
            .where(and(eq(people.agencyId, agencyId), inArray(people.id, personIds)))
        : Promise.resolve([]),
      db
        .select({
          id: contractHistory.id,
          eventType: contractHistory.eventType,
          description: contractHistory.description,
          changesJson: contractHistory.changesJson,
          createdAt: contractHistory.createdAt,
          actorName: users.fullName,
        })
        .from(contractHistory)
        .leftJoin(users, eq(contractHistory.actorUserId, users.id))
        .where(and(eq(contractHistory.agencyId, agencyId), eq(contractHistory.contractId, id)))
        .orderBy(desc(contractHistory.createdAt)),
      db
        .select({
          id: documents.id,
          title: documents.title,
          category: documents.category,
          fileName: documents.fileName,
          expiresAt: documents.expiresAt,
          createdAt: documents.createdAt,
        })
        .from(documents)
        .where(and(eq(documents.agencyId, agencyId), eq(documents.contractId, id))),
      db
        .select({
          id: contractReadjustments.id,
          agencyId: contractReadjustments.agencyId,
          contractId: contractReadjustments.contractId,
          indexName: contractReadjustments.indexName,
          percentage: contractReadjustments.percentage,
          previousRentCents: contractReadjustments.previousRentCents,
          newRentCents: contractReadjustments.newRentCents,
          notes: contractReadjustments.notes,
          appliedByName: users.fullName,
          appliedAt: contractReadjustments.appliedAt,
        })
        .from(contractReadjustments)
        .leftJoin(users, eq(contractReadjustments.appliedByUserId, users.id))
        .where(
          and(
            eq(contractReadjustments.agencyId, agencyId),
            eq(contractReadjustments.contractId, id),
          ),
        )
        .orderBy(desc(contractReadjustments.appliedAt)),
    ]);

    const personMap = new Map(peopleRows.map((p) => [p.id, p]));

    res.json({
      contract: {
        ...contract,
        alerts: computeContractAlerts(contract),
      },
      property: propRows[0] ?? null,
      owner: contract.ownerPersonId ? personMap.get(contract.ownerPersonId) ?? null : null,
      client: personMap.get(contract.clientPersonId) ?? null,
      guarantor: contract.guarantorPersonId
        ? personMap.get(contract.guarantorPersonId) ?? null
        : null,
      broker: contract.brokerPersonId ? personMap.get(contract.brokerPersonId) ?? null : null,
      history,
      documents: linkedDocs,
      readjustments,
    });
  } catch (error) {
    console.error('Erro ao buscar detalhes do contrato:', error);
    res.status(500).json({ error: 'Falha ao carregar ficha do contrato.' });
  }
});

router.post(
  '/contracts',
  requireAuth,
  requireAgency,
  requirePermission('contracts_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const body = req.body ?? {};

    const code =
      typeof body.code === 'string' && body.code.trim()
        ? body.code.trim().toUpperCase()
        : `CTR-${Date.now().toString().slice(-6)}`;
    const type = body.type === 'sale' ? 'sale' : 'rent';
    const status = VALID_STATUSES.has(body.status) ? body.status : 'draft';
    const propertyId = Number(body.propertyId);
    const clientPersonId = Number(body.clientPersonId);
    const ownerPersonId = body.ownerPersonId ? Number(body.ownerPersonId) : null;
    const guarantorPersonId = body.guarantorPersonId ? Number(body.guarantorPersonId) : null;
    const brokerPersonId = body.brokerPersonId ? Number(body.brokerPersonId) : null;
    const startDate = typeof body.startDate === 'string' ? body.startDate.trim() : '';

    if (!Number.isInteger(propertyId) || !Number.isInteger(clientPersonId) || !startDate) {
      return res.status(400).json({
        error: 'Informe imóvel, cliente (inquilino/comprador) e data de início do contrato.',
      });
    }

    try {
      const dup = await db
        .select({ id: contracts.id })
        .from(contracts)
        .where(and(eq(contracts.agencyId, agencyId), eq(contracts.code, code)))
        .limit(1);
      if (dup.length > 0) {
        return res.status(409).json({ error: `Código de contrato ${code} já utilizado.` });
      }

      const [prop] = await db
        .select()
        .from(properties)
        .where(and(eq(properties.agencyId, agencyId), eq(properties.id, propertyId)))
        .limit(1);
      if (!prop) {
        return res.status(400).json({ error: 'Imóvel não encontrado na imobiliária.' });
      }

      const idsToCheck = [clientPersonId, ownerPersonId, guarantorPersonId, brokerPersonId].filter(
        (id): id is number => id !== null,
      );
      const validPeople = await db
        .select({ id: people.id })
        .from(people)
        .where(and(eq(people.agencyId, agencyId), inArray(people.id, idsToCheck)));
      if (validPeople.length !== new Set(idsToCheck).size) {
        return res
          .status(400)
          .json({ error: 'Uma ou mais pessoas vinculadas não pertencem à imobiliária.' });
      }

      const created = await db.transaction(async (tx) => {
        const [ctr] = await tx
          .insert(contracts)
          .values({
            agencyId,
            code,
            type,
            status,
            propertyId,
            ownerPersonId: ownerPersonId ?? prop.ownerPersonId,
            clientPersonId,
            guarantorPersonId,
            brokerPersonId: brokerPersonId ?? prop.brokerPersonId,
            startDate,
            endDate: body.endDate ? String(body.endDate).trim() : null,
            negotiatedValueCents: Math.max(0, Math.round(Number(body.negotiatedValueCents || 0))),
            monthlyRentCents: Math.max(0, Math.round(Number(body.monthlyRentCents || 0))),
            dueDay: Math.min(28, Math.max(1, Number(body.dueDay || 10))),
            condoFeeCents: Math.max(0, Math.round(Number(body.condoFeeCents || 0))),
            iptuCents: Math.max(0, Math.round(Number(body.iptuCents || 0))),
            lateFeePercent: String(Number(body.lateFeePercent ?? 2).toFixed(2)),
            dailyInterestPercent: String(Number(body.dailyInterestPercent ?? 0.033).toFixed(3)),
            readjustmentIndex: body.readjustmentIndex ? String(body.readjustmentIndex) : 'IGPM',
            readjustmentConditions: body.readjustmentConditions
              ? String(body.readjustmentConditions).trim()
              : null,
            readjustmentBaseMonth: body.readjustmentBaseMonth
              ? String(body.readjustmentBaseMonth).trim()
              : null,
            agencyCommissionPercent: String(
              Number(body.agencyCommissionPercent ?? 10).toFixed(2),
            ),
            brokerCommissionPercent: String(Number(body.brokerCommissionPercent ?? 0).toFixed(2)),
            autoGenerateBilling: Boolean(body.autoGenerateBilling),
            billingDaysBeforeDue: Math.min(25, Math.max(1, Number(body.billingDaysBeforeDue || 10))),
            billingPaymentMethod: 'PIX',
            notes: body.notes ? String(body.notes).trim() : null,
          })
          .returning();

        if (status === 'active') {
          const nextPropStatus = type === 'sale' ? 'sold' : 'rented';
          await tx
            .update(properties)
            .set({ status: nextPropStatus, updatedAt: new Date() })
            .where(and(eq(properties.agencyId, agencyId), eq(properties.id, propertyId)));
          await tx.insert(propertyHistory).values({
            agencyId,
            propertyId,
            actorUserId: req.dbUser!.id,
            eventType: 'contract_active',
            description: `Contrato ${code} ativado; status do imóvel atualizado para ${nextPropStatus}.`,
          });
        }

        await ensureInitialReceivableForContract(tx, agencyId, ctr);

        await tx.insert(contractHistory).values({
          agencyId,
          contractId: ctr.id,
          actorUserId: req.dbUser!.id,
          eventType: 'created',
          description: `Contrato ${code} criado com status "${status}".`,
        });

        await tx.insert(auditLogs).values({
          agencyId,
          actorUserId: req.dbUser!.id,
          action: 'create',
          entityType: 'contract',
          entityId: String(ctr.id),
          summary: `Contrato ${code} (${type === 'rent' ? 'Locação' : 'Venda'}) cadastrado.`,
        });

        return ctr;
      });

      res.status(201).json({ contract: created });
    } catch (error) {
      console.error('Erro ao cadastrar contrato:', error);
      res.status(500).json({ error: 'Falha ao cadastrar contrato.' });
    }
  },
);

router.patch(
  '/contracts/:id',
  requireAuth,
  requireAgency,
  requirePermission('contracts_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }

    const body = req.body ?? {};
    try {
      const [current] = await db
        .select()
        .from(contracts)
        .where(and(eq(contracts.agencyId, agencyId), eq(contracts.id, id)))
        .limit(1);
      if (!current) {
        return res.status(404).json({ error: 'Contrato não encontrado.' });
      }

      const nextStatus = body.status && VALID_STATUSES.has(body.status) ? body.status : current.status;
      const nextType = body.type === 'sale' ? 'sale' : body.type === 'rent' ? 'rent' : current.type;

      const updated = await db.transaction(async (tx) => {
        const [ctr] = await tx
          .update(contracts)
          .set({
            type: nextType,
            status: nextStatus,
            ownerPersonId:
              body.ownerPersonId !== undefined
                ? body.ownerPersonId
                  ? Number(body.ownerPersonId)
                  : null
                : current.ownerPersonId,
            guarantorPersonId:
              body.guarantorPersonId !== undefined
                ? body.guarantorPersonId
                  ? Number(body.guarantorPersonId)
                  : null
                : current.guarantorPersonId,
            brokerPersonId:
              body.brokerPersonId !== undefined
                ? body.brokerPersonId
                  ? Number(body.brokerPersonId)
                  : null
                : current.brokerPersonId,
            startDate: body.startDate ? String(body.startDate).trim() : current.startDate,
            endDate:
              body.endDate !== undefined
                ? body.endDate
                  ? String(body.endDate).trim()
                  : null
                : current.endDate,
            negotiatedValueCents:
              body.negotiatedValueCents !== undefined
                ? Math.max(0, Math.round(Number(body.negotiatedValueCents || 0)))
                : current.negotiatedValueCents,
            monthlyRentCents:
              body.monthlyRentCents !== undefined
                ? Math.max(0, Math.round(Number(body.monthlyRentCents || 0)))
                : current.monthlyRentCents,
            dueDay:
              body.dueDay !== undefined
                ? Math.min(28, Math.max(1, Number(body.dueDay || 10)))
                : current.dueDay,
            condoFeeCents:
              body.condoFeeCents !== undefined
                ? Math.max(0, Math.round(Number(body.condoFeeCents || 0)))
                : current.condoFeeCents,
            iptuCents:
              body.iptuCents !== undefined
                ? Math.max(0, Math.round(Number(body.iptuCents || 0)))
                : current.iptuCents,
            lateFeePercent:
              body.lateFeePercent !== undefined
                ? String(Number(body.lateFeePercent || 0).toFixed(2))
                : current.lateFeePercent,
            dailyInterestPercent:
              body.dailyInterestPercent !== undefined
                ? String(Number(body.dailyInterestPercent || 0).toFixed(3))
                : current.dailyInterestPercent,
            readjustmentIndex: body.readjustmentIndex
              ? String(body.readjustmentIndex)
              : current.readjustmentIndex,
            readjustmentConditions:
              body.readjustmentConditions !== undefined
                ? body.readjustmentConditions
                  ? String(body.readjustmentConditions).trim()
                  : null
                : current.readjustmentConditions,
            readjustmentBaseMonth:
              body.readjustmentBaseMonth !== undefined
                ? body.readjustmentBaseMonth
                  ? String(body.readjustmentBaseMonth).trim()
                  : null
                : current.readjustmentBaseMonth,
            agencyCommissionPercent:
              body.agencyCommissionPercent !== undefined
                ? String(Number(body.agencyCommissionPercent || 0).toFixed(2))
                : current.agencyCommissionPercent,
            brokerCommissionPercent:
              body.brokerCommissionPercent !== undefined
                ? String(Number(body.brokerCommissionPercent || 0).toFixed(2))
                : current.brokerCommissionPercent,
            autoGenerateBilling:
              body.autoGenerateBilling !== undefined
                ? Boolean(body.autoGenerateBilling)
                : current.autoGenerateBilling,
            billingDaysBeforeDue:
              body.billingDaysBeforeDue !== undefined
                ? Math.min(25, Math.max(1, Number(body.billingDaysBeforeDue || 10)))
                : current.billingDaysBeforeDue,
            billingPaymentMethod: 'PIX',
            notes:
              body.notes !== undefined
                ? body.notes
                  ? String(body.notes).trim()
                  : null
                : current.notes,
            updatedAt: new Date(),
          })
          .where(and(eq(contracts.agencyId, agencyId), eq(contracts.id, id)))
          .returning();

        if (current.status !== nextStatus) {
          if (nextStatus === 'active') {
            await tx
              .update(properties)
              .set({ status: nextType === 'sale' ? 'sold' : 'rented', updatedAt: new Date() })
              .where(and(eq(properties.agencyId, agencyId), eq(properties.id, ctr.propertyId)));
          } else if (['ended', 'cancelled'].includes(nextStatus)) {
            await tx
              .update(properties)
              .set({ status: 'available', updatedAt: new Date() })
              .where(and(eq(properties.agencyId, agencyId), eq(properties.id, ctr.propertyId)));
          }
        }

        await ensureInitialReceivableForContract(tx, agencyId, ctr);

        await tx.insert(contractHistory).values({
          agencyId,
          contractId: id,
          actorUserId: req.dbUser!.id,
          eventType: 'updated',
          description:
            current.status !== nextStatus
              ? `Status do contrato alterado de "${current.status}" para "${nextStatus}".`
              : `Condições do contrato ${ctr.code} atualizadas.`,
        });

        await tx.insert(auditLogs).values({
          agencyId,
          actorUserId: req.dbUser!.id,
          action: 'update',
          entityType: 'contract',
          entityId: String(id),
          summary: `Contrato ${ctr.code} atualizado.`,
        });

        return ctr;
      });

      res.json({ contract: updated });
    } catch (error) {
      console.error('Erro ao atualizar contrato:', error);
      res.status(500).json({ error: 'Falha ao atualizar contrato.' });
    }
  },
);

router.delete(
  '/contracts/:id',
  requireAuth,
  requireAgency,
  requirePermission('contracts_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }

    try {
      const [current] = await db
        .select()
        .from(contracts)
        .where(and(eq(contracts.agencyId, agencyId), eq(contracts.id, id)))
        .limit(1);
      if (!current) {
        return res.status(404).json({ error: 'Contrato não encontrado.' });
      }
      if (current.status === 'active') {
        return res.status(409).json({
          error: 'Contratos ativos devem ser encerrados ou cancelados antes de excluir.',
        });
      }

      await db
        .delete(contracts)
        .where(and(eq(contracts.agencyId, agencyId), eq(contracts.id, id)));

      await db.insert(auditLogs).values({
        agencyId,
        actorUserId: req.dbUser!.id,
        action: 'delete',
        entityType: 'contract',
        entityId: String(id),
        summary: `Contrato ${current.code} excluído.`,
      });

      res.json({ deletedId: id });
    } catch (error) {
      console.error('Erro ao excluir contrato:', error);
      res.status(500).json({ error: 'Falha ao excluir contrato.' });
    }
  },
);

router.post(
  '/contracts/:id/readjust',
  requireAuth,
  requireAgency,
  requirePermission('contracts_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Contrato inválido.' });
    }

    const body = req.body ?? {};
    const validIndexes = new Set(['IGPM', 'IPCA', 'INPC', 'FIXED']);
    const indexName = validIndexes.has(String(body.indexName || '').toUpperCase())
      ? String(body.indexName).toUpperCase()
      : 'IGPM';
    const percentage = Number(body.percentage);
    const notes = typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim() : null;

    if (!Number.isFinite(percentage) || percentage <= -100 || percentage > 200) {
      return res.status(400).json({
        error: 'Informe um percentual de reajuste válido (entre -99% e +200%).',
      });
    }

    try {
      const [current] = await db
        .select()
        .from(contracts)
        .where(and(eq(contracts.agencyId, agencyId), eq(contracts.id, id)))
        .limit(1);

      if (!current) {
        return res.status(404).json({ error: 'Contrato não encontrado.' });
      }
      if (current.type !== 'rent') {
        return res.status(400).json({ error: 'Reajuste anual se aplica apenas a contratos de locação.' });
      }

      const previousRentCents = Number(current.monthlyRentCents || 0);
      if (previousRentCents <= 0) {
        return res.status(400).json({ error: 'O contrato não possui valor de aluguel mensal configurado.' });
      }

      const newRentCents = Math.max(0, Math.round(previousRentCents * (1 + percentage / 100)));

      const result = await db.transaction(async (tx) => {
        const [updatedCtr] = await tx
          .update(contracts)
          .set({
            monthlyRentCents: newRentCents,
            readjustmentIndex: indexName,
            updatedAt: new Date(),
          })
          .where(and(eq(contracts.agencyId, agencyId), eq(contracts.id, id)))
          .returning();

        const [readj] = await tx
          .insert(contractReadjustments)
          .values({
            agencyId,
            contractId: id,
            indexName,
            percentage: percentage.toFixed(3),
            previousRentCents,
            newRentCents,
            notes,
            appliedByUserId: req.dbUser!.id,
          })
          .returning();

        const prevFmt = (previousRentCents / 100).toFixed(2).replace('.', ',');
        const newFmt = (newRentCents / 100).toFixed(2).replace('.', ',');

        await tx.insert(contractHistory).values({
          agencyId,
          contractId: id,
          actorUserId: req.dbUser!.id,
          eventType: 'readjustment',
          description: `Reajuste anual (${indexName} ${percentage.toFixed(2)}%): aluguel atualizado de R$ ${prevFmt} para R$ ${newFmt}.`,
          changesJson: { indexName, percentage, previousRentCents, newRentCents, notes },
        });

        await tx.insert(auditLogs).values({
          agencyId,
          actorUserId: req.dbUser!.id,
          action: 'readjust_contract',
          entityType: 'contract',
          entityId: String(id),
          summary: `Reajuste ${indexName} (${percentage.toFixed(2)}%) aplicado ao contrato ${current.code}.`,
        });

        await tx
          .insert(notifications)
          .values({
            agencyId,
            type: 'readjustment',
            level: 'info',
            title: `Reajuste aplicado ao contrato ${current.code}`,
            message: `${indexName} (${percentage.toFixed(2)}%): novo aluguel de R$ ${newFmt}.`,
            entityType: 'contract',
            entityId: String(id),
          })
          .onConflictDoNothing();

        return { contract: updatedCtr, readjustment: readj };
      });

      res.json(result);
    } catch (error) {
      console.error('Erro ao aplicar reajuste no contrato:', error);
      res.status(500).json({ error: 'Falha ao aplicar reajuste anual.' });
    }
  },
);

export default router;
