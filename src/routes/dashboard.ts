import { Router } from 'express';
import { and, desc, eq, gte, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  contracts,
  financialTransactions,
  negotiations,
  people,
  personRoles,
  properties,
  users,
} from '../db/schema.ts';
import { AuthRequest, requireAgency, requireAuth } from '../middleware/auth.ts';

const router = Router();

function getPeriodMonths(period: string): number {
  switch (period) {
    case '3m':
      return 3;
    case '6m':
      return 6;
    case '12m':
      return 12;
    default:
      return 6;
  }
}

router.get('/dashboard', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  const period = typeof req.query.period === 'string' ? req.query.period : '6m';
  const monthsCount = getPeriodMonths(period);
  const agencyId = req.agencyId!;

  try {
    const [
      allProperties,
      allPeople,
      allRoles,
      allContracts,
      allNegotiations,
      allTransactions,
      recentLogs,
    ] = await Promise.all([
      db
        .select()
        .from(properties)
        .where(and(eq(properties.agencyId, agencyId), isNull(properties.archivedAt))),
      db.select().from(people).where(eq(people.agencyId, agencyId)),
      db.select().from(personRoles).where(eq(personRoles.agencyId, agencyId)),
      db.select().from(contracts).where(eq(contracts.agencyId, agencyId)),
      db.select().from(negotiations).where(eq(negotiations.agencyId, agencyId)),
      db
        .select()
        .from(financialTransactions)
        .where(eq(financialTransactions.agencyId, agencyId)),
      db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          entityType: auditLogs.entityType,
          summary: auditLogs.summary,
          createdAt: auditLogs.createdAt,
          actorName: users.fullName,
        })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.actorUserId, users.id))
        .where(eq(auditLogs.agencyId, agencyId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(12),
    ]);

    const now = new Date();
    const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const in60Days = new Date(now.getTime() + 60 * 86400000).toISOString().slice(0, 10);
    const todayIso = now.toISOString().slice(0, 10);

    const totalProperties = allProperties.length;
    const availableProperties = allProperties.filter((p) => p.status === 'available').length;
    const rentedProperties = allProperties.filter((p) => p.status === 'rented').length;
    const soldProperties = allProperties.filter((p) => p.status === 'sold').length;
    const negotiatingProperties = allProperties.filter((p) =>
      ['negotiating', 'reserved'].includes(p.status),
    ).length;

    const activeContracts = allContracts.filter((c) => c.status === 'active').length;
    const expiringContracts = allContracts.filter(
      (c) =>
        c.status === 'active' &&
        c.endDate &&
        c.endDate >= todayIso &&
        c.endDate <= in60Days,
    ).length;

    const ongoingNegotiations = allNegotiations.filter(
      (n) => !['closed', 'lost'].includes(n.stage),
    ).length;

    const expectedRentThisMonthCents = allContracts
      .filter((c) => c.status === 'active' && c.type === 'rent')
      .reduce((acc, c) => acc + Number(c.monthlyRentCents || 0), 0);

    const receivedCents = allTransactions
      .filter((t) => t.type === 'receivable' && t.status === 'paid')
      .reduce((acc, t) => acc + Number(t.paidAmountCents || t.amountCents || 0), 0);

    const pendingCents = allTransactions
      .filter((t) => t.type === 'receivable' && t.status === 'pending')
      .reduce((acc, t) => acc + Number(t.amountCents || 0), 0);

    const overdueCents = allTransactions
      .filter((t) => t.type === 'receivable' && t.status === 'overdue')
      .reduce((acc, t) => acc + Number(t.amountCents || 0), 0);

    const expensesCents = allTransactions
      .filter((t) => t.type === 'payable' && t.status !== 'cancelled')
      .reduce((acc, t) => acc + Number(t.amountCents || 0), 0);

    const financialResultCents = receivedCents - expensesCents;

    // Construção das séries mensais reais com base nos registros do banco
    const monthLabels: { key: string; label: string }[] = [];
    for (let i = monthsCount - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' });
      monthLabels.push({ key, label: label.replace('.', '') });
    }

    const monthlySeries = monthLabels.map(({ key, label }) => {
      const monthTx = allTransactions.filter((t) => t.dueDate.startsWith(key));
      const revenueCents = monthTx
        .filter((t) => t.type === 'receivable' && t.status === 'paid')
        .reduce((sum, t) => sum + Number(t.paidAmountCents || t.amountCents || 0), 0);
      const expenseCents = monthTx
        .filter((t) => t.type === 'payable' && t.status !== 'cancelled')
        .reduce((sum, t) => sum + Number(t.amountCents || 0), 0);
      const overdueMonthCents = monthTx
        .filter((t) => t.type === 'receivable' && t.status === 'overdue')
        .reduce((sum, t) => sum + Number(t.amountCents || 0), 0);
      const totalReceivableMonthCents = monthTx
        .filter((t) => t.type === 'receivable' && t.status !== 'cancelled')
        .reduce((sum, t) => sum + Number(t.amountCents || 0), 0);

      const rentalsCount = allContracts.filter(
        (c) => c.type === 'rent' && c.startDate.startsWith(key),
      ).length;
      const salesCount = allContracts.filter(
        (c) => c.type === 'sale' && c.startDate.startsWith(key),
      ).length;

      const delinquencyRate =
        totalReceivableMonthCents > 0
          ? Number(((overdueMonthCents / totalReceivableMonthCents) * 100).toFixed(1))
          : 0;

      return {
        month: key,
        label,
        revenueCents,
        expenseCents,
        rentalsCount,
        salesCount,
        delinquencyRate,
      };
    });

    // Desempenho dos corretores a partir de imóveis vinculados, negociações e contratos
    const brokerIds = new Set(
      allRoles.filter((r) => r.roleType === 'broker').map((r) => r.personId),
    );
    const brokerPerformance = allPeople
      .filter((p) => brokerIds.has(p.id))
      .map((broker) => {
        const assignedProperties = allProperties.filter((pr) => pr.brokerPersonId === broker.id).length;
        const activeNegs = allNegotiations.filter(
          (n) => n.brokerPersonId === broker.id && !['lost'].includes(n.stage),
        ).length;
        const closedContracts = allContracts.filter(
          (c) => c.brokerPersonId === broker.id && c.status === 'active',
        ).length;
        return {
          id: broker.id,
          name: broker.fullName,
          assignedProperties,
          activeNegotiations: activeNegs,
          closedContracts,
        };
      })
      .sort((a, b) => b.closedContracts + b.assignedProperties - (a.closedContracts + a.assignedProperties))
      .slice(0, 6);

    // Alertas reais baseados nos dados do banco
    const alerts: { id: string; level: 'warning' | 'danger' | 'info'; title: string; detail: string }[] = [];
    if (expiringContracts > 0) {
      alerts.push({
        id: 'expiring-contracts',
        level: 'warning',
        title: `${expiringContracts} contrato(s) próximo(s) do vencimento`,
        detail: 'Vencimento previsto nos próximos 60 dias.',
      });
    }
    if (overdueCents > 0) {
      alerts.push({
        id: 'overdue-receivables',
        level: 'danger',
        title: 'Cobranças em atraso identificadas',
        detail: 'Verifique os recebíveis vencidos no módulo financeiro.',
      });
    }
    const propertiesWithoutOwner = allProperties.filter((p) => !p.ownerPersonId).length;
    if (propertiesWithoutOwner > 0) {
      alerts.push({
        id: 'missing-owners',
        level: 'info',
        title: `${propertiesWithoutOwner} imóvel(is) sem proprietário vinculado`,
        detail: 'Vincule um proprietário na ficha do imóvel para habilitar contratos.',
      });
    }

    const roleBreakdown = {
      owners: allRoles.filter((r) => r.roleType === 'owner').length,
      tenants: allRoles.filter((r) => r.roleType === 'tenant').length,
      buyers: allRoles.filter((r) => r.roleType === 'buyer').length,
      brokers: brokerIds.size,
      employees: allRoles.filter((r) => r.roleType === 'employee').length,
    };

    res.json({
      period,
      currentMonth: currentMonthKey,
      kpis: {
        totalProperties,
        availableProperties,
        rentedProperties,
        soldProperties,
        negotiatingProperties,
        activeContracts,
        expiringContracts,
        totalPeople: allPeople.length,
        ongoingNegotiations,
        expectedRentThisMonthCents,
        receivedCents,
        pendingCents,
        overdueCents,
        expensesCents,
        financialResultCents,
      },
      roleBreakdown,
      monthlySeries,
      brokerPerformance,
      alerts,
      recentActivity: recentLogs,
    });
  } catch (error) {
    console.error('Erro ao computar indicadores do Dashboard:', error);
    res.status(500).json({ error: 'Falha ao carregar indicadores do painel.' });
  }
});

export default router;
