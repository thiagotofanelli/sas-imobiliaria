import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  charges,
  ChargeSplitBreakdown,
  commissions,
  contracts,
  financialCategories,
  financialTransactions,
} from '../db/schema.ts';

export function calculateChargeSplit(params: {
  totalAmountCents: number;
  rentBaseCents: number;
  condoFeeCents?: number;
  iptuCents?: number;
  agencyCommissionPercent: number;
  brokerCommissionPercent: number;
}): ChargeSplitBreakdown {
  const rentCents = Math.max(0, params.rentBaseCents || params.totalAmountCents);
  const condoFeeCents = Math.max(0, params.condoFeeCents || 0);
  const iptuCents = Math.max(0, params.iptuCents || 0);
  const agencyFeePercent = Math.max(0, Number(params.agencyCommissionPercent || 0));
  const brokerCommissionPercent = Math.max(0, Number(params.brokerCommissionPercent || 0));

  const agencyFeeCents = Math.round(rentCents * (agencyFeePercent / 100));
  const brokerCommissionCents = Math.round(rentCents * (brokerCommissionPercent / 100));
  const ownerPayoutCents = Math.max(
    0,
    params.totalAmountCents - agencyFeeCents - brokerCommissionCents,
  );

  return {
    rentCents,
    condoFeeCents,
    iptuCents,
    agencyFeeCents,
    agencyFeePercent,
    brokerCommissionCents,
    brokerCommissionPercent,
    ownerPayoutCents,
  };
}

export async function settleChargeAndDistribute(params: {
  agencyId: number;
  chargeId: number;
  paidAmountCents: number;
  paidAt: Date;
  sourceLabel: string;
  actorUserId?: number | null;
}) {
  const { agencyId, chargeId, paidAmountCents, paidAt, sourceLabel, actorUserId } = params;

  return await db.transaction(async (tx) => {
    const [charge] = await tx
      .select()
      .from(charges)
      .where(and(eq(charges.agencyId, agencyId), eq(charges.id, chargeId)))
      .limit(1);

    if (!charge) {
      throw new Error('Cobrança não encontrada para liquidação.');
    }

    const [updatedCharge] = await tx
      .update(charges)
      .set({
        status: 'received',
        paidAt,
        paidAmountCents: paidAmountCents || charge.amountCents,
        updatedAt: new Date(),
      })
      .where(and(eq(charges.agencyId, agencyId), eq(charges.id, chargeId)))
      .returning();

    const [existingReceivable] = await tx
      .select()
      .from(financialTransactions)
      .where(
        and(
          eq(financialTransactions.agencyId, agencyId),
          eq(financialTransactions.chargeId, charge.id),
          eq(financialTransactions.type, 'receivable'),
        ),
      )
      .limit(1);

    let receivableTxId = existingReceivable?.id ?? null;

    if (existingReceivable) {
      await tx
        .update(financialTransactions)
        .set({
          status: 'paid',
          paidAt,
          paidAmountCents: paidAmountCents || charge.amountCents,
          updatedAt: new Date(),
        })
        .where(eq(financialTransactions.id, existingReceivable.id));
    } else {
      const [rentCat] = await tx
        .select()
        .from(financialCategories)
        .where(
          and(
            eq(financialCategories.agencyId, agencyId),
            eq(financialCategories.kind, 'income'),
          ),
        )
        .limit(1);

      const [createdRec] = await tx
        .insert(financialTransactions)
        .values({
          agencyId,
          type: 'receivable',
          categoryId: rentCat?.id ?? null,
          description: charge.description,
          contractId: charge.contractId,
          propertyId: charge.propertyId,
          personId: charge.payerPersonId,
          chargeId: charge.id,
          referenceMonth: charge.referenceMonth,
          paymentMethod: charge.paymentMethod,
          dueDate: charge.dueDate,
          paidAt,
          amountCents: charge.amountCents,
          paidAmountCents: paidAmountCents || charge.amountCents,
          status: 'paid',
        })
        .returning();
      receivableTxId = createdRec.id;
    }

    const existingComms = await tx
      .select({ id: commissions.id })
      .from(commissions)
      .where(and(eq(commissions.agencyId, agencyId), eq(commissions.chargeId, charge.id)))
      .limit(1);

    if (existingComms.length === 0) {
      let contractRow: typeof contracts.$inferSelect | null = null;
      if (charge.contractId) {
        const [found] = await tx
          .select()
          .from(contracts)
          .where(and(eq(contracts.agencyId, agencyId), eq(contracts.id, charge.contractId)))
          .limit(1);
        contractRow = found ?? null;
      }

      const split =
        charge.splitBreakdownJson ||
        calculateChargeSplit({
          totalAmountCents: paidAmountCents || charge.amountCents,
          rentBaseCents: contractRow?.monthlyRentCents || paidAmountCents || charge.amountCents,
          condoFeeCents: contractRow?.condoFeeCents || 0,
          iptuCents: contractRow?.iptuCents || 0,
          agencyCommissionPercent: Number(contractRow?.agencyCommissionPercent ?? 10),
          brokerCommissionPercent: Number(contractRow?.brokerCommissionPercent ?? 0),
        });

      const commRows: (typeof commissions.$inferInsert)[] = [];

      if (split.agencyFeeCents > 0) {
        commRows.push({
          agencyId,
          contractId: charge.contractId,
          chargeId: charge.id,
          transactionId: receivableTxId,
          recipientType: 'agency',
          personId: null,
          referenceMonth: charge.referenceMonth,
          description: `Taxa de administração — ${charge.description}`,
          grossAmountCents: paidAmountCents || charge.amountCents,
          adminFeeCents: split.agencyFeeCents,
          netAmountCents: split.agencyFeeCents,
          percentage: String(split.agencyFeePercent.toFixed(2)),
          status: 'paid',
          paidAt,
        });
      }

      if (split.brokerCommissionCents > 0) {
        commRows.push({
          agencyId,
          contractId: charge.contractId,
          chargeId: charge.id,
          transactionId: receivableTxId,
          recipientType: 'broker',
          personId: contractRow?.brokerPersonId ?? null,
          referenceMonth: charge.referenceMonth,
          description: `Comissão corretor — ${charge.description}`,
          grossAmountCents: split.rentCents,
          adminFeeCents: 0,
          netAmountCents: split.brokerCommissionCents,
          percentage: String(split.brokerCommissionPercent.toFixed(2)),
          status: 'pending',
        });
      }

      const ownerId = charge.ownerPersonId ?? contractRow?.ownerPersonId ?? null;
      if (split.ownerPayoutCents > 0) {
        commRows.push({
          agencyId,
          contractId: charge.contractId,
          chargeId: charge.id,
          transactionId: receivableTxId,
          recipientType: 'owner_payout',
          personId: ownerId,
          referenceMonth: charge.referenceMonth,
          description: `Repasse ao proprietário — ${charge.description}`,
          grossAmountCents: paidAmountCents || charge.amountCents,
          adminFeeCents: split.agencyFeeCents + split.brokerCommissionCents,
          netAmountCents: split.ownerPayoutCents,
          percentage: (100 - split.agencyFeePercent - split.brokerCommissionPercent).toFixed(2),
          status: 'pending',
        });

        const [payoutCat] = await tx
          .select()
          .from(financialCategories)
          .where(
            and(
              eq(financialCategories.agencyId, agencyId),
              eq(financialCategories.name, 'Repasse a Proprietários'),
            ),
          )
          .limit(1);

        await tx.insert(financialTransactions).values({
          agencyId,
          type: 'payable',
          categoryId: payoutCat?.id ?? null,
          description: `Repasse proprietário — ${charge.description}`,
          contractId: charge.contractId,
          propertyId: charge.propertyId,
          personId: ownerId,
          chargeId: charge.id,
          referenceMonth: charge.referenceMonth,
          dueDate: charge.dueDate,
          amountCents: split.ownerPayoutCents,
          paidAmountCents: 0,
          status: 'pending',
          notes: `Líquido após retenção de taxa administrativa (${sourceLabel}).`,
        });
      }

      if (commRows.length > 0) {
        await tx.insert(commissions).values(commRows);
      }
    }

    await tx.insert(auditLogs).values({
      agencyId,
      actorUserId: actorUserId ?? null,
      action: 'payment_settled',
      entityType: 'charge',
      entityId: String(charge.id),
      summary: `Cobrança "${charge.description}" confirmada (${sourceLabel}).`,
    });

    return updatedCharge;
  });
}
