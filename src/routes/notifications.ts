import { Router } from 'express';
import { and, desc, eq, gte, isNull, lte, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  charges,
  contracts,
  financialTransactions,
  notifications,
} from '../db/schema.ts';
import { AuthRequest, requireAgency, requireAuth } from '../middleware/auth.ts';

const router = Router();
const lastSyncByAgency = new Map<number, number>();

export async function syncSmartNotifications(agencyId: number) {
  const nowMs = Date.now();
  const lastRun = lastSyncByAgency.get(agencyId) ?? 0;
  if (nowMs - lastRun < 120_000) return;
  lastSyncByAgency.set(agencyId, nowMs);

  const today = new Date();
  const todayIso = today.toISOString().slice(0, 10);
  const in30DaysIso = new Date(today.getTime() + 30 * 86_400_000).toISOString().slice(0, 10);
  const currentMonthNum = String(today.getMonth() + 1).padStart(2, '0');
  const currentMonthKey = today.toISOString().slice(0, 7);

  try {
    const [expiringContracts, activeRentContracts, overdueCharges, overdueTxs] = await Promise.all([
      db
        .select()
        .from(contracts)
        .where(
          and(
            eq(contracts.agencyId, agencyId),
            eq(contracts.status, 'active'),
            gte(contracts.endDate, todayIso),
            lte(contracts.endDate, in30DaysIso),
          ),
        )
        .limit(20),
      db
        .select()
        .from(contracts)
        .where(
          and(
            eq(contracts.agencyId, agencyId),
            eq(contracts.status, 'active'),
            eq(contracts.type, 'rent'),
          ),
        )
        .limit(100),
      db
        .select()
        .from(charges)
        .where(
          and(
            eq(charges.agencyId, agencyId),
            eq(charges.status, 'pending'),
            sql`${charges.dueDate} < ${todayIso}`,
          ),
        )
        .limit(25),
      db
        .select()
        .from(financialTransactions)
        .where(
          and(
            eq(financialTransactions.agencyId, agencyId),
            eq(financialTransactions.type, 'receivable'),
            eq(financialTransactions.status, 'pending'),
            isNull(financialTransactions.chargeId),
            sql`${financialTransactions.dueDate} < ${todayIso}`,
          ),
        )
        .limit(25),
    ]);

    const toInsert: (typeof notifications.$inferInsert)[] = [];

    for (const c of expiringContracts) {
      toInsert.push({
        agencyId,
        type: 'contract_expiring',
        level: 'warning',
        title: `Contrato ${c.code} próximo do vencimento`,
        message: `Vigência prevista para encerrar em ${c.endDate?.split('-').reverse().join('/')}.`,
        entityType: 'contract',
        entityId: String(c.id),
        dedupKey: `contract_expiring:${agencyId}:${c.id}:${c.endDate}`,
      });
    }

    for (const c of activeRentContracts) {
      if (c.readjustmentBaseMonth && c.readjustmentBaseMonth.startsWith(currentMonthNum)) {
        toInsert.push({
          agencyId,
          type: 'readjustment',
          level: 'info',
          title: `Mês-base de reajuste (${c.readjustmentIndex})`,
          message: `Contrato ${c.code} atingiu o mês-base para aplicação do reajuste anual.`,
          entityType: 'contract',
          entityId: String(c.id),
          dedupKey: `readjustment_due:${agencyId}:${c.id}:${currentMonthKey}`,
        });
      }
    }

    for (const chg of overdueCharges) {
      toInsert.push({
        agencyId,
        type: 'charge_overdue',
        level: 'danger',
        title: 'Cobrança vencida em aberto',
        message: `${chg.description} · Venceu em ${chg.dueDate.split('-').reverse().join('/')} (R$ ${(chg.amountCents / 100).toFixed(2).replace('.', ',')}).`,
        entityType: 'charge',
        entityId: String(chg.id),
        dedupKey: `charge_overdue:${agencyId}:${chg.id}:${chg.dueDate}`,
      });
    }

    for (const tx of overdueTxs) {
      toInsert.push({
        agencyId,
        type: 'charge_overdue',
        level: 'danger',
        title: 'Recebível vencido no financeiro',
        message: `${tx.description} · Venceu em ${tx.dueDate.split('-').reverse().join('/')} (R$ ${(tx.amountCents / 100).toFixed(2).replace('.', ',')}).`,
        entityType: 'financial',
        entityId: String(tx.id),
        dedupKey: `tx_overdue:${agencyId}:${tx.id}:${tx.dueDate}`,
      });
    }

    if (toInsert.length > 0) {
      await db.insert(notifications).values(toInsert).onConflictDoNothing();
    }
  } catch (err) {
    console.warn('Aviso ao sincronizar notificações inteligentes:', err);
  }
}

router.get('/notifications', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  try {
    await syncSmartNotifications(agencyId);

    const [items, unreadRes] = await Promise.all([
      db
        .select()
        .from(notifications)
        .where(eq(notifications.agencyId, agencyId))
        .orderBy(desc(notifications.createdAt), desc(notifications.id))
        .limit(30),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(notifications)
        .where(and(eq(notifications.agencyId, agencyId), isNull(notifications.readAt))),
    ]);

    res.json({
      items,
      unreadCount: unreadRes[0]?.count ?? 0,
    });
  } catch (error) {
    console.error('Erro ao listar notificações:', error);
    res.status(500).json({ error: 'Falha ao carregar central de notificações.' });
  }
});

router.post('/notifications/:id/read', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Notificação inválida.' });
  }

  try {
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.agencyId, agencyId), eq(notifications.id, id)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Erro ao marcar notificação como lida:', error);
    res.status(500).json({ error: 'Falha ao atualizar notificação.' });
  }
});

router.post('/notifications/read-all', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  try {
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.agencyId, agencyId), isNull(notifications.readAt)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Erro ao limpar notificações:', error);
    res.status(500).json({ error: 'Falha ao marcar notificações como lidas.' });
  }
});

export default router;
