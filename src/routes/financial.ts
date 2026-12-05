import { Router } from 'express';
import { and, asc, desc, eq, gte, ilike, inArray, lt, lte, ne, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  agencies,
  auditLogs,
  charges,
  commissions,
  contracts,
  financialCategories,
  financialTransactions,
  people,
  properties,
} from '../db/schema.ts';
import { AuthRequest, requireAgency, requireAuth, requirePermission } from '../middleware/auth.ts';
import { settleChargeAndDistribute } from '../services/billingSettlement.ts';
import { dispatchChargeReceiptNotifications } from '../services/chargeDispatcher.ts';

const router = Router();

const VALID_TX_TYPES = new Set(['receivable', 'payable']);
const VALID_TX_STATUSES = new Set(['unpaid', 'pending', 'paid', 'overdue', 'cancelled']);

async function buildTransactionFilters(agencyId: number, query: Record<string, any>) {
  const type = typeof query.type === 'string' && VALID_TX_TYPES.has(query.type) ? query.type : '';
  const status =
    typeof query.status === 'string' && VALID_TX_STATUSES.has(query.status) ? query.status : '';
  const categoryId = query.categoryId ? Number(query.categoryId) : 0;
  const propertyId = query.propertyId ? Number(query.propertyId) : 0;
  const personId = query.personId ? Number(query.personId) : 0;
  const contractId = query.contractId ? Number(query.contractId) : 0;
  const ownerPersonId = query.ownerPersonId ? Number(query.ownerPersonId) : 0;
  const fromDate = typeof query.fromDate === 'string' ? query.fromDate.trim() : '';
  const toDate = typeof query.toDate === 'string' ? query.toDate.trim() : '';
  const search = typeof query.search === 'string' ? query.search.trim() : '';

  const conditions = [eq(financialTransactions.agencyId, agencyId)];
  const todayIso = new Date().toISOString().slice(0, 10);
  if (type) conditions.push(eq(financialTransactions.type, type));
  if (status === 'unpaid') {
    conditions.push(inArray(financialTransactions.status, ['pending', 'overdue']));
  } else if (status === 'overdue') {
    const cond = or(
      eq(financialTransactions.status, 'overdue'),
      and(eq(financialTransactions.status, 'pending'), lt(financialTransactions.dueDate, todayIso)),
    );
    if (cond) conditions.push(cond);
  } else if (status) {
    conditions.push(eq(financialTransactions.status, status));
  }
  if (categoryId > 0) conditions.push(eq(financialTransactions.categoryId, categoryId));
  if (propertyId > 0) conditions.push(eq(financialTransactions.propertyId, propertyId));
  if (personId > 0) conditions.push(eq(financialTransactions.personId, personId));
  if (contractId > 0) conditions.push(eq(financialTransactions.contractId, contractId));
  if (fromDate) conditions.push(gte(financialTransactions.dueDate, fromDate));
  if (toDate) conditions.push(lte(financialTransactions.dueDate, toDate));
  if (search) {
    const pattern = `%${search}%`;
    const cond = or(
      ilike(financialTransactions.description, pattern),
      ilike(financialTransactions.notes, pattern),
    );
    if (cond) conditions.push(cond);
  }

  if (ownerPersonId > 0) {
    const ownerProps = await db
      .select({ id: properties.id })
      .from(properties)
      .where(and(eq(properties.agencyId, agencyId), eq(properties.ownerPersonId, ownerPersonId)));
    const propIds = ownerProps.map((p) => p.id);
    if (propIds.length > 0) {
      const cond = or(
        eq(financialTransactions.personId, ownerPersonId),
        inArray(financialTransactions.propertyId, propIds),
      );
      if (cond) conditions.push(cond);
    } else {
      conditions.push(eq(financialTransactions.personId, ownerPersonId));
    }
  }

  return conditions;
}

async function hydrateTransactions(agencyId: number, rows: (typeof financialTransactions.$inferSelect)[]) {
  const catIds = Array.from(
    new Set(rows.map((r) => r.categoryId).filter((id): id is number => id !== null)),
  );
  const propIds = Array.from(
    new Set(rows.map((r) => r.propertyId).filter((id): id is number => id !== null)),
  );
  const personIds = Array.from(
    new Set(rows.map((r) => r.personId).filter((id): id is number => id !== null)),
  );
  const contractIds = Array.from(
    new Set(rows.map((r) => r.contractId).filter((id): id is number => id !== null)),
  );
  const chargeIds = Array.from(
    new Set(rows.map((r) => r.chargeId).filter((id): id is number => id !== null)),
  );

  const [cats, props, ppl, ctrs, chgs] = await Promise.all([
    catIds.length > 0
      ? db
          .select({ id: financialCategories.id, name: financialCategories.name })
          .from(financialCategories)
          .where(and(eq(financialCategories.agencyId, agencyId), inArray(financialCategories.id, catIds)))
      : Promise.resolve([]),
    propIds.length > 0
      ? db
          .select({ id: properties.id, internalCode: properties.internalCode, title: properties.title })
          .from(properties)
          .where(and(eq(properties.agencyId, agencyId), inArray(properties.id, propIds)))
      : Promise.resolve([]),
    personIds.length > 0
      ? db
          .select({ id: people.id, fullName: people.fullName })
          .from(people)
          .where(and(eq(people.agencyId, agencyId), inArray(people.id, personIds)))
      : Promise.resolve([]),
    contractIds.length > 0
      ? db
          .select({ id: contracts.id, code: contracts.code })
          .from(contracts)
          .where(and(eq(contracts.agencyId, agencyId), inArray(contracts.id, contractIds)))
      : Promise.resolve([]),
    chargeIds.length > 0
      ? db
          .select({ id: charges.id, status: charges.status })
          .from(charges)
          .where(and(eq(charges.agencyId, agencyId), inArray(charges.id, chargeIds)))
      : Promise.resolve([]),
  ]);

  const catMap = new Map(cats.map((c) => [c.id, c.name]));
  const propMap = new Map(props.map((p) => [p.id, p]));
  const personMap = new Map(ppl.map((p) => [p.id, p.fullName]));
  const ctrMap = new Map(ctrs.map((c) => [c.id, c.code]));
  const chgMap = new Map(chgs.map((c) => [c.id, c]));

  const todayIso = new Date().toISOString().slice(0, 10);

  return rows.map((r) => {
    const effectiveStatus =
      r.status === 'pending' && r.dueDate < todayIso ? 'overdue' : r.status;
    return {
      ...r,
      effectiveStatus,
      categoryName: r.categoryId ? catMap.get(r.categoryId) ?? null : null,
      propertyCode: r.propertyId ? propMap.get(r.propertyId)?.internalCode ?? null : null,
      propertyTitle: r.propertyId ? propMap.get(r.propertyId)?.title ?? null : null,
      personName: r.personId ? personMap.get(r.personId) ?? null : null,
      contractCode: r.contractId ? ctrMap.get(r.contractId) ?? null : null,
      chargeStatus: r.chargeId ? chgMap.get(r.chargeId)?.status ?? null : null,
    };
  });
}

router.get('/financial/categories', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  try {
    const rows = await db
      .select()
      .from(financialCategories)
      .where(eq(financialCategories.agencyId, agencyId))
      .orderBy(asc(financialCategories.kind), asc(financialCategories.name));
    res.json({ items: rows });
  } catch (error) {
    console.error('Erro ao listar categorias financeiras:', error);
    res.status(500).json({ error: 'Falha ao carregar categorias financeiras.' });
  }
});

router.post(
  '/financial/categories',
  requireAuth,
  requireAgency,
  requirePermission('financial_settle'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const kind = req.body?.kind === 'expense' ? 'expense' : 'income';
    if (name.length < 2) {
      return res.status(400).json({ error: 'Informe o nome da categoria.' });
    }
    try {
      const [created] = await db
        .insert(financialCategories)
        .values({ agencyId, name, kind, isSystem: false })
        .returning();
      res.status(201).json({ category: created });
    } catch (error) {
      console.error('Erro ao criar categoria:', error);
      res.status(500).json({ error: 'Falha ao salvar categoria.' });
    }
  },
);

router.delete(
  '/financial/categories/:id',
  requireAuth,
  requireAgency,
  requirePermission('financial_settle'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }
    try {
      const [cat] = await db
        .select()
        .from(financialCategories)
        .where(and(eq(financialCategories.agencyId, agencyId), eq(financialCategories.id, id)))
        .limit(1);
      if (!cat) return res.status(404).json({ error: 'Categoria não encontrada.' });
      if (cat.isSystem) {
        return res.status(409).json({ error: 'Categorias padrão do sistema não podem ser excluídas.' });
      }
      await db
        .delete(financialCategories)
        .where(and(eq(financialCategories.agencyId, agencyId), eq(financialCategories.id, id)));
      res.json({ deletedId: id });
    } catch (error) {
      console.error('Erro ao excluir categoria:', error);
      res.status(500).json({ error: 'Falha ao excluir categoria.' });
    }
  },
);

router.get('/financial/summary', requireAuth, requireAgency, requirePermission('financial'), async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  try {
    const conditions = await buildTransactionFilters(agencyId, req.query as Record<string, any>);
    const rows = await db
      .select()
      .from(financialTransactions)
      .where(and(...conditions));

    const todayIso = new Date().toISOString().slice(0, 10);

    let totalReceivedCents = 0;
    let totalReceivablePendingCents = 0;
    let totalReceivableOverdueCents = 0;
    let totalPaidExpenseCents = 0;
    let totalPayablePendingCents = 0;
    let totalPayableOverdueCents = 0;

    const monthlyMap = new Map<
      string,
      { month: string; incomeCents: number; expenseCents: number; expectedIncomeCents: number }
    >();

    for (const tx of rows) {
      if (tx.status === 'cancelled') continue;
      const monthKey = tx.dueDate.slice(0, 7);
      if (!monthlyMap.has(monthKey)) {
        monthlyMap.set(monthKey, {
          month: monthKey,
          incomeCents: 0,
          expenseCents: 0,
          expectedIncomeCents: 0,
        });
      }
      const m = monthlyMap.get(monthKey)!;
      const isOverdue = tx.status === 'overdue' || (tx.status === 'pending' && tx.dueDate < todayIso);

      if (tx.type === 'receivable') {
        m.expectedIncomeCents += Number(tx.amountCents || 0);
        if (tx.status === 'paid') {
          const val = Number(tx.paidAmountCents || tx.amountCents || 0);
          totalReceivedCents += val;
          m.incomeCents += val;
        } else if (isOverdue) {
          totalReceivableOverdueCents += Number(tx.amountCents || 0);
        } else {
          totalReceivablePendingCents += Number(tx.amountCents || 0);
        }
      } else if (tx.type === 'payable') {
        if (tx.status === 'paid') {
          const val = Number(tx.paidAmountCents || tx.amountCents || 0);
          totalPaidExpenseCents += val;
          m.expenseCents += val;
        } else if (isOverdue) {
          totalPayableOverdueCents += Number(tx.amountCents || 0);
          m.expenseCents += Number(tx.amountCents || 0);
        } else {
          totalPayablePendingCents += Number(tx.amountCents || 0);
          m.expenseCents += Number(tx.amountCents || 0);
        }
      }
    }

    const monthlyCashFlow = Array.from(monthlyMap.values()).sort((a, b) =>
      a.month.localeCompare(b.month),
    );

    res.json({
      totals: {
        totalReceivedCents,
        totalReceivablePendingCents,
        totalReceivableOverdueCents,
        totalPaidExpenseCents,
        totalPayablePendingCents,
        totalPayableOverdueCents,
        netBalanceCents: totalReceivedCents - totalPaidExpenseCents,
        projectedBalanceCents:
          totalReceivedCents +
          totalReceivablePendingCents -
          totalPaidExpenseCents -
          totalPayablePendingCents -
          totalPayableOverdueCents,
      },
      monthlyCashFlow,
    });
  } catch (error) {
    console.error('Erro ao calcular resumo financeiro:', error);
    res.status(500).json({ error: 'Falha ao carregar fluxo de caixa.' });
  }
});

router.get('/financial/transactions', requireAuth, requireAgency, requirePermission('financial'), async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
  const offset = (page - 1) * limit;

  try {
    const baseQuery = { ...(req.query as Record<string, any>), status: '' };
    const [conditions, baseConditions] = await Promise.all([
      buildTransactionFilters(agencyId, req.query as Record<string, any>),
      buildTransactionFilters(agencyId, baseQuery),
    ]);
    const whereClause = and(...conditions);
    const baseWhereClause = and(...baseConditions);

    const [[{ total }], [countsRow]] = await Promise.all([
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(financialTransactions)
        .where(whereClause),
      db
        .select({
          all: sql<number>`count(*)::int`,
          unpaid: sql<number>`count(*) filter (where ${financialTransactions.status} in ('pending', 'overdue'))::int`,
          paid: sql<number>`count(*) filter (where ${financialTransactions.status} = 'paid')::int`,
          cancelled: sql<number>`count(*) filter (where ${financialTransactions.status} = 'cancelled')::int`,
        })
        .from(financialTransactions)
        .where(baseWhereClause),
    ]);

    const rows = await db
      .select()
      .from(financialTransactions)
      .where(whereClause)
      .orderBy(desc(financialTransactions.dueDate), desc(financialTransactions.id))
      .limit(limit)
      .offset(offset);

    const items = await hydrateTransactions(agencyId, rows);

    res.json({
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      counts: countsRow || { all: 0, unpaid: 0, paid: 0, cancelled: 0 },
    });
  } catch (error) {
    console.error('Erro ao listar lançamentos financeiros:', error);
    res.status(500).json({ error: 'Falha ao listar lançamentos.' });
  }
});

router.get(
  '/financial/transactions/:id/details',
  requireAuth,
  requireAgency,
  requirePermission('financial'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }

    try {
      const [row] = await db
        .select()
        .from(financialTransactions)
        .where(and(eq(financialTransactions.agencyId, agencyId), eq(financialTransactions.id, id)))
        .limit(1);

      if (!row) {
        return res.status(404).json({ error: 'Lançamento financeiro não encontrado.' });
      }

      const [hydrated] = await hydrateTransactions(agencyId, [row]);

      const [agencyRow] = await db
        .select({
          id: agencies.id,
          name: agencies.name,
          legalName: agencies.legalName,
          cnpj: agencies.cnpj,
          creci: agencies.creci,
          email: agencies.email,
          phone: agencies.phone,
          city: agencies.city,
          state: agencies.state,
          primaryColor: agencies.primaryColor,
          receivingPixKeyType: agencies.receivingPixKeyType,
          receivingPixKey: agencies.receivingPixKey,
          receivingBankName: agencies.receivingBankName,
          receivingBankBranch: agencies.receivingBankBranch,
          receivingBankAccount: agencies.receivingBankAccount,
          receivingBankAccountType: agencies.receivingBankAccountType,
          receivingAccountHolder: agencies.receivingAccountHolder,
          receivingAccountDocument: agencies.receivingAccountDocument,
        })
        .from(agencies)
        .where(eq(agencies.id, agencyId))
        .limit(1);

      const [personRow] = row.personId
        ? await db
            .select({
              id: people.id,
              fullName: people.fullName,
              documentNumber: people.documentNumber,
              personType: people.personType,
              phone: people.phone,
              whatsapp: people.whatsapp,
              email: people.email,
              zipCode: people.zipCode,
              street: people.street,
              number: people.number,
              complement: people.complement,
              neighborhood: people.neighborhood,
              city: people.city,
              state: people.state,
            })
            .from(people)
            .where(and(eq(people.agencyId, agencyId), eq(people.id, row.personId)))
            .limit(1)
        : [null];

      const [propertyRow] = row.propertyId
        ? await db
            .select()
            .from(properties)
            .where(and(eq(properties.agencyId, agencyId), eq(properties.id, row.propertyId)))
            .limit(1)
        : [null];

      const [contractRow] = row.contractId
        ? await db
            .select()
            .from(contracts)
            .where(and(eq(contracts.agencyId, agencyId), eq(contracts.id, row.contractId)))
            .limit(1)
        : [null];

      const [chargeRow] = row.chargeId
        ? await db
            .select()
            .from(charges)
            .where(and(eq(charges.agencyId, agencyId), eq(charges.id, row.chargeId)))
            .limit(1)
        : [null];

      const extraPersonIds = Array.from(
        new Set(
          [
            propertyRow?.ownerPersonId,
            contractRow?.ownerPersonId,
            contractRow?.clientPersonId,
            contractRow?.brokerPersonId,
          ].filter((v): v is number => typeof v === 'number' && v > 0),
        ),
      );

      const extraPeople =
        extraPersonIds.length > 0
          ? await db
              .select({ id: people.id, fullName: people.fullName })
              .from(people)
              .where(and(eq(people.agencyId, agencyId), inArray(people.id, extraPersonIds)))
          : [];
      const extraPeopleMap = new Map(extraPeople.map((p) => [p.id, p.fullName]));

      let relatedCommissions: (typeof commissions.$inferSelect)[] = [];
      if (row.chargeId) {
        relatedCommissions = await db
          .select()
          .from(commissions)
          .where(and(eq(commissions.agencyId, agencyId), eq(commissions.chargeId, row.chargeId)))
          .orderBy(asc(commissions.id));
      } else {
        relatedCommissions = await db
          .select()
          .from(commissions)
          .where(and(eq(commissions.agencyId, agencyId), eq(commissions.transactionId, row.id)))
          .orderBy(asc(commissions.id));
      }

      const commPersonIds = Array.from(
        new Set(
          relatedCommissions
            .map((c) => c.personId)
            .filter((v): v is number => typeof v === 'number' && v > 0),
        ),
      );
      const commPeople =
        commPersonIds.length > 0
          ? await db
              .select({ id: people.id, fullName: people.fullName })
              .from(people)
              .where(and(eq(people.agencyId, agencyId), inArray(people.id, commPersonIds)))
          : [];
      const commPeopleMap = new Map(commPeople.map((p) => [p.id, p.fullName]));

      res.json({
        agency: agencyRow
          ? {
              id: agencyRow.id,
              name: agencyRow.name,
              legalName: agencyRow.legalName,
              cnpj: agencyRow.cnpj,
              creci: agencyRow.creci,
              email: agencyRow.email,
              phone: agencyRow.phone,
              city: agencyRow.city,
              state: agencyRow.state,
              primaryColor: agencyRow.primaryColor,
              receivingAccount: {
                pixKeyType: agencyRow.receivingPixKeyType,
                pixKey: agencyRow.receivingPixKey,
                bankName: agencyRow.receivingBankName,
                bankBranch: agencyRow.receivingBankBranch,
                bankAccount: agencyRow.receivingBankAccount,
                bankAccountType: agencyRow.receivingBankAccountType,
                accountHolder: agencyRow.receivingAccountHolder,
                accountDocument: agencyRow.receivingAccountDocument,
              },
            }
          : null,
        transaction: hydrated,
        person: personRow ?? null,
        property: propertyRow
          ? {
              id: propertyRow.id,
              internalCode: propertyRow.internalCode,
              title: propertyRow.title,
              propertyType: propertyRow.propertyType,
              purpose: propertyRow.purpose,
              zipCode: propertyRow.zipCode,
              street: propertyRow.street,
              number: propertyRow.number,
              complement: propertyRow.complement,
              neighborhood: propertyRow.neighborhood,
              city: propertyRow.city,
              state: propertyRow.state,
              ownerName: propertyRow.ownerPersonId
                ? extraPeopleMap.get(propertyRow.ownerPersonId) ?? null
                : null,
            }
          : null,
        contract: contractRow
          ? {
              id: contractRow.id,
              code: contractRow.code,
              type: contractRow.type,
              status: contractRow.status,
              startDate: contractRow.startDate,
              endDate: contractRow.endDate,
              dueDay: contractRow.dueDay,
              monthlyRentCents: contractRow.monthlyRentCents,
              negotiatedValueCents: contractRow.negotiatedValueCents,
              condoFeeCents: contractRow.condoFeeCents,
              iptuCents: contractRow.iptuCents,
              agencyCommissionPercent: contractRow.agencyCommissionPercent,
              brokerCommissionPercent: contractRow.brokerCommissionPercent,
              ownerName: contractRow.ownerPersonId
                ? extraPeopleMap.get(contractRow.ownerPersonId) ?? null
                : null,
              clientName: extraPeopleMap.get(contractRow.clientPersonId) ?? null,
              brokerName: contractRow.brokerPersonId
                ? extraPeopleMap.get(contractRow.brokerPersonId) ?? null
                : null,
            }
          : null,
        charge: chargeRow ?? null,
        commissions: relatedCommissions.map((c) => ({
          ...c,
          personName: c.personId ? commPeopleMap.get(c.personId) ?? null : null,
          contractCode: contractRow?.code ?? null,
        })),
      });
    } catch (error) {
      console.error('Erro ao buscar detalhes do lançamento:', error);
      res.status(500).json({ error: 'Falha ao carregar detalhes do lançamento.' });
    }
  },
);

router.get('/financial/export', requireAuth, requireAgency, requirePermission('financial'), async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  try {
    const conditions = await buildTransactionFilters(agencyId, req.query as Record<string, any>);
    const rows = await db
      .select()
      .from(financialTransactions)
      .where(and(...conditions))
      .orderBy(desc(financialTransactions.dueDate), desc(financialTransactions.id))
      .limit(2000);

    const items = await hydrateTransactions(agencyId, rows);

    const escapeCsv = (val: unknown) => {
      const s = String(val ?? '');
      return `"${s.replace(/"/g, '""')}"`;
    };

    const header = [
      'ID',
      'Tipo',
      'Vencimento',
      'Descrição',
      'Categoria',
      'Pessoa',
      'Imóvel',
      'Contrato',
      'Valor (R$)',
      'Pago (R$)',
      'Status',
      'Forma Pagamento',
      'Data Pagamento',
    ].join(';');

    const lines = items.map((item) => {
      const typeLabel = item.type === 'receivable' ? 'A Receber' : 'A Pagar';
      const amt = (Number(item.amountCents || 0) / 100).toFixed(2).replace('.', ',');
      const paidAmt = (Number(item.paidAmountCents || 0) / 100).toFixed(2).replace('.', ',');
      const paidDate = item.paidAt ? new Date(item.paidAt).toISOString().slice(0, 10) : '';
      return [
        item.id,
        typeLabel,
        item.dueDate,
        item.description,
        item.categoryName || '',
        item.personName || '',
        item.propertyCode || '',
        item.contractCode || '',
        amt,
        paidAmt,
        item.effectiveStatus,
        item.paymentMethod || '',
        paidDate,
      ]
        .map(escapeCsv)
        .join(';');
    });

    const csvContent = `\uFEFF${header}\n${lines.join('\n')}`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="financeiro-imobcore.csv"');
    res.send(csvContent);
  } catch (error) {
    console.error('Erro ao exportar CSV financeiro:', error);
    res.status(500).json({ error: 'Falha ao exportar relatório financeiro.' });
  }
});

router.get(
  '/financial/contracts-status',
  requireAuth,
  requireAgency,
  requirePermission('financial'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const currentMonth = new Date().toISOString().slice(0, 7);

    try {
      const agencyContracts = await db
        .select()
        .from(contracts)
        .where(
          and(
            eq(contracts.agencyId, agencyId),
            ne(contracts.status, 'cancelled'),
            ne(contracts.status, 'ended'),
          ),
        )
        .orderBy(desc(contracts.createdAt));

      if (agencyContracts.length === 0) {
        return res.json({ items: [], currentMonth });
      }

      const contractIds = agencyContracts.map((c) => c.id);
      const propIds = Array.from(new Set(agencyContracts.map((c) => c.propertyId)));
      const clientIds = Array.from(new Set(agencyContracts.map((c) => c.clientPersonId)));

      const [existingTxs, propsRows, peopleRows] = await Promise.all([
        db
          .select({
            contractId: financialTransactions.contractId,
            referenceMonth: financialTransactions.referenceMonth,
          })
          .from(financialTransactions)
          .where(
            and(
              eq(financialTransactions.agencyId, agencyId),
              inArray(financialTransactions.contractId, contractIds),
              ne(financialTransactions.status, 'cancelled'),
            ),
          ),
        db
          .select({ id: properties.id, internalCode: properties.internalCode, title: properties.title })
          .from(properties)
          .where(and(eq(properties.agencyId, agencyId), inArray(properties.id, propIds))),
        db
          .select({ id: people.id, fullName: people.fullName })
          .from(people)
          .where(and(eq(people.agencyId, agencyId), inArray(people.id, clientIds))),
      ]);

      const propMap = new Map(propsRows.map((p) => [p.id, p]));
      const peopleMap = new Map(peopleRows.map((p) => [p.id, p.fullName]));

      const items = agencyContracts
        .map((c) => {
          const totalCents =
            c.type === 'rent'
              ? Number(c.monthlyRentCents || 0) +
                Number(c.condoFeeCents || 0) +
                Number(c.iptuCents || 0)
              : Number(c.negotiatedValueCents || 0);

          const targetMonth =
            c.type === 'rent'
              ? c.startDate.slice(0, 7) > currentMonth
                ? c.startDate.slice(0, 7)
                : currentMonth
              : c.startDate.slice(0, 7);

          const hasTargetMonthTx = existingTxs.some(
            (t) => t.contractId === c.id && t.referenceMonth === targetMonth,
          );
          const hasAnyTx = existingTxs.some((t) => t.contractId === c.id);
          const prop = propMap.get(c.propertyId);

          return {
            id: c.id,
            code: c.code,
            type: c.type,
            status: c.status,
            dueDay: c.dueDay,
            startDate: c.startDate,
            billingPaymentMethod: 'PIX',
            totalCents,
            targetMonth,
            hasTargetMonthTx,
            hasAnyTx,
            propertyCode: prop?.internalCode ?? null,
            propertyTitle: prop?.title ?? null,
            clientName: peopleMap.get(c.clientPersonId) ?? null,
          };
        })
        .filter((item) => item.totalCents > 0);

      res.json({ items, currentMonth });
    } catch (error) {
      console.error('Erro ao verificar contratos no financeiro:', error);
      res.status(500).json({ error: 'Falha ao verificar contratos vinculados.' });
    }
  },
);

router.post(
  '/financial/generate-from-contract',
  requireAuth,
  requireAgency,
  requirePermission('financial_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const contractId = Number(req.body?.contractId);
    const requestedMonth =
      typeof req.body?.referenceMonth === 'string' && /^\d{4}-\d{2}$/.test(req.body.referenceMonth.trim())
        ? req.body.referenceMonth.trim()
        : '';

    if (!Number.isInteger(contractId) || contractId <= 0) {
      return res.status(400).json({ error: 'Contrato inválido.' });
    }

    try {
      const [ctr] = await db
        .select()
        .from(contracts)
        .where(and(eq(contracts.agencyId, agencyId), eq(contracts.id, contractId)))
        .limit(1);

      if (!ctr) {
        return res.status(404).json({ error: 'Contrato não encontrado.' });
      }
      if (ctr.status === 'cancelled' || ctr.status === 'ended') {
        return res.status(409).json({
          error: 'Não é possível gerar lançamento financeiro para contrato encerrado ou cancelado.',
        });
      }

      const amountCents =
        ctr.type === 'rent'
          ? Number(ctr.monthlyRentCents || 0) +
            Number(ctr.condoFeeCents || 0) +
            Number(ctr.iptuCents || 0)
          : Number(ctr.negotiatedValueCents || 0);

      if (amountCents <= 0) {
        return res.status(400).json({
          error: 'O contrato não possui valor de aluguel ou venda configurado.',
        });
      }

      const currentMonth = new Date().toISOString().slice(0, 7);
      const referenceMonth =
        requestedMonth ||
        (ctr.type === 'rent'
          ? ctr.startDate.slice(0, 7) > currentMonth
            ? ctr.startDate.slice(0, 7)
            : currentMonth
          : ctr.startDate.slice(0, 7));

      const [existing] = await db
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

      if (existing) {
        return res.status(409).json({
          error: `Já existe um lançamento financeiro para o contrato ${ctr.code} na competência ${referenceMonth}.`,
        });
      }

      const incomeCats = await db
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
        incomeCats.find((c) => c.name.toLowerCase().includes(keyword)) || incomeCats[0];

      const dueDate =
        ctr.type === 'rent'
          ? `${referenceMonth}-${String(Math.min(28, Math.max(1, ctr.dueDay || 10))).padStart(2, '0')}`
          : ctr.startDate;

      const [monthY, monthM] = referenceMonth.split('-');
      const description =
        ctr.type === 'rent'
          ? `Aluguel + encargos · Contrato ${ctr.code} (${monthM}/${monthY})`
          : `Venda de imóvel · Contrato ${ctr.code}`;

      const [created] = await db
        .insert(financialTransactions)
        .values({
          agencyId,
          type: 'receivable',
          categoryId: matchedCat?.id ?? null,
          description,
          contractId: ctr.id,
          propertyId: ctr.propertyId,
          personId: ctr.clientPersonId,
          referenceMonth,
          paymentMethod: 'PIX',
          dueDate,
          amountCents,
          paidAmountCents: 0,
          status: 'pending',
        })
        .returning();

      await db.insert(auditLogs).values({
        agencyId,
        actorUserId: req.dbUser!.id,
        action: 'create',
        entityType: 'financial_transaction',
        entityId: String(created.id),
        summary: `Lançamento financeiro gerado a partir do contrato ${ctr.code} (${referenceMonth}).`,
      });

      res.status(201).json({ transaction: created });
    } catch (error) {
      console.error('Erro ao gerar lançamento do contrato:', error);
      res.status(500).json({ error: 'Falha ao gerar lançamento do contrato.' });
    }
  },
);

router.post(
  '/financial/transactions',
  requireAuth,
  requireAgency,
  requirePermission('financial_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const body = req.body ?? {};
    const type = VALID_TX_TYPES.has(body.type) ? body.type : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const dueDate = typeof body.dueDate === 'string' ? body.dueDate.trim() : '';
    const amountCents = Math.max(0, Math.round(Number(body.amountCents || 0)));

    if (!type || !description || !dueDate || amountCents <= 0) {
      return res.status(400).json({
        error: 'Informe tipo, descrição, data de vencimento e valor maior que zero.',
      });
    }

    const status = VALID_TX_STATUSES.has(body.status) ? body.status : 'pending';
    const isPaid = status === 'paid';

    try {
      const [created] = await db
        .insert(financialTransactions)
        .values({
          agencyId,
          type,
          categoryId: body.categoryId ? Number(body.categoryId) : null,
          description,
          contractId: body.contractId ? Number(body.contractId) : null,
          propertyId: body.propertyId ? Number(body.propertyId) : null,
          personId: body.personId ? Number(body.personId) : null,
          referenceMonth: body.referenceMonth ? String(body.referenceMonth).trim() : dueDate.slice(0, 7),
          paymentMethod: body.paymentMethod ? String(body.paymentMethod).trim() : null,
          dueDate,
          paidAt: isPaid ? new Date() : null,
          amountCents,
          paidAmountCents: isPaid ? Number(body.paidAmountCents || amountCents) : 0,
          status,
          receivingAccountInfo:
            typeof body.receivingAccountInfo === 'string' && body.receivingAccountInfo.trim()
              ? body.receivingAccountInfo.trim().slice(0, 400)
              : null,
          notes: body.notes ? String(body.notes).trim() : null,
        })
        .returning();

      await db.insert(auditLogs).values({
        agencyId,
        actorUserId: req.dbUser!.id,
        action: 'create',
        entityType: 'financial_transaction',
        entityId: String(created.id),
        summary: `Lançamento (${type === 'receivable' ? 'A Receber' : 'A Pagar'}): "${description}" no valor de R$ ${(amountCents / 100).toFixed(2)}.`,
      });

      res.status(201).json({ transaction: created });
    } catch (error) {
      console.error('Erro ao criar lançamento:', error);
      res.status(500).json({ error: 'Falha ao cadastrar lançamento financeiro.' });
    }
  },
);

router.patch(
  '/financial/transactions/:id',
  requireAuth,
  requireAgency,
  requirePermission('financial_write'),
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
        .from(financialTransactions)
        .where(and(eq(financialTransactions.agencyId, agencyId), eq(financialTransactions.id, id)))
        .limit(1);
      if (!current) return res.status(404).json({ error: 'Lançamento não encontrado.' });

      const nextAmount =
        body.amountCents !== undefined
          ? Math.max(0, Math.round(Number(body.amountCents)))
          : current.amountCents;

      const [updated] = await db
        .update(financialTransactions)
        .set({
          description:
            typeof body.description === 'string' && body.description.trim()
              ? body.description.trim()
              : current.description,
          categoryId:
            body.categoryId !== undefined
              ? body.categoryId
                ? Number(body.categoryId)
                : null
              : current.categoryId,
          propertyId:
            body.propertyId !== undefined
              ? body.propertyId
                ? Number(body.propertyId)
                : null
              : current.propertyId,
          personId:
            body.personId !== undefined
              ? body.personId
                ? Number(body.personId)
                : null
              : current.personId,
          dueDate:
            typeof body.dueDate === 'string' && body.dueDate.trim()
              ? body.dueDate.trim()
              : current.dueDate,
          paymentMethod:
            body.paymentMethod !== undefined
              ? body.paymentMethod
                ? String(body.paymentMethod).trim()
                : null
              : current.paymentMethod,
          amountCents: nextAmount,
          receivingAccountInfo:
            body.receivingAccountInfo !== undefined
              ? typeof body.receivingAccountInfo === 'string' && body.receivingAccountInfo.trim()
                ? body.receivingAccountInfo.trim().slice(0, 400)
                : null
              : current.receivingAccountInfo,
          notes:
            body.notes !== undefined
              ? body.notes
                ? String(body.notes).trim()
                : null
              : current.notes,
          updatedAt: new Date(),
        })
        .where(and(eq(financialTransactions.agencyId, agencyId), eq(financialTransactions.id, id)))
        .returning();

      res.json({ transaction: updated });
    } catch (error) {
      console.error('Erro ao editar lançamento:', error);
      res.status(500).json({ error: 'Falha ao atualizar lançamento.' });
    }
  },
);

router.post(
  '/financial/transactions/:id/settle',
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
      const [current] = await db
        .select()
        .from(financialTransactions)
        .where(and(eq(financialTransactions.agencyId, agencyId), eq(financialTransactions.id, id)))
        .limit(1);
      if (!current) return res.status(404).json({ error: 'Lançamento não encontrado.' });

      const paidAmountCents = Math.max(
        0,
        Math.round(Number(body.paidAmountCents || current.amountCents)),
      );
      const paidAt = body.paidAt ? new Date(`${body.paidAt}T12:00:00Z`) : new Date();
      const validPaidAt = Number.isNaN(paidAt.getTime()) ? new Date() : paidAt;

      if (current.type === 'receivable' && current.chargeId) {
        await settleChargeAndDistribute({
          agencyId,
          chargeId: current.chargeId,
          paidAmountCents,
          paidAt: validPaidAt,
          sourceLabel: 'Baixa manual no financeiro',
          actorUserId: req.dbUser!.id,
        });
        let receiptDispatch = { whatsappSent: false };
        try {
          receiptDispatch = await dispatchChargeReceiptNotifications(agencyId, current.chargeId);
        } catch (err) {
          console.warn('[ReceiptDispatch] Erro ao enviar comprovante WhatsApp na baixa financeira:', err);
        }
        return res.json({ settled: true, receiptDispatch });
      }

      const [updated] = await db
        .update(financialTransactions)
        .set({
          status: 'paid',
          paidAt: validPaidAt,
          paidAmountCents,
          paymentMethod: body.paymentMethod ? String(body.paymentMethod) : current.paymentMethod,
          notes: body.notes ? String(body.notes).trim() : current.notes,
          updatedAt: new Date(),
        })
        .where(and(eq(financialTransactions.agencyId, agencyId), eq(financialTransactions.id, id)))
        .returning();

      await db.insert(auditLogs).values({
        agencyId,
        actorUserId: req.dbUser!.id,
        action: 'settle',
        entityType: 'financial_transaction',
        entityId: String(id),
        summary: `Baixa registrada em "${current.description}" (R$ ${(paidAmountCents / 100).toFixed(2)}).`,
      });

      res.json({ transaction: updated });
    } catch (error) {
      console.error('Erro ao dar baixa no lançamento:', error);
      res.status(500).json({ error: 'Falha ao confirmar pagamento.' });
    }
  },
);

router.delete(
  '/financial/transactions/:id',
  requireAuth,
  requireAgency,
  requirePermission('financial_settle'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }
    try {
      const [deleted] = await db
        .delete(financialTransactions)
        .where(and(eq(financialTransactions.agencyId, agencyId), eq(financialTransactions.id, id)))
        .returning();
      if (!deleted) return res.status(404).json({ error: 'Lançamento não encontrado.' });

      await db.insert(auditLogs).values({
        agencyId,
        actorUserId: req.dbUser!.id,
        action: 'delete',
        entityType: 'financial_transaction',
        entityId: String(id),
        summary: `Lançamento "${deleted.description}" removido.`,
      });

      res.json({ deletedId: id });
    } catch (error) {
      console.error('Erro ao excluir lançamento:', error);
      res.status(500).json({ error: 'Falha ao excluir lançamento.' });
    }
  },
);

// Comissões e Repasses a Proprietários / Corretores / Imobiliária
router.get('/financial/commissions', requireAuth, requireAgency, requirePermission('commissions'), async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  const recipientType =
    typeof req.query.recipientType === 'string' ? req.query.recipientType.trim() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const referenceMonth =
    typeof req.query.referenceMonth === 'string' ? req.query.referenceMonth.trim() : '';

  try {
    const conditions = [eq(commissions.agencyId, agencyId)];
    if (recipientType) conditions.push(eq(commissions.recipientType, recipientType));
    if (status) conditions.push(eq(commissions.status, status));
    if (referenceMonth) conditions.push(eq(commissions.referenceMonth, referenceMonth));

    const rows = await db
      .select()
      .from(commissions)
      .where(and(...conditions))
      .orderBy(desc(commissions.createdAt));

    const personIds = Array.from(
      new Set(rows.map((r) => r.personId).filter((id): id is number => id !== null)),
    );
    const contractIds = Array.from(
      new Set(rows.map((r) => r.contractId).filter((id): id is number => id !== null)),
    );

    const [ppl, ctrs] = await Promise.all([
      personIds.length > 0
        ? db
            .select({ id: people.id, fullName: people.fullName })
            .from(people)
            .where(and(eq(people.agencyId, agencyId), inArray(people.id, personIds)))
        : Promise.resolve([]),
      contractIds.length > 0
        ? db
            .select({ id: contracts.id, code: contracts.code })
            .from(contracts)
            .where(and(eq(contracts.agencyId, agencyId), inArray(contracts.id, contractIds)))
        : Promise.resolve([]),
    ]);

    const personMap = new Map(ppl.map((p) => [p.id, p.fullName]));
    const ctrMap = new Map(ctrs.map((c) => [c.id, c.code]));

    const summary = {
      agencyFeeCents: rows
        .filter((r) => r.recipientType === 'agency' && r.status !== 'cancelled')
        .reduce((s, r) => s + Number(r.netAmountCents || 0), 0),
      brokerPendingCents: rows
        .filter((r) => r.recipientType === 'broker' && r.status === 'pending')
        .reduce((s, r) => s + Number(r.netAmountCents || 0), 0),
      brokerPaidCents: rows
        .filter((r) => r.recipientType === 'broker' && r.status === 'paid')
        .reduce((s, r) => s + Number(r.netAmountCents || 0), 0),
      ownerPendingCents: rows
        .filter((r) => r.recipientType === 'owner_payout' && r.status === 'pending')
        .reduce((s, r) => s + Number(r.netAmountCents || 0), 0),
      ownerPaidCents: rows
        .filter((r) => r.recipientType === 'owner_payout' && r.status === 'paid')
        .reduce((s, r) => s + Number(r.netAmountCents || 0), 0),
    };

    res.json({
      summary,
      items: rows.map((r) => ({
        ...r,
        personName: r.personId ? personMap.get(r.personId) ?? null : null,
        contractCode: r.contractId ? ctrMap.get(r.contractId) ?? null : null,
      })),
    });
  } catch (error) {
    console.error('Erro ao listar comissões e repasses:', error);
    res.status(500).json({ error: 'Falha ao carregar comissões e repasses.' });
  }
});

router.post(
  '/financial/commissions/:id/pay',
  requireAuth,
  requireAgency,
  requirePermission('financial_settle'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }

    try {
      const updated = await db.transaction(async (tx) => {
        const [comm] = await tx
          .select()
          .from(commissions)
          .where(and(eq(commissions.agencyId, agencyId), eq(commissions.id, id)))
          .limit(1);
        if (!comm) return null;

        const now = new Date();
        const [saved] = await tx
          .update(commissions)
          .set({ status: 'paid', paidAt: now, updatedAt: now })
          .where(and(eq(commissions.agencyId, agencyId), eq(commissions.id, id)))
          .returning();

        // Se for repasse ao proprietário vinculado a uma cobrança, quita a conta a pagar correspondente
        if (comm.recipientType === 'owner_payout' && comm.chargeId) {
          await tx
            .update(financialTransactions)
            .set({
              status: 'paid',
              paidAt: now,
              paidAmountCents: comm.netAmountCents,
              updatedAt: now,
            })
            .where(
              and(
                eq(financialTransactions.agencyId, agencyId),
                eq(financialTransactions.chargeId, comm.chargeId),
                eq(financialTransactions.type, 'payable'),
                eq(financialTransactions.status, 'pending'),
              ),
            );
        }

        await tx.insert(auditLogs).values({
          agencyId,
          actorUserId: req.dbUser!.id,
          action: 'pay_commission',
          entityType: 'commission',
          entityId: String(id),
          summary: `Repasse/Comissão quitado: "${comm.description}" (R$ ${(Number(comm.netAmountCents) / 100).toFixed(2)}).`,
        });

        return saved;
      });

      if (!updated) return res.status(404).json({ error: 'Registro não encontrado.' });
      res.json({ commission: updated });
    } catch (error) {
      console.error('Erro ao pagar comissão/repasse:', error);
      res.status(500).json({ error: 'Falha ao registrar pagamento da comissão.' });
    }
  },
);

export default router;
