import QRCode from 'qrcode';
import { and, eq, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  agencies,
  auditLogs,
  charges,
  ChargeSplitBreakdown,
  contracts,
  financialCategories,
  financialTransactions,
  notifications,
  people,
} from '../db/schema.ts';
import { buildPixEmvPayload } from '../lib/pixEmv.ts';
import { calculateChargeSplit } from './billingSettlement.ts';

export type PaymentMethodType = 'PIX';

export interface IssueChargeInput {
  agencyId: number;
  contractId?: number | null;
  sourceTransactionId?: number | null;
  payerPersonId?: number | null;
  ownerPersonId?: number | null;
  propertyId?: number | null;
  referenceMonth?: string | null;
  paymentMethod?: PaymentMethodType | null;
  dueDate?: string | null;
  amountCents?: number | null;
  description?: string | null;
  finePercent?: number | null;
  dailyInterestPercent?: number | null;
  agencyCommissionPercent?: number | null;
  brokerCommissionPercent?: number | null;
  actorUserId?: number | null;
  isAutoScheduled?: boolean;
}

export class BillingError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export async function issueAgencyCharge(input: IssueChargeInput) {
  const { agencyId } = input;

  const [agency] = await db
    .select({
      id: agencies.id,
      name: agencies.name,
      city: agencies.city,
      cnpj: agencies.cnpj,
      email: agencies.email,
      receivingPixKeyType: agencies.receivingPixKeyType,
      receivingPixKey: agencies.receivingPixKey,
      receivingBankName: agencies.receivingBankName,
      receivingBankBranch: agencies.receivingBankBranch,
      receivingBankAccount: agencies.receivingBankAccount,
      receivingAccountHolder: agencies.receivingAccountHolder,
    })
    .from(agencies)
    .where(eq(agencies.id, agencyId))
    .limit(1);

  if (!agency) {
    throw new BillingError('Imobiliária não encontrada.', 404);
  }

  let contractId = input.contractId ?? null;
  let sourceTx: typeof financialTransactions.$inferSelect | null = null;

  if (input.sourceTransactionId) {
    const [foundTx] = await db
      .select()
      .from(financialTransactions)
      .where(
        and(
          eq(financialTransactions.agencyId, agencyId),
          eq(financialTransactions.id, input.sourceTransactionId),
        ),
      )
      .limit(1);

    if (!foundTx) {
      throw new BillingError('Lançamento financeiro não encontrado.', 404);
    }
    if (foundTx.type !== 'receivable') {
      throw new BillingError('Apenas contas a receber podem gerar cobrança Pix.', 400);
    }
    if (foundTx.status === 'paid' || foundTx.status === 'cancelled') {
      throw new BillingError('Este lançamento já está quitado ou cancelado.', 409);
    }
    if (foundTx.chargeId) {
      throw new BillingError('Este lançamento já possui uma cobrança vinculada.', 409);
    }
    sourceTx = foundTx;
    contractId = contractId ?? foundTx.contractId ?? null;
  }

  let payerPersonId = input.payerPersonId || sourceTx?.personId || 0;
  let ownerPersonId = input.ownerPersonId ?? null;
  let propertyId = input.propertyId ?? sourceTx?.propertyId ?? null;
  let amountCents = Math.max(0, Math.round(Number(input.amountCents ?? sourceTx?.amountCents ?? 0)));
  let dueDate = (input.dueDate || sourceTx?.dueDate || '').trim();
  let description = (input.description || sourceTx?.description || '').trim();
  const paymentMethod: PaymentMethodType = 'PIX';
  let finePercent = Number(input.finePercent ?? 2);
  let dailyInterestPercent = Number(input.dailyInterestPercent ?? 0.033);
  let splitBreakdown: ChargeSplitBreakdown | null = null;
  let contractRefMonth =
    input.referenceMonth?.trim() ||
    sourceTx?.referenceMonth?.trim() ||
    (dueDate ? dueDate.slice(0, 7) : new Date().toISOString().slice(0, 7));

  if (contractId) {
    const [contract] = await db
      .select()
      .from(contracts)
      .where(and(eq(contracts.agencyId, agencyId), eq(contracts.id, contractId)))
      .limit(1);

    if (!contract) {
      throw new BillingError('Contrato informado não encontrado.', 404);
    }

    const compMonth = contractRefMonth || new Date().toISOString().slice(0, 7);
    contractRefMonth = compMonth;

    const [dup] = await db
      .select({ id: charges.id })
      .from(charges)
      .where(
        and(
          eq(charges.agencyId, agencyId),
          eq(charges.contractId, contract.id),
          eq(charges.referenceMonth, compMonth),
          ne(charges.status, 'cancelled'),
        ),
      )
      .limit(1);

    if (dup) {
      throw new BillingError(
        `Já existe uma cobrança ativa para o contrato ${contract.code} na competência ${compMonth}.`,
        409,
      );
    }

    payerPersonId = payerPersonId || contract.clientPersonId;
    ownerPersonId = ownerPersonId ?? contract.ownerPersonId;
    propertyId = propertyId ?? contract.propertyId;

    finePercent = Number(input.finePercent ?? contract.lateFeePercent ?? 2);
    dailyInterestPercent = Number(
      input.dailyInterestPercent ?? contract.dailyInterestPercent ?? 0.033,
    );

    const defaultTotal =
      Number(contract.monthlyRentCents || 0) +
      Number(contract.condoFeeCents || 0) +
      Number(contract.iptuCents || 0);

    if (amountCents <= 0) {
      amountCents = defaultTotal > 0 ? defaultTotal : Number(contract.negotiatedValueCents || 0);
    }

    if (!dueDate) {
      const [y, m] = compMonth.split('-').map(Number);
      const safeDay = Math.min(Math.max(1, contract.dueDay || 10), 28);
      dueDate = `${y}-${String(m).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
    }

    if (!description) {
      const [yy, mm] = compMonth.split('-');
      description =
        contract.type === 'rent'
          ? `Aluguel + encargos · Contrato ${contract.code} (${mm}/${yy})`
          : `Venda de imóvel · Contrato ${contract.code}`;
    }

    splitBreakdown = calculateChargeSplit({
      totalAmountCents: amountCents,
      rentBaseCents: Number(contract.monthlyRentCents || amountCents),
      condoFeeCents: Number(contract.condoFeeCents || 0),
      iptuCents: Number(contract.iptuCents || 0),
      agencyCommissionPercent: Number(contract.agencyCommissionPercent ?? 10),
      brokerCommissionPercent: Number(contract.brokerCommissionPercent ?? 0),
    });
  } else {
    splitBreakdown = calculateChargeSplit({
      totalAmountCents: amountCents,
      rentBaseCents: amountCents,
      agencyCommissionPercent: Number(input.agencyCommissionPercent ?? 0),
      brokerCommissionPercent: Number(input.brokerCommissionPercent ?? 0),
    });
  }

  if (!payerPersonId) {
    throw new BillingError('Informe o pagador (inquilino/cliente) para gerar a cobrança.', 400);
  }
  if (!dueDate || !description) {
    throw new BillingError('Informe descrição e data de vencimento da cobrança.', 400);
  }
  if (amountCents < 100) {
    throw new BillingError('O valor da cobrança deve ser de pelo menos R$ 1,00.', 400);
  }

  const finalRefMonth = contractRefMonth || dueDate.slice(0, 7);

  // Chave Pix efetiva: usa a chave Pix cadastrada; caso não configurada ainda, utiliza CNPJ ou e-mail da imobiliária se houver
  const effectivePixKey =
    agency.receivingPixKey?.trim() ||
    (agency.cnpj ? agency.cnpj.replace(/\D+/g, '') : null) ||
    agency.email?.trim() ||
    null;
  const effectivePixType = agency.receivingPixKey?.trim()
    ? agency.receivingPixKeyType
    : agency.cnpj
      ? 'CNPJ'
      : agency.email
        ? 'EMAIL'
        : null;

  let localPixCopyPaste: string | null = null;
  let localPixQrCodeBase64: string | null = null;

  if (effectivePixKey) {
    const txid = `IMOB${contractId || agencyId}${finalRefMonth.replace('-', '')}`;
    localPixCopyPaste = buildPixEmvPayload({
      pixKey: effectivePixKey,
      pixKeyType: effectivePixType,
      merchantName: agency.receivingAccountHolder || agency.name,
      merchantCity: agency.city || 'BRASIL',
      amountCents,
      txid,
    });

    if (localPixCopyPaste) {
      try {
        const dataUrl = await QRCode.toDataURL(localPixCopyPaste, {
          width: 280,
          margin: 1,
        });
        localPixQrCodeBase64 = dataUrl.replace(/^data:image\/png;base64,/, '');
      } catch {
        localPixQrCodeBase64 = null;
      }
    }
  }

  const directReceivingText = [
    effectivePixKey ? `Pix (${effectivePixType || 'Chave'}): ${effectivePixKey}` : null,
    agency.receivingBankName
      ? `${agency.receivingBankName}${agency.receivingBankBranch ? ` · Ag. ${agency.receivingBankBranch}` : ''}${agency.receivingBankAccount ? ` · Cc. ${agency.receivingBankAccount}` : ''}`
      : null,
  ]
    .filter(Boolean)
    .join(' | ');

  const created = await db.transaction(async (tx) => {
    const [chg] = await tx
      .insert(charges)
      .values({
        agencyId,
        contractId,
        payerPersonId,
        propertyId,
        ownerPersonId,
        referenceMonth: finalRefMonth,
        description,
        amountCents,
        finePercent: finePercent.toFixed(2),
        interestPercent: dailyInterestPercent.toFixed(3),
        issueDate: new Date().toISOString().slice(0, 10),
        dueDate,
        paymentMethod,
        billingChannel: 'direct',
        asaasPaymentId: null,
        asaasCustomerId: null,
        barcode: null,
        digitableLine: null,
        bankSlipUrl: null,
        invoiceUrl: null,
        pixQrCodeBase64: localPixQrCodeBase64,
        pixCopyPaste: localPixCopyPaste,
        status: 'pending',
        splitBreakdownJson: splitBreakdown,
      })
      .returning();

    if (sourceTx) {
      await tx
        .update(financialTransactions)
        .set({
          chargeId: chg.id,
          paymentMethod,
          receivingAccountInfo:
            sourceTx.receivingAccountInfo || (directReceivingText || null),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(financialTransactions.agencyId, agencyId),
            eq(financialTransactions.id, sourceTx.id),
          ),
        );
    } else {
      const existingUnlinked = contractId
        ? (
            await tx
              .select()
              .from(financialTransactions)
              .where(
                and(
                  eq(financialTransactions.agencyId, agencyId),
                  eq(financialTransactions.contractId, contractId),
                  eq(financialTransactions.referenceMonth, finalRefMonth),
                  ne(financialTransactions.status, 'cancelled'),
                ),
              )
          ).find((t) => !t.chargeId)
        : null;

      if (existingUnlinked) {
        await tx
          .update(financialTransactions)
          .set({
            chargeId: chg.id,
            description,
            paymentMethod,
            dueDate,
            amountCents,
            receivingAccountInfo:
              existingUnlinked.receivingAccountInfo || (directReceivingText || null),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(financialTransactions.agencyId, agencyId),
              eq(financialTransactions.id, existingUnlinked.id),
            ),
          );
      } else {
        const [incomeCat] = await tx
          .select()
          .from(financialCategories)
          .where(
            and(
              eq(financialCategories.agencyId, agencyId),
              eq(financialCategories.kind, 'income'),
            ),
          )
          .limit(1);

        await tx.insert(financialTransactions).values({
          agencyId,
          type: 'receivable',
          categoryId: incomeCat?.id ?? null,
          description,
          contractId,
          propertyId,
          personId: payerPersonId,
          chargeId: chg.id,
          referenceMonth: finalRefMonth,
          paymentMethod,
          dueDate,
          amountCents,
          paidAmountCents: 0,
          status: 'pending',
          receivingAccountInfo: directReceivingText || null,
        });
      }
    }

    await tx.insert(auditLogs).values({
      agencyId,
      actorUserId: input.actorUserId ?? null,
      action: input.isAutoScheduled ? 'auto_emit_charge' : 'emit_charge',
      entityType: 'charge',
      entityId: String(chg.id),
      summary: `Cobrança ${paymentMethod} gerada pelo sistema — "${description}" (R$ ${(amountCents / 100).toFixed(2)}).`,
    });

    if (input.isAutoScheduled && contractId) {
      await tx
        .insert(notifications)
        .values({
          agencyId,
          type: 'billing_auto',
          level: 'success',
          title: 'Cobrança mensal gerada automaticamente',
          message: `${description} · Vencimento ${dueDate.split('-').reverse().join('/')}.`,
          entityType: 'charge',
          entityId: String(chg.id),
          dedupKey: `billing_auto:${agencyId}:${contractId}:${finalRefMonth}`,
        })
        .onConflictDoNothing();
    }

    return chg;
  });

  const [payer] = await db
    .select({ fullName: people.fullName, documentNumber: people.documentNumber })
    .from(people)
    .where(and(eq(people.agencyId, agencyId), eq(people.id, payerPersonId)))
    .limit(1);

  return {
    ...created,
    payerName: payer?.fullName ?? null,
    payerDocument: payer?.documentNumber ?? null,
  };
}
