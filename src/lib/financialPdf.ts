import { jsPDF } from 'jspdf';
import {
  COMMISSION_STATUS_META,
  COMMISSION_TYPE_LABELS,
  FINANCIAL_STATUS_META,
  formatCurrencyBRL,
  formatDateBR,
  formatDateTimeBR,
  formatDocument,
} from './formatters';
import {
  AgencySummary,
  ChargeRecord,
  FinancialTransactionDetails,
  FinancialTransactionRecord,
  ReportsOverviewPayload,
} from '../types/erp';

const NAVY: [number, number, number] = [11, 21, 40]; // #0B1528
const BLUE: [number, number, number] = [37, 99, 235]; // #2563EB
const SLATE_900: [number, number, number] = [15, 23, 42];
const SLATE_600: [number, number, number] = [71, 85, 105];
const SLATE_400: [number, number, number] = [148, 163, 184];
const SLATE_200: [number, number, number] = [226, 232, 240];
const SLATE_50: [number, number, number] = [248, 250, 252];
const EMERALD_700: [number, number, number] = [4, 120, 87];
const EMERALD_50: [number, number, number] = [236, 253, 245];
const AMBER_700: [number, number, number] = [180, 83, 9];
const AMBER_50: [number, number, number] = [255, 251, 235];
const ROSE_700: [number, number, number] = [190, 18, 60];
const ROSE_50: [number, number, number] = [255, 241, 242];
const WHITE: [number, number, number] = [255, 255, 255];

function parseHexColor(hex?: string | null): [number, number, number] {
  if (!hex) return BLUE;
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return BLUE;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function formatPaymentMethodLabel(method?: string | null): string {
  if (!method) return 'Não especificado';
  const map: Record<string, string> = {
    PIX: 'Pix',
    TRANSFERENCIA: 'Transferência / TED',
    DINHEIRO: 'Dinheiro',
    CARTAO: 'Cartão',
  };
  return map[method] || method;
}

function formatAddress(parts: {
  street?: string | null;
  number?: string | null;
  complement?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
}): string {
  const line1 = [parts.street, parts.number ? `nº ${parts.number}` : null, parts.complement]
    .filter(Boolean)
    .join(', ');
  const line2 = [
    parts.neighborhood,
    parts.city && parts.state ? `${parts.city}/${parts.state}` : parts.city || parts.state,
    parts.zipCode ? `CEP ${parts.zipCode}` : null,
  ]
    .filter(Boolean)
    .join(' - ');
  return [line1, line2].filter(Boolean).join(' · ') || 'Não informado';
}

function getStatusColors(status: string): {
  bg: [number, number, number];
  fg: [number, number, number];
  border: [number, number, number];
} {
  if (status === 'paid' || status === 'received' || status === 'confirmed') {
    return { bg: EMERALD_50, fg: EMERALD_700, border: [167, 243, 208] };
  }
  if (status === 'overdue') {
    return { bg: ROSE_50, fg: ROSE_700, border: [254, 205, 211] };
  }
  if (status === 'pending') {
    return { bg: AMBER_50, fg: AMBER_700, border: [253, 230, 138] };
  }
  return { bg: SLATE_50, fg: SLATE_600, border: SLATE_200 };
}

export function generateTransactionPdf(details: FinancialTransactionDetails) {
  const { agency, transaction: tx, person, property, contract, charge, commissions } = details;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const accent = parseHexColor(agency?.primaryColor);

  let y = 0;

  const drawHeaderBanner = (isContinuation = false) => {
    const bannerH = isContinuation ? 20 : 38;
    doc.setFillColor(...NAVY);
    doc.rect(0, 0, pageWidth, bannerH, 'F');
    doc.setFillColor(...accent);
    doc.rect(0, bannerH, pageWidth, 1.4, 'F');

    if (isContinuation) {
      doc.setTextColor(...WHITE);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text(agency.name.toUpperCase(), margin, 12.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(203, 213, 225);
      doc.text(
        `Demonstrativo de Lançamento #${tx.id} (Continuação)`,
        pageWidth - margin,
        12.5,
        { align: 'right' },
      );
      y = bannerH + 10;
      return;
    }

    // Monograma corporativo da imobiliária
    doc.setFillColor(...accent);
    doc.roundedRect(margin, 8, 12, 12, 2, 2, 'F');
    doc.setTextColor(...WHITE);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    const initials = (agency.name || 'IM')
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');
    doc.text(initials || 'IM', margin + 6, 15.8, { align: 'center' });

    // Dados da Imobiliária à esquerda
    const textX = margin + 15.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(...WHITE);
    doc.text(agency.name, textX, 12.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(203, 213, 225);
    const lineA = [
      agency.legalName,
      agency.cnpj ? `CNPJ: ${formatDocument(agency.cnpj)}` : null,
      agency.creci ? `CRECI: ${agency.creci}` : null,
    ]
      .filter(Boolean)
      .join('  ·  ');
    if (lineA) doc.text(lineA, textX, 18.2);

    const lineB = [
      agency.city && agency.state ? `${agency.city}/${agency.state}` : agency.city || agency.state,
      agency.phone ? `Tel: ${agency.phone}` : null,
      agency.email,
    ]
      .filter(Boolean)
      .join('  ·  ');
    if (lineB) doc.text(lineB, textX, 23.2);

    // Título do documento à direita
    const isSettled = tx.effectiveStatus === 'paid';
    const docHeading = isSettled
      ? tx.type === 'receivable'
        ? 'RECIBO DE RECEBIMENTO'
        : 'COMPROVANTE DE PAGAMENTO'
      : tx.type === 'receivable'
        ? 'DEMONSTRATIVO A RECEBER'
        : 'DEMONSTRATIVO A PAGAR';

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...WHITE);
    doc.text(docHeading, pageWidth - margin, 12.5, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(147, 197, 253);
    doc.text(
      `Lançamento Nº ${String(tx.id).padStart(6, '0')}`,
      pageWidth - margin,
      18.2,
      { align: 'right' },
    );

    doc.setFontSize(7.5);
    doc.setTextColor(203, 213, 225);
    doc.text(
      `Emitido em ${formatDateTimeBR(new Date().toISOString())}`,
      pageWidth - margin,
      23.2,
      { align: 'right' },
    );

    // Sub-faixa de descrição rápida dentro do banner
    doc.setDrawColor(30, 41, 59);
    doc.line(margin, 28, pageWidth - margin, 28);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(226, 232, 240);
    const shortDesc = doc.splitTextToSize(tx.description, contentWidth)[0] || tx.description;
    doc.text(shortDesc, margin, 33.8);

    y = bannerH + 8;
  };

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 20) {
      doc.addPage();
      drawHeaderBanner(true);
    }
  };

  const drawSectionTitle = (title: string) => {
    ensureSpace(14);
    doc.setFillColor(...accent);
    doc.rect(margin, y, 2.2, 4.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...SLATE_900);
    doc.text(title.toUpperCase(), margin + 4.5, y + 3.6);
    doc.setDrawColor(...SLATE_200);
    doc.line(margin, y + 6, pageWidth - margin, y + 6);
    y += 9;
  };

  const drawKeyValueGrid = (
    items: Array<{ label: string; value: string; fullWidth?: boolean; highlight?: boolean }>,
  ) => {
    const colW = (contentWidth - 6) / 2;
    let col = 0;
    let rowMaxH = 0;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const isFull = Boolean(item.fullWidth);
      if (isFull && col === 1) {
        y += rowMaxH + 3;
        col = 0;
        rowMaxH = 0;
      }

      const boxW = isFull ? contentWidth : colW;
      const x = margin + (isFull ? 0 : col * (colW + 6));
      doc.setFont('helvetica', item.highlight ? 'bold' : 'normal');
      doc.setFontSize(8.8);
      const wrapped = doc.splitTextToSize(item.value || '—', boxW - 2);
      const itemH = 4 + wrapped.length * 4.1;

      if (col === 0) {
        ensureSpace(itemH + 4);
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(...SLATE_600);
      doc.text(item.label.toUpperCase(), x, y + 2.8);

      doc.setFont('helvetica', item.highlight ? 'bold' : 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(...SLATE_900);
      doc.text(wrapped, x, y + 6.8);

      if (isFull) {
        y += itemH + 3;
        col = 0;
        rowMaxH = 0;
      } else {
        rowMaxH = Math.max(rowMaxH, itemH);
        if (col === 1 || i === items.length - 1 || items[i + 1]?.fullWidth) {
          y += rowMaxH + 3;
          col = 0;
          rowMaxH = 0;
        } else {
          col = 1;
        }
      }
    }
    y += 2;
  };

  drawHeaderBanner(false);

  // 1. Cards de Resumo Financeiro
  const statusMeta = FINANCIAL_STATUS_META[tx.effectiveStatus] || FINANCIAL_STATUS_META.pending;
  const stColors = getStatusColors(tx.effectiveStatus);
  const cardGap = 3;
  const cardW = (contentWidth - cardGap * 3) / 4;
  const cardH = 19;

  const isReceivable = tx.type === 'receivable';
  const remainingCents = Math.max(0, Number(tx.amountCents || 0) - Number(tx.paidAmountCents || 0));

  const summaryCards = [
    {
      label: 'NATUREZA',
      value: isReceivable ? 'Conta a Receber' : 'Conta a Pagar',
      sub: tx.categoryName || 'Categoria Geral',
      bg: SLATE_50,
      border: SLATE_200,
      valColor: SLATE_900,
    },
    {
      label: 'SITUAÇÃO',
      value: statusMeta.label,
      sub: tx.paidAt ? `Em ${formatDateBR(tx.paidAt.slice(0, 10))}` : `Venc. ${formatDateBR(tx.dueDate)}`,
      bg: stColors.bg,
      border: stColors.border,
      valColor: stColors.fg,
    },
    {
      label: 'VALOR PREVISTO',
      value: formatCurrencyBRL(tx.amountCents),
      sub: tx.referenceMonth ? `Comp. ${tx.referenceMonth}` : 'Título único',
      bg: SLATE_50,
      border: SLATE_200,
      valColor: SLATE_900,
    },
    {
      label: tx.effectiveStatus === 'paid' ? 'VALOR LIQUIDADO' : 'SALDO EM ABERTO',
      value:
        tx.effectiveStatus === 'paid'
          ? formatCurrencyBRL(tx.paidAmountCents || tx.amountCents)
          : formatCurrencyBRL(remainingCents),
      sub: formatPaymentMethodLabel(tx.paymentMethod),
      bg: tx.effectiveStatus === 'paid' ? EMERALD_50 : SLATE_50,
      border: tx.effectiveStatus === 'paid' ? [167, 243, 208] as [number, number, number] : SLATE_200,
      valColor: tx.effectiveStatus === 'paid' ? EMERALD_700 : SLATE_900,
    },
  ];

  summaryCards.forEach((c, idx) => {
    const cx = margin + idx * (cardW + cardGap);
    doc.setFillColor(...c.bg);
    doc.setDrawColor(...c.border);
    doc.roundedRect(cx, y, cardW, cardH, 1.8, 1.8, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(...SLATE_600);
    doc.text(c.label, cx + 3, y + 4.8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...c.valColor);
    const valStr = doc.splitTextToSize(c.value, cardW - 6)[0] || c.value;
    doc.text(valStr, cx + 3, y + 10.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...SLATE_600);
    const subStr = doc.splitTextToSize(c.sub, cardW - 6)[0] || c.sub;
    doc.text(subStr, cx + 3, y + 15.8);
  });

  y += cardH + 8;

  // 2. Dados do Lançamento
  drawSectionTitle('Dados do Lançamento Financeiro');
  const launchItems: Array<{ label: string; value: string; fullWidth?: boolean; highlight?: boolean }> = [
    { label: 'Descrição Completa', value: tx.description, fullWidth: true, highlight: true },
    { label: 'Categoria Financeira', value: tx.categoryName || 'Não categorizado' },
    { label: 'Forma de Pagamento', value: formatPaymentMethodLabel(tx.paymentMethod) },
    { label: 'Data de Vencimento', value: formatDateBR(tx.dueDate) },
    {
      label: 'Data de Liquidação / Pagamento',
      value: tx.paidAt ? formatDateTimeBR(tx.paidAt) : 'Ainda não liquidado',
    },
    { label: 'Mês de Competência', value: tx.referenceMonth || '—' },
    { label: 'Registro no Sistema', value: formatDateTimeBR(tx.createdAt) },
  ];
  if (tx.notes) {
    launchItems.push({ label: 'Observações Internas', value: tx.notes, fullWidth: true });
  }
  drawKeyValueGrid(launchItems);

  // 3. Dados do Favorecido / Pagador
  if (person) {
    drawSectionTitle(isReceivable ? 'Dados do Pagador / Cliente' : 'Dados do Favorecido / Beneficiário');
    drawKeyValueGrid([
      { label: 'Nome Completo / Razão Social', value: person.fullName, highlight: true },
      {
        label: person.personType === 'PJ' ? 'CNPJ' : 'CPF',
        value: person.documentNumber ? formatDocument(person.documentNumber) : 'Não informado',
      },
      {
        label: 'Telefone / WhatsApp',
        value: [person.phone, person.whatsapp].filter(Boolean).join(' / ') || 'Não informado',
      },
      { label: 'E-mail', value: person.email || 'Não informado' },
      {
        label: 'Endereço Cadastral',
        value: formatAddress(person),
        fullWidth: true,
      },
    ]);
  }

  // 4. Dados do Imóvel
  if (property) {
    drawSectionTitle('Imóvel Vinculado');
    const purposeLabel =
      property.purpose === 'rent' ? 'Locação' : property.purpose === 'sale' ? 'Venda' : 'Locação e Venda';
    drawKeyValueGrid([
      {
        label: 'Código e Identificação',
        value: `${property.internalCode} - ${property.title}`,
        highlight: true,
      },
      { label: 'Tipo / Finalidade', value: `${property.propertyType} (${purposeLabel})` },
      { label: 'Proprietário do Imóvel', value: property.ownerName || 'Não informado' },
      { label: 'Endereço do Imóvel', value: formatAddress(property), fullWidth: true },
    ]);
  }

  // 5. Dados do Contrato
  if (contract) {
    drawSectionTitle('Contrato Vinculado');
    drawKeyValueGrid([
      {
        label: 'Código e Natureza',
        value: `${contract.code} (${contract.type === 'rent' ? 'Locação' : 'Compra e Venda'})`,
        highlight: true,
      },
      {
        label: 'Vigência Contratual',
        value: `${formatDateBR(contract.startDate)} até ${contract.endDate ? formatDateBR(contract.endDate) : 'Indeterminado'}`,
      },
      {
        label: contract.type === 'rent' ? 'Aluguel Base' : 'Valor Negociado',
        value: formatCurrencyBRL(
          contract.type === 'rent' ? contract.monthlyRentCents : contract.negotiatedValueCents,
        ),
      },
      {
        label: 'Encargos Previstos (Cond. / IPTU)',
        value: `${formatCurrencyBRL(contract.condoFeeCents)} / ${formatCurrencyBRL(contract.iptuCents)}`,
      },
      { label: 'Locador / Proprietário', value: contract.ownerName || '—' },
      { label: 'Locatário / Comprador', value: contract.clientName || '—' },
      { label: 'Corretor Responsável', value: contract.brokerName || '—' },
      {
        label: 'Taxas (Adm / Corretor)',
        value: `${contract.agencyCommissionPercent}% / ${contract.brokerCommissionPercent}%`,
      },
    ]);
  }

  // 6. Cobrança Digital e Composição
  if (charge) {
    drawSectionTitle('Cobrança Emitida (Pix)');
    const chargeItems: Array<{ label: string; value: string; fullWidth?: boolean; highlight?: boolean }> = [
      { label: 'Código da Cobrança', value: `Cobrança #${String(charge.id).padStart(6, '0')}` },
      { label: 'Meio de Cobrança', value: 'Pix' },
      { label: 'Emissão / Vencimento', value: `${formatDateBR(charge.issueDate)} -> ${formatDateBR(charge.dueDate)}` },
      { label: 'Valor da Cobrança', value: formatCurrencyBRL(charge.amountCents), highlight: true },
    ];
    if (charge.pixCopyPaste) {
      chargeItems.push({ label: 'Código Pix Copia e Cola', value: charge.pixCopyPaste, fullWidth: true });
    }
    drawKeyValueGrid(chargeItems);

    if (charge.splitBreakdownJson) {
      const sp = charge.splitBreakdownJson;
      ensureSpace(28);
      doc.setFillColor(...SLATE_50);
      doc.setDrawColor(...SLATE_200);
      doc.roundedRect(margin, y, contentWidth, 22, 1.5, 1.5, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...SLATE_600);
      doc.text('COMPOSICAO E RATEIO DA COBRANCA', margin + 4, y + 5.2);

      const cols = [
        { k: 'Aluguel', v: formatCurrencyBRL(sp.rentCents) },
        { k: 'Condomínio / IPTU', v: formatCurrencyBRL(sp.condoFeeCents + sp.iptuCents) },
        { k: `Taxa Adm (${sp.agencyFeePercent}%)`, v: formatCurrencyBRL(sp.agencyFeeCents) },
        { k: `Corretor (${sp.brokerCommissionPercent}%)`, v: formatCurrencyBRL(sp.brokerCommissionCents) },
        { k: 'Repasse Proprietário', v: formatCurrencyBRL(sp.ownerPayoutCents) },
      ];
      const cw = (contentWidth - 8) / cols.length;
      cols.forEach((colItem, idx) => {
        const cx = margin + 4 + idx * cw;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(...SLATE_600);
        doc.text(colItem.k, cx, y + 11.2);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(...SLATE_900);
        doc.text(colItem.v, cx, y + 16.5);
      });
      y += 27;
    }
  }

  // 6B. Dados para Recebimento (Pix e Conta Bancária) em Contas a Receber
  const recAcc = agency.receivingAccount;
  const hasAgencyReceiving = Boolean(
    recAcc?.pixKey || recAcc?.bankName || recAcc?.bankAccount,
  );
  if (isReceivable && (tx.receivingAccountInfo || hasAgencyReceiving)) {
    drawSectionTitle('Dados para Recebimento (Pix e Conta Bancária)');
    const pixTypeLabels: Record<string, string> = {
      CNPJ: 'CNPJ',
      CPF: 'CPF',
      EMAIL: 'E-mail',
      PHONE: 'Telefone',
      EVP: 'Chave Aleatória (EVP)',
    };
    const accountTypeLabels: Record<string, string> = {
      checking: 'Conta Corrente',
      savings: 'Conta Poupança',
      payment: 'Conta de Pagamento',
    };
    const recItems: Array<{ label: string; value: string; fullWidth?: boolean; highlight?: boolean }> = [];
    if (tx.receivingAccountInfo) {
      recItems.push({
        label: 'Conta / Pix Específica deste Lançamento',
        value: tx.receivingAccountInfo,
        fullWidth: true,
        highlight: true,
      });
    }
    if (recAcc?.pixKey) {
      const typeLabel = pixTypeLabels[recAcc.pixKeyType || ''] || 'Pix';
      recItems.push({
        label: `Chave Pix (${typeLabel})`,
        value: recAcc.pixKey,
        fullWidth: true,
        highlight: !tx.receivingAccountInfo,
      });
    }
    if (recAcc?.bankName) {
      recItems.push({ label: 'Banco / Instituição', value: recAcc.bankName });
    }
    if (recAcc?.bankBranch || recAcc?.bankAccount) {
      const accType = accountTypeLabels[recAcc.bankAccountType || ''] || '';
      recItems.push({
        label: 'Agência e Conta',
        value: `Ag. ${recAcc.bankBranch || '—'} · Cc. ${recAcc.bankAccount || '—'}${accType ? ` (${accType})` : ''}`,
      });
    }
    if (recAcc?.accountHolder) {
      recItems.push({ label: 'Titular / Favorecido', value: recAcc.accountHolder });
    }
    if (recAcc?.accountDocument) {
      recItems.push({
        label: 'CPF / CNPJ do Titular',
        value: formatDocument(recAcc.accountDocument),
      });
    }
    if (recItems.length > 0) {
      drawKeyValueGrid(recItems);
    }
  }

  // 7. Comissões e Repasses relacionados
  if (commissions.length > 0) {
    drawSectionTitle('Comissões e Repasses Gerados');
    ensureSpace(16 + commissions.length * 8);

    // Cabeçalho da tabela
    doc.setFillColor(...NAVY);
    doc.rect(margin, y, contentWidth, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...WHITE);
    doc.text('BENEFICIÁRIO', margin + 3, y + 4.7);
    doc.text('TIPO', margin + 62, y + 4.7);
    doc.text('BRUTO', margin + 112, y + 4.7, { align: 'right' });
    doc.text('TX. ADM', margin + 138, y + 4.7, { align: 'right' });
    doc.text('LÍQUIDO', margin + 164, y + 4.7, { align: 'right' });
    doc.text('STATUS', pageWidth - margin - 3, y + 4.7, { align: 'right' });
    y += 7;

    commissions.forEach((c, idx) => {
      ensureSpace(8);
      if (idx % 2 === 1) {
        doc.setFillColor(...SLATE_50);
        doc.rect(margin, y, contentWidth, 7, 'F');
      }
      doc.setDrawColor(...SLATE_200);
      doc.line(margin, y + 7, pageWidth - margin, y + 7);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(...SLATE_900);
      const name = c.personName || (c.recipientType === 'agency' ? agency.name : 'Imobiliária');
      doc.text(doc.splitTextToSize(name, 55)[0] || name, margin + 3, y + 4.7);
      doc.setTextColor(...SLATE_600);
      doc.text(COMMISSION_TYPE_LABELS[c.recipientType] || c.recipientType, margin + 62, y + 4.7);
      doc.text(formatCurrencyBRL(c.grossAmountCents), margin + 112, y + 4.7, { align: 'right' });
      doc.text(formatCurrencyBRL(c.adminFeeCents), margin + 138, y + 4.7, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...SLATE_900);
      doc.text(formatCurrencyBRL(c.netAmountCents), margin + 164, y + 4.7, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.text(COMMISSION_STATUS_META[c.status]?.label || c.status, pageWidth - margin - 3, y + 4.7, {
        align: 'right',
      });
      y += 7;
    });
    y += 6;
  }

  // 8. Bloco de Assinaturas e Autenticidade
  ensureSpace(36);
  y += 4;
  const sigW = (contentWidth - 16) / 2;
  doc.setDrawColor(...SLATE_400);
  doc.line(margin, y + 12, margin + sigW, y + 12);
  doc.line(margin + sigW + 16, y + 12, pageWidth - margin, y + 12);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...SLATE_900);
  doc.text(agency.name, margin + sigW / 2, y + 16.5, { align: 'center' });
  doc.text(person?.fullName || 'Pagador / Favorecido', margin + sigW + 16 + sigW / 2, y + 16.5, {
    align: 'center',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...SLATE_600);
  doc.text('Administração / Financeiro', margin + sigW / 2, y + 20.2, { align: 'center' });
  doc.text(
    person?.documentNumber ? formatDocument(person.documentNumber) : 'Assinatura / Confirmação',
    margin + sigW + 16 + sigW / 2,
    y + 20.2,
    { align: 'center' },
  );

  // Código de verificação
  const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const authCode = `IMOB-${String(agency.id).padStart(3, '0')}-${String(tx.id).padStart(6, '0')}-${dateStamp}`;
  doc.setFillColor(...SLATE_50);
  doc.setDrawColor(...SLATE_200);
  doc.roundedRect(margin, y + 24, contentWidth, 9, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...SLATE_600);
  doc.text(
    `Autenticidade Eletrônica: ${authCode}  ·  Documento emitido para controle administrativo e comprovação financeira.`,
    pageWidth / 2,
    y + 29.7,
    { align: 'center' },
  );

  // Rodapé com paginação em todas as páginas
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...SLATE_200);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...SLATE_600);
    doc.text(`${agency.name} · Gestão Financeira Imobiliária`, margin, pageHeight - 7.5);
    doc.text(`Página ${p} de ${totalPages}`, pageWidth - margin, pageHeight - 7.5, {
      align: 'right',
    });
  }

  doc.save(`Comprovante_Lancamento_${tx.id}.pdf`);
}

export function generateStatementPdf(params: {
  agencyName: string;
  title: string;
  items: FinancialTransactionRecord[];
  totals?: {
    totalReceivedCents: number;
    totalReceivablePendingCents: number;
    totalReceivableOverdueCents: number;
    totalPaidExpenseCents: number;
    totalPayablePendingCents: number;
    totalPayableOverdueCents: number;
    netBalanceCents: number;
  } | null;
}) {
  const { agencyName, title, items, totals } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;

  const drawHeader = () => {
    doc.setFillColor(...NAVY);
    doc.rect(0, 0, pageWidth, 22, 'F');
    doc.setFillColor(...BLUE);
    doc.rect(0, 22, pageWidth, 1.2, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...WHITE);
    doc.text(`${agencyName} — ${title}`, margin, 11);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(203, 213, 225);
    doc.text(
      `Emitido em ${formatDateTimeBR(new Date().toISOString())} · ${items.length} lançamento(s) listados`,
      margin,
      17,
    );
  };

  drawHeader();
  let y = 29;

  if (totals) {
    const cards = [
      { l: 'Receitas Liquidadas', v: formatCurrencyBRL(totals.totalReceivedCents), c: EMERALD_700 },
      {
        l: 'A Receber (Pend./Venc.)',
        v: formatCurrencyBRL(totals.totalReceivablePendingCents + totals.totalReceivableOverdueCents),
        c: AMBER_700,
      },
      { l: 'Despesas Pagas', v: formatCurrencyBRL(totals.totalPaidExpenseCents), c: SLATE_900 },
      { l: 'Saldo Realizado', v: formatCurrencyBRL(totals.netBalanceCents), c: BLUE },
    ];
    const cw = (contentWidth - 9) / 4;
    cards.forEach((c, idx) => {
      const cx = margin + idx * (cw + 3);
      doc.setFillColor(...SLATE_50);
      doc.setDrawColor(...SLATE_200);
      doc.roundedRect(cx, y, cw, 14, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(...SLATE_600);
      doc.text(c.l.toUpperCase(), cx + 3, y + 4.8);
      doc.setFontSize(10);
      doc.setTextColor(...c.c);
      doc.text(c.v, cx + 3, y + 10.8);
    });
    y += 19;
  }

  const drawTableHead = () => {
    doc.setFillColor(...NAVY);
    doc.rect(margin, y, contentWidth, 7.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...WHITE);
    doc.text('VENC.', margin + 2, y + 5);
    doc.text('TIPO', margin + 24, y + 5);
    doc.text('DESCRIÇÃO / CATEGORIA', margin + 45, y + 5);
    doc.text('PESSOA / IMÓVEL', margin + 145, y + 5);
    doc.text('STATUS', margin + 225, y + 5);
    doc.text('VALOR', pageWidth - margin - 2, y + 5, { align: 'right' });
    y += 7.5;
  };

  drawTableHead();

  items.forEach((tx, idx) => {
    if (y > pageHeight - 18) {
      doc.addPage();
      drawHeader();
      y = 28;
      drawTableHead();
    }
    if (idx % 2 === 1) {
      doc.setFillColor(...SLATE_50);
      doc.rect(margin, y, contentWidth, 7.5, 'F');
    }
    doc.setDrawColor(...SLATE_200);
    doc.line(margin, y + 7.5, pageWidth - margin, y + 7.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...SLATE_900);
    doc.text(formatDateBR(tx.dueDate), margin + 2, y + 5);
    doc.text(tx.type === 'receivable' ? 'Receber' : 'Pagar', margin + 24, y + 5);

    const descText = `${tx.description}${tx.categoryName ? ` (${tx.categoryName})` : ''}`;
    doc.text(doc.splitTextToSize(descText, 96)[0] || descText, margin + 45, y + 5);

    const partyText = [tx.personName, tx.propertyCode].filter(Boolean).join(' · ') || '—';
    doc.setTextColor(...SLATE_600);
    doc.text(doc.splitTextToSize(partyText, 76)[0] || partyText, margin + 145, y + 5);

    doc.text(FINANCIAL_STATUS_META[tx.effectiveStatus]?.label || tx.effectiveStatus, margin + 225, y + 5);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...(tx.type === 'receivable' ? EMERALD_700 : SLATE_900));
    doc.text(
      `${tx.type === 'receivable' ? '+' : '-'} ${formatCurrencyBRL(tx.amountCents)}`,
      pageWidth - margin - 2,
      y + 5,
      { align: 'right' },
    );

    y += 7.5;
  });

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...SLATE_600);
    doc.text(`${agencyName} · Relatório Financeiro`, margin, pageHeight - 6);
    doc.text(`Página ${p} de ${totalPages}`, pageWidth - margin, pageHeight - 6, {
      align: 'right',
    });
  }

  doc.save(`Relatorio_Financeiro_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function generateChargePdf(charge: ChargeRecord, agency: AgencySummary | null) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const accent = parseHexColor(agency?.primaryColor);

  // Cabeçalho
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageWidth, 34, 'F');
  doc.setFillColor(...accent);
  doc.rect(0, 34, pageWidth, 1.4, 'F');

  const agencyName = agency?.name || 'Imobiliária';
  doc.setFillColor(...accent);
  doc.roundedRect(margin, 7, 11, 11, 2, 2, 'F');
  doc.setTextColor(...WHITE);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  const initials = agencyName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');
  doc.text(initials || 'IM', margin + 5.5, 14.3, { align: 'center' });

  doc.setFontSize(13);
  doc.text(agencyName, margin + 14.5, 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(203, 213, 225);
  const agencyMeta = [
    agency?.cnpj ? `CNPJ: ${formatDocument(agency.cnpj)}` : null,
    agency?.creci ? `CRECI: ${agency.creci}` : null,
    agency?.phone ? `Tel: ${agency.phone}` : null,
    agency?.email,
  ]
    .filter(Boolean)
    .join(' · ');
  if (agencyMeta) doc.text(agencyMeta, margin + 14.5, 17.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...WHITE);
  const isPaidCharge =
    charge.status === 'received' || charge.status === 'confirmed';
  doc.text(
    isPaidCharge ? 'COMPROVANTE PIX IMOBILIÁRIO' : 'FATURA PIX IMOBILIÁRIA',
    pageWidth - margin,
    12,
    { align: 'right' },
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(147, 197, 253);
  doc.text(
    `Cobrança Nº ${String(charge.id).padStart(6, '0')}`,
    pageWidth - margin,
    17.5,
    { align: 'right' },
  );

  doc.setFontSize(8);
  doc.setTextColor(226, 232, 240);
  doc.text(
    doc.splitTextToSize(charge.description, contentWidth)[0] || charge.description,
    margin,
    29,
  );

  let y = 42;

  // Cartões resumo
  const st = charge.effectiveStatus || charge.status;
  const stLabel =
    st === 'received' || st === 'confirmed'
      ? 'Pago / Recebido'
      : st === 'overdue'
        ? 'Em Atraso'
        : st === 'cancelled'
          ? 'Cancelada'
          : 'Aguardando Pagamento';
  const stColor = getStatusColors(st);
  const cw = (contentWidth - 6) / 3;

  const cards = [
    {
      l: 'VALOR DO DOCUMENTO',
      v: formatCurrencyBRL(
        isPaidCharge && charge.paidAmountCents > 0 ? charge.paidAmountCents : charge.amountCents,
      ),
      sub: isPaidCharge && charge.paidAt
        ? `Pago em ${formatDateBR(charge.paidAt.slice(0, 10))}`
        : 'Pagamento via Pix',
      bg: SLATE_50,
      bd: SLATE_200,
      fg: SLATE_900,
    },
    {
      l: 'DATA DE VENCIMENTO',
      v: formatDateBR(charge.dueDate),
      sub: charge.referenceMonth ? `Competência ${charge.referenceMonth}` : `Emitida em ${formatDateBR(charge.issueDate)}`,
      bg: SLATE_50,
      bd: SLATE_200,
      fg: SLATE_900,
    },
    {
      l: 'SITUAÇÃO',
      v: stLabel,
      sub: 'Emissão Direta Imobiliária',
      bg: stColor.bg,
      bd: stColor.border,
      fg: stColor.fg,
    },
  ];

  cards.forEach((c, idx) => {
    const cx = margin + idx * (cw + 3);
    doc.setFillColor(...c.bg);
    doc.setDrawColor(...c.bd);
    doc.roundedRect(cx, y, cw, 19, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...SLATE_600);
    doc.text(c.l, cx + 3.5, y + 5.2);
    doc.setFontSize(10.5);
    doc.setTextColor(...c.fg);
    doc.text(c.v, cx + 3.5, y + 11.8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...SLATE_600);
    doc.text(c.sub, cx + 3.5, y + 16.5);
  });

  y += 26;

  // Dados do pagador e contrato
  doc.setFillColor(...accent);
  doc.rect(margin, y, 2.2, 4.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...SLATE_900);
  doc.text('DADOS DO PAGADOR E CONTRATO', margin + 4.5, y + 3.6);
  doc.setDrawColor(...SLATE_200);
  doc.line(margin, y + 6, pageWidth - margin, y + 6);
  y += 10;

  const infoRows = [
    ['Pagador / Inquilino', charge.payerName || '—', 'CPF / CNPJ', formatDocument(charge.payerDocument)],
    [
      'Contrato',
      charge.contractCode || 'Cobrança Avulsa',
      'Imóvel',
      charge.propertyCode ? `${charge.propertyCode} · ${charge.propertyTitle || ''}` : '—',
    ],
    [
      'Multa por Atraso',
      `${charge.finePercent || '2.00'}% após vencimento`,
      'Juros ao Dia',
      `${charge.interestPercent || '0.033'}% ao dia`,
    ],
  ];

  infoRows.forEach((row) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...SLATE_600);
    doc.text(row[0].toUpperCase(), margin, y);
    doc.text(row[2].toUpperCase(), margin + contentWidth / 2 + 3, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(...SLATE_900);
    doc.text(row[1], margin, y + 4.3);
    doc.text(row[3], margin + contentWidth / 2 + 3, y + 4.3);
    y += 11;
  });

  y += 3;

  // Bloco de pagamento (Pix / Conta recebedora)
  doc.setFillColor(...accent);
  doc.rect(margin, y, 2.2, 4.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...SLATE_900);
  doc.text(
    isPaidCharge ? 'CONFIRMAÇÃO DE PAGAMENTO PIX' : 'INSTRUÇÕES PARA PAGAMENTO VIA PIX',
    margin + 4.5,
    y + 3.6,
  );
  doc.setDrawColor(...SLATE_200);
  doc.line(margin, y + 6, pageWidth - margin, y + 6);
  y += 10;

  if (charge.pixQrCodeBase64 || charge.pixCopyPaste) {
    const startPixY = y;
    const hasQr = Boolean(charge.pixQrCodeBase64);
    const boxH = hasQr ? 38 : 22;
    doc.setFillColor(...SLATE_50);
    doc.setDrawColor(...SLATE_200);
    doc.roundedRect(margin, startPixY, contentWidth, boxH, 2, 2, 'FD');

    if (hasQr && charge.pixQrCodeBase64) {
      try {
        doc.addImage(
          `data:image/png;base64,${charge.pixQrCodeBase64}`,
          'PNG',
          margin + 3,
          startPixY + 3,
          32,
          32,
        );
      } catch {
        // ignore invalid base64
      }
    }

    const pixX = hasQr ? margin + 39 : margin + 3.5;
    const pixMaxW = contentWidth - (hasQr ? 42 : 7);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...SLATE_900);
    doc.text('PAGAMENTO VIA PIX', pixX, startPixY + 6.5);

    if (charge.pixCopyPaste) {
      doc.setFont('courier', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(...SLATE_600);
      const pixLines = doc.splitTextToSize(charge.pixCopyPaste, pixMaxW).slice(0, 4);
      doc.text(pixLines, pixX, startPixY + 12);
    }

    y = startPixY + boxH + 5;
  }

  const rec = agency?.receivingAccount;
  if (rec && (rec.pixKey || rec.bankName || rec.bankAccount)) {
    doc.setFillColor(239, 246, 255);
    doc.setDrawColor(191, 219, 254);
    const linesCount =
      (rec.pixKey ? 1 : 0) + (rec.bankName || rec.bankAccount ? 1 : 0) + (rec.accountHolder ? 1 : 0);
    const boxH = 12 + linesCount * 5.2;
    doc.roundedRect(margin, y, contentWidth, boxH, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...BLUE);
    doc.text('DADOS BANCÁRIOS / PIX DA IMOBILIÁRIA', margin + 3.5, y + 6);

    let ly = y + 11.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(...SLATE_900);

    if (rec.pixKey) {
      doc.text(`Chave Pix (${rec.pixKeyType || 'Chave'}): ${rec.pixKey}`, margin + 3.5, ly);
      ly += 5.2;
    }
    if (rec.bankName || rec.bankAccount) {
      doc.text(
        `Banco: ${rec.bankName || '—'} · Ag. ${rec.bankBranch || '—'} · Conta ${rec.bankAccount || '—'}`,
        margin + 3.5,
        ly,
      );
      ly += 5.2;
    }
    if (rec.accountHolder) {
      doc.text(
        `Favorecido: ${rec.accountHolder}${rec.accountDocument ? ` (${formatDocument(rec.accountDocument)})` : ''}`,
        margin + 3.5,
        ly,
      );
    }
    y += boxH + 6;
  }

  if (charge.splitBreakdownJson) {
    const sp = charge.splitBreakdownJson;
    doc.setFillColor(...accent);
    doc.rect(margin, y, 2.2, 4.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...SLATE_900);
    doc.text('COMPOSIÇÃO DO VALOR', margin + 4.5, y + 3.6);
    doc.setDrawColor(...SLATE_200);
    doc.line(margin, y + 6, pageWidth - margin, y + 6);
    y += 10;

    const compItems = [
      { l: 'Aluguel Base', v: formatCurrencyBRL(sp.rentCents) },
      { l: 'Condomínio / IPTU', v: formatCurrencyBRL(sp.condoFeeCents + sp.iptuCents) },
      { l: 'Total da Fatura', v: formatCurrencyBRL(charge.amountCents) },
    ];
    const ccw = (contentWidth - 6) / 3;
    compItems.forEach((item, idx) => {
      const cx = margin + idx * (ccw + 3);
      doc.setFillColor(...SLATE_50);
      doc.setDrawColor(...SLATE_200);
      doc.roundedRect(cx, y, ccw, 13, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(...SLATE_600);
      doc.text(item.l.toUpperCase(), cx + 3, y + 4.5);
      doc.setFontSize(9.2);
      doc.setTextColor(...SLATE_900);
      doc.text(item.v, cx + 3, y + 10);
    });
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(...SLATE_600);
  doc.text(
    `${agencyName} · Documento emitido em ${formatDateTimeBR(new Date().toISOString())}`,
    margin,
    pageHeight - 8,
  );

  const safeCode = (charge.contractCode || `COB_${charge.id}`).replace(/[^A-Za-z0-9_-]/g, '_');
  doc.save(`Fatura_${safeCode}_${charge.dueDate}.pdf`);
}

export function generateManagementReportPdf(
  agencyName: string,
  overview: ReportsOverviewPayload,
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageWidth, 26, 'F');
  doc.setFillColor(...BLUE);
  doc.rect(0, 26, pageWidth, 1.2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...WHITE);
  doc.text(`${agencyName} — Relatório Gerencial Executivo`, margin, 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Período: ${formatDateBR(overview.fromDate)} a ${formatDateBR(overview.toDate)} · Emitido em ${formatDateTimeBR(new Date().toISOString())}`,
    margin,
    19,
  );

  let y = 34;

  // DRE Cards
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...SLATE_900);
  doc.text('1. RESUMO FINANCEIRO DO PERÍODO (DRE)', margin, y);
  y += 4;

  const dreCards = [
    { l: 'Receitas Liquidadas', v: formatCurrencyBRL(overview.dre.receivedCents), c: EMERALD_700 },
    { l: 'Despesas Pagas', v: formatCurrencyBRL(overview.dre.paidExpensesCents), c: SLATE_900 },
    { l: 'Resultado Líquido', v: formatCurrencyBRL(overview.dre.netResultCents), c: BLUE },
    { l: 'Inadimplência', v: `${overview.dre.delinquencyRate}%`, c: ROSE_700 },
  ];
  const cw = (contentWidth - 9) / 4;
  dreCards.forEach((c, idx) => {
    const cx = margin + idx * (cw + 3);
    doc.setFillColor(...SLATE_50);
    doc.setDrawColor(...SLATE_200);
    doc.roundedRect(cx, y, cw, 15, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(...SLATE_600);
    doc.text(c.l.toUpperCase(), cx + 3, y + 5);
    doc.setFontSize(10);
    doc.setTextColor(...c.c);
    doc.text(c.v, cx + 3, y + 11.2);
  });
  y += 22;

  // Repasse por proprietário
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...SLATE_900);
  doc.text('2. RECEBIMENTOS E REPASSES POR PROPRIETÁRIO', margin, y);
  y += 5;

  doc.setFillColor(...NAVY);
  doc.rect(margin, y, contentWidth, 7, 'F');
  doc.setFontSize(7);
  doc.setTextColor(...WHITE);
  doc.text('PROPRIETÁRIO', margin + 2, y + 4.8);
  doc.text('IMÓVEIS', margin + 75, y + 4.8);
  doc.text('RECEBIDO BRUTO', margin + 105, y + 4.8);
  doc.text('TAXA ADM', margin + 140, y + 4.8);
  doc.text('REPASSE PEND.', pageWidth - margin - 2, y + 4.8, { align: 'right' });
  y += 7;

  overview.byOwner.slice(0, 12).forEach((o, i) => {
    if (y > pageHeight - 30) {
      doc.addPage();
      y = 20;
    }
    if (i % 2 === 1) {
      doc.setFillColor(...SLATE_50);
      doc.rect(margin, y, contentWidth, 6.8, 'F');
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...SLATE_900);
    doc.text(doc.splitTextToSize(o.ownerName, 68)[0] || o.ownerName, margin + 2, y + 4.6);
    doc.text(String(o.propertiesCount), margin + 75, y + 4.6);
    doc.text(formatCurrencyBRL(o.grossReceivedCents), margin + 105, y + 4.6);
    doc.text(formatCurrencyBRL(o.adminFeeCents), margin + 140, y + 4.6);
    doc.text(formatCurrencyBRL(o.payoutPendingCents), pageWidth - margin - 2, y + 4.6, {
      align: 'right',
    });
    y += 6.8;
  });

  y += 8;
  if (y > pageHeight - 40) {
    doc.addPage();
    y = 20;
  }

  // Inadimplência
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...SLATE_900);
  doc.text(`3. TÍTULOS EM ATRASO (${overview.delinquency.length})`, margin, y);
  y += 5;

  if (overview.delinquency.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...EMERALD_700);
    doc.text('Nenhum título vencido em aberto nesta data.', margin, y + 3);
  } else {
    doc.setFillColor(...NAVY);
    doc.rect(margin, y, contentWidth, 7, 'F');
    doc.setFontSize(7);
    doc.setTextColor(...WHITE);
    doc.text('CLIENTE / INQUILINO', margin + 2, y + 4.8);
    doc.text('CONTRATO', margin + 72, y + 4.8);
    doc.text('VENCIMENTO', margin + 110, y + 4.8);
    doc.text('ATRASO', margin + 142, y + 4.8);
    doc.text('VALOR', pageWidth - margin - 2, y + 4.8, { align: 'right' });
    y += 7;

    overview.delinquency.slice(0, 15).forEach((d, i) => {
      if (y > pageHeight - 20) {
        doc.addPage();
        y = 20;
      }
      if (i % 2 === 1) {
        doc.setFillColor(...SLATE_50);
        doc.rect(margin, y, contentWidth, 6.8, 'F');
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(...SLATE_900);
      doc.text(doc.splitTextToSize(d.clientName, 66)[0] || d.clientName, margin + 2, y + 4.6);
      doc.text(d.contractCode || 'Avulso', margin + 72, y + 4.6);
      doc.text(formatDateBR(d.dueDate), margin + 110, y + 4.6);
      doc.setTextColor(...ROSE_700);
      doc.text(`${d.daysOverdue}d`, margin + 142, y + 4.6);
      doc.text(formatCurrencyBRL(d.amountCents), pageWidth - margin - 2, y + 4.6, { align: 'right' });
      y += 6.8;
    });
  }

  doc.save(`Relatorio_Gerencial_${overview.fromDate}_${overview.toDate}.pdf`);
}
