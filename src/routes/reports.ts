import { Router } from 'express';
import { and, eq, gte, inArray, lte, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  commissions,
  contracts,
  financialTransactions,
  negotiations,
  people,
  personRoles,
  properties,
} from '../db/schema.ts';
import { AuthRequest, requireAgency, requireAuth, requirePermission } from '../middleware/auth.ts';

const router = Router();

router.get(
  '/reports/overview',
  requireAuth,
  requireAgency,
  requirePermission('dashboard'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const now = new Date();
    const year = now.getUTCFullYear();
    const defaultFrom = `${year}-01-01`;
    const defaultTo = `${year}-12-31`;

    const fromDate =
      typeof req.query.fromDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.fromDate)
        ? req.query.fromDate
        : defaultFrom;
    const toDate =
      typeof req.query.toDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.toDate)
        ? req.query.toDate
        : defaultTo;

    const todayIso = now.toISOString().slice(0, 10);

    try {
      const [txRows, allTxsReceivable, propsRows, ctrsRows, commsRows, negsRows, brokerRoles] =
        await Promise.all([
          db
            .select()
            .from(financialTransactions)
            .where(
              and(
                eq(financialTransactions.agencyId, agencyId),
                gte(financialTransactions.dueDate, fromDate),
                lte(financialTransactions.dueDate, toDate),
                ne(financialTransactions.status, 'cancelled'),
              ),
            ),
          db
            .select()
            .from(financialTransactions)
            .where(
              and(
                eq(financialTransactions.agencyId, agencyId),
                eq(financialTransactions.type, 'receivable'),
                ne(financialTransactions.status, 'cancelled'),
              ),
            ),
          db.select().from(properties).where(eq(properties.agencyId, agencyId)),
          db.select().from(contracts).where(eq(contracts.agencyId, agencyId)),
          db
            .select()
            .from(commissions)
            .where(
              and(
                eq(commissions.agencyId, agencyId),
                ne(commissions.status, 'cancelled'),
              ),
            ),
          db.select().from(negotiations).where(eq(negotiations.agencyId, agencyId)),
          db
            .select({ personId: personRoles.personId })
            .from(personRoles)
            .innerJoin(people, eq(personRoles.personId, people.id))
            .where(and(eq(personRoles.agencyId, agencyId), eq(personRoles.roleType, 'broker'))),
        ]);

      // 1. DRE Executivo do período
      let receivedCents = 0;
      let pendingReceivableCents = 0;
      let overdueReceivableCents = 0;
      let paidExpensesCents = 0;
      let pendingPayableCents = 0;
      let overduePayableCents = 0;

      for (const tx of txRows) {
        const isOverdue = tx.status === 'overdue' || (tx.status === 'pending' && tx.dueDate < todayIso);
        if (tx.type === 'receivable') {
          if (tx.status === 'paid') {
            receivedCents += Number(tx.paidAmountCents || tx.amountCents || 0);
          } else if (isOverdue) {
            overdueReceivableCents += Number(tx.amountCents || 0);
          } else {
            pendingReceivableCents += Number(tx.amountCents || 0);
          }
        } else {
          if (tx.status === 'paid') {
            paidExpensesCents += Number(tx.paidAmountCents || tx.amountCents || 0);
          } else if (isOverdue) {
            overduePayableCents += Number(tx.amountCents || 0);
          } else {
            pendingPayableCents += Number(tx.amountCents || 0);
          }
        }
      }

      const expectedTotal = receivedCents + pendingReceivableCents + overdueReceivableCents;
      const delinquencyRate =
        expectedTotal > 0 ? Number(((overdueReceivableCents / expectedTotal) * 100).toFixed(1)) : 0;

      // Hidratação de pessoas, imóveis e contratos
      const allPersonIds = Array.from(
        new Set([
          ...propsRows.map((p) => p.ownerPersonId),
          ...propsRows.map((p) => p.brokerPersonId),
          ...ctrsRows.map((c) => c.ownerPersonId),
          ...ctrsRows.map((c) => c.clientPersonId),
          ...ctrsRows.map((c) => c.brokerPersonId),
          ...allTxsReceivable.map((t) => t.personId),
          ...commsRows.map((c) => c.personId),
          ...brokerRoles.map((b) => b.personId),
        ].filter((id): id is number => typeof id === 'number' && id > 0)),
      );

      const pplRows =
        allPersonIds.length > 0
          ? await db
              .select({ id: people.id, fullName: people.fullName })
              .from(people)
              .where(and(eq(people.agencyId, agencyId), inArray(people.id, allPersonIds)))
          : [];

      const personNameMap = new Map(pplRows.map((p) => [p.id, p.fullName]));
      const propMap = new Map(propsRows.map((p) => [p.id, p]));
      const ctrMap = new Map(ctrsRows.map((c) => [c.id, c]));

      // 2. Repasse e receita por Proprietário
      const ownerStatsMap = new Map<
        string,
        {
          ownerId: number | null;
          ownerName: string;
          propertiesCount: number;
          grossReceivedCents: number;
          adminFeeCents: number;
          payoutPaidCents: number;
          payoutPendingCents: number;
        }
      >();

      const getOwnerBucket = (ownerId: number | null) => {
        const key = ownerId ? String(ownerId) : 'none';
        if (!ownerStatsMap.has(key)) {
          ownerStatsMap.set(key, {
            ownerId,
            ownerName: ownerId ? personNameMap.get(ownerId) || 'Proprietário' : 'Sem proprietário definido',
            propertiesCount: 0,
            grossReceivedCents: 0,
            adminFeeCents: 0,
            payoutPaidCents: 0,
            payoutPendingCents: 0,
          });
        }
        return ownerStatsMap.get(key)!;
      };

      for (const prop of propsRows) {
        if (prop.ownerPersonId) {
          getOwnerBucket(prop.ownerPersonId).propertiesCount += 1;
        }
      }

      for (const tx of txRows) {
        if (tx.type === 'receivable' && tx.status === 'paid') {
          const prop = tx.propertyId ? propMap.get(tx.propertyId) : null;
          const ctr = tx.contractId ? ctrMap.get(tx.contractId) : null;
          const ownerId = ctr?.ownerPersonId ?? prop?.ownerPersonId ?? null;
          if (ownerId) {
            getOwnerBucket(ownerId).grossReceivedCents += Number(
              tx.paidAmountCents || tx.amountCents || 0,
            );
          }
        }
      }

      for (const comm of commsRows) {
        const commMonth = comm.referenceMonth || '';
        const fromMonth = fromDate.slice(0, 7);
        const toMonth = toDate.slice(0, 7);
        if (commMonth && (commMonth < fromMonth || commMonth > toMonth)) continue;

        const ctr = comm.contractId ? ctrMap.get(comm.contractId) : null;
        const ownerId =
          comm.recipientType === 'owner_payout'
            ? comm.personId ?? ctr?.ownerPersonId ?? null
            : ctr?.ownerPersonId ?? null;

        if (!ownerId) continue;
        const bucket = getOwnerBucket(ownerId);
        if (comm.recipientType === 'agency') {
          bucket.adminFeeCents += Number(comm.netAmountCents || 0);
        } else if (comm.recipientType === 'owner_payout') {
          if (comm.status === 'paid') {
            bucket.payoutPaidCents += Number(comm.netAmountCents || 0);
          } else {
            bucket.payoutPendingCents += Number(comm.netAmountCents || 0);
          }
        }
      }

      const byOwner = Array.from(ownerStatsMap.values()).sort(
        (a, b) => b.grossReceivedCents - a.grossReceivedCents,
      );

      // 3. Relatório de Inadimplência
      const todayMidnight = new Date(`${todayIso}T00:00:00Z`).getTime();
      const delinquency = allTxsReceivable
        .filter((tx) => tx.status === 'overdue' || (tx.status === 'pending' && tx.dueDate < todayIso))
        .map((tx) => {
          const dueMs = new Date(`${tx.dueDate}T00:00:00Z`).getTime();
          const daysOverdue = Math.max(1, Math.round((todayMidnight - dueMs) / 86_400_000));
          const prop = tx.propertyId ? propMap.get(tx.propertyId) : null;
          const ctr = tx.contractId ? ctrMap.get(tx.contractId) : null;
          return {
            id: tx.id,
            source: (tx.chargeId ? 'charge' : 'transaction') as 'charge' | 'transaction',
            description: tx.description,
            clientName: tx.personId ? personNameMap.get(tx.personId) || '—' : '—',
            propertyCode: prop?.internalCode ?? null,
            contractCode: ctr?.code ?? null,
            dueDate: tx.dueDate,
            daysOverdue,
            amountCents: Number(tx.amountCents || 0),
          };
        })
        .sort((a, b) => b.daysOverdue - a.daysOverdue);

      // 4. Desempenho de Corretores
      const brokerIds = Array.from(
        new Set([
          ...brokerRoles.map((b) => b.personId),
          ...propsRows.map((p) => p.brokerPersonId).filter((v): v is number => v !== null),
          ...ctrsRows.map((c) => c.brokerPersonId).filter((v): v is number => v !== null),
          ...negsRows.map((n) => n.brokerPersonId).filter((v): v is number => v !== null),
        ]),
      );

      const brokerPerformance = brokerIds
        .map((brokerId) => {
          const propertiesCount = propsRows.filter((p) => p.brokerPersonId === brokerId).length;
          const negotiationsCount = negsRows.filter((n) => n.brokerPersonId === brokerId).length;
          const contractsCount = ctrsRows.filter(
            (c) => c.brokerPersonId === brokerId && c.status !== 'cancelled',
          ).length;
          const commissionTotalCents = commsRows
            .filter((cm) => cm.recipientType === 'broker' && cm.personId === brokerId)
            .reduce((acc, cm) => acc + Number(cm.netAmountCents || 0), 0);

          return {
            brokerId,
            brokerName: personNameMap.get(brokerId) || 'Corretor',
            propertiesCount,
            negotiationsCount,
            contractsCount,
            commissionTotalCents,
          };
        })
        .sort((a, b) => b.contractsCount - a.contractsCount || b.commissionTotalCents - a.commissionTotalCents);

      res.json({
        fromDate,
        toDate,
        dre: {
          receivedCents,
          pendingReceivableCents,
          overdueReceivableCents,
          paidExpensesCents,
          pendingPayableCents,
          overduePayableCents,
          netResultCents: receivedCents - paidExpensesCents,
          delinquencyRate,
        },
        byOwner,
        delinquency,
        brokerPerformance,
      });
    } catch (error) {
      console.error('Erro ao gerar relatórios gerenciais:', error);
      res.status(500).json({ error: 'Falha ao consolidar relatórios gerenciais.' });
    }
  },
);

export default router;
