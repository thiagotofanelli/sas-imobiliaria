import { and, eq, lt, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { agencyNotificationSettings, charges, contracts } from '../db/schema.ts';
import { issueAgencyCharge } from './billingEngine.ts';
import { dispatchChargeNotifications } from './chargeDispatcher.ts';

let sweepRunning = false;
let schedulerStarted = false;

function formatMonth(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function addMonths(base: Date, deltaMonths: number): Date {
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + deltaMonths, 1));
}

function shiftDaysIso(isoDate: string, deltaDays: number): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export async function runDailyBillingSweep(targetAgencyId?: number): Promise<{
  checked: number;
  generated: number;
  dispatchedWhatsapps: number;
  errors: number;
}> {
  if (sweepRunning) {
    return { checked: 0, generated: 0, dispatchedWhatsapps: 0, errors: 0 };
  }
  sweepRunning = true;

  let checked = 0;
  let generated = 0;
  let dispatchedWhatsapps = 0;
  let errors = 0;

  try {
    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);
    const monthsToEvaluate = [formatMonth(now), formatMonth(addMonths(now, 1))];

    const activeContracts = await db
      .select()
      .from(contracts)
      .where(
        targetAgencyId
          ? and(
              eq(contracts.agencyId, targetAgencyId),
              eq(contracts.status, 'active'),
              eq(contracts.type, 'rent'),
              eq(contracts.autoGenerateBilling, true),
            )
          : and(
              eq(contracts.status, 'active'),
              eq(contracts.type, 'rent'),
              eq(contracts.autoGenerateBilling, true),
            ),
      );

    for (const ctr of activeContracts) {
      const totalCents =
        Number(ctr.monthlyRentCents || 0) +
        Number(ctr.condoFeeCents || 0) +
        Number(ctr.iptuCents || 0);

      if (totalCents <= 0) continue;

      const startMonth = ctr.startDate.slice(0, 7);
      const safeDay = String(Math.min(28, Math.max(1, ctr.dueDay || 10))).padStart(2, '0');
      const daysBefore = Math.min(25, Math.max(1, ctr.billingDaysBeforeDue || 10));

      for (const targetMonth of monthsToEvaluate) {
        if (targetMonth < startMonth) continue;

        const dueDate = `${targetMonth}-${safeDay}`;
        if (ctr.endDate && dueDate > ctr.endDate) continue;

        const triggerDate = shiftDaysIso(dueDate, -daysBefore);
        if (todayIso < triggerDate) continue;

        checked++;

        const [existing] = await db
          .select({ id: charges.id })
          .from(charges)
          .where(
            and(
              eq(charges.agencyId, ctr.agencyId),
              eq(charges.contractId, ctr.id),
              eq(charges.referenceMonth, targetMonth),
              ne(charges.status, 'cancelled'),
            ),
          )
          .limit(1);

        if (existing) continue;

        try {
          const created = await issueAgencyCharge({
            agencyId: ctr.agencyId,
            contractId: ctr.id,
            referenceMonth: targetMonth,
            dueDate,
            amountCents: totalCents,
            isAutoScheduled: true,
          });
          generated++;

          const sent = await dispatchChargeNotifications(ctr.agencyId, created.id, 'auto_monthly');
          if (sent.whatsappSent) dispatchedWhatsapps++;
        } catch (err) {
          errors++;
          console.warn(
            `[BillingScheduler] Falha ao gerar cobrança automática contrato ${ctr.code} (${targetMonth}):`,
            err instanceof Error ? err.message : err,
          );
        }
      }
    }

    // Lembretes automáticos antes do vencimento e avisos de atraso
    const allNotifSettings = await db
      .select()
      .from(agencyNotificationSettings)
      .where(targetAgencyId ? eq(agencyNotificationSettings.agencyId, targetAgencyId) : undefined);

    for (const cfg of allNotifSettings) {
      if (!cfg.autoSendWhatsapp) continue;

      // 1) Lembrete X dias antes do vencimento
      const reminderDays = Number(cfg.sendReminderDaysBefore || 0);
      if (reminderDays > 0) {
        const targetDueDate = shiftDaysIso(todayIso, reminderDays);
        const dueSoon = await db
          .select({ id: charges.id })
          .from(charges)
          .where(
            and(
              eq(charges.agencyId, cfg.agencyId),
              eq(charges.status, 'pending'),
              eq(charges.dueDate, targetDueDate),
            ),
          );

        for (const chg of dueSoon) {
          try {
            const sent = await dispatchChargeNotifications(cfg.agencyId, chg.id, 'reminder');
            if (sent.whatsappSent) dispatchedWhatsapps++;
          } catch {
            errors++;
          }
        }
      }

      // 2) Aviso de cobrança vencida (1 vez por cobrança graças à deduplicação)
      if (cfg.sendOverdueReminder) {
        const overdueRows = await db
          .select({ id: charges.id })
          .from(charges)
          .where(
            and(
              eq(charges.agencyId, cfg.agencyId),
              eq(charges.status, 'pending'),
              lt(charges.dueDate, todayIso),
            ),
          );

        for (const chg of overdueRows) {
          try {
            const sent = await dispatchChargeNotifications(cfg.agencyId, chg.id, 'overdue');
            if (sent.whatsappSent) dispatchedWhatsapps++;
          } catch {
            errors++;
          }
        }
      }
    }
  } catch (err) {
    console.error('[BillingScheduler] Erro na varredura automática:', err);
  } finally {
    sweepRunning = false;
  }

  return { checked, generated, dispatchedWhatsapps, errors };
}

export function startBillingScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;

  // Executa 15s após subida do servidor e a cada 6 horas
  setTimeout(() => {
    runDailyBillingSweep().catch(() => {});
  }, 15_000);

  setInterval(() => {
    runDailyBillingSweep().catch(() => {});
  }, 6 * 60 * 60 * 1000);
}
