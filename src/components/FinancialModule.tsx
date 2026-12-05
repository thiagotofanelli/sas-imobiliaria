import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  Eye,
  FileDown,
  FileSignature,
  FileText,
  Landmark,
  MessageCircle,
  Plus,
  QrCode,
  Search,
  Tags,
  Trash2,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { generateChargePdf, generateStatementPdf, generateTransactionPdf } from '../lib/financialPdf';
import {
  COMMISSION_STATUS_META,
  COMMISSION_TYPE_LABELS,
  CONTRACT_STATUS_META,
  FINANCIAL_STATUS_META,
  formatCentsForInput,
  formatCurrencyBRL,
  formatDateBR,
  formatDateTimeBR,
  formatDocument,
  parseCurrencyToCents,
} from '../lib/formatters';
import {
  ContractRecord,
  FinancialCategoryRecord,
  FinancialTransactionDetails,
  FinancialTransactionRecord,
  PersonRecord,
  PropertyRecord,
} from '../types/erp';

interface SummaryPayload {
  totals: {
    totalReceivedCents: number;
    totalReceivablePendingCents: number;
    totalReceivableOverdueCents: number;
    totalPaidExpenseCents: number;
    totalPayablePendingCents: number;
    totalPayableOverdueCents: number;
    netBalanceCents: number;
    projectedBalanceCents: number;
  };
  monthlyCashFlow: {
    month: string;
    incomeCents: number;
    expenseCents: number;
    expectedIncomeCents: number;
  }[];
}

interface FinancialModuleProps {
  initialView?: 'overview' | 'receivables';
  createSignal?: number;
}

export function FinancialModule({
  initialView = 'overview',
  createSignal = 0,
}: FinancialModuleProps) {
  const { activeAgency, apiFetch, getAccessToken, can } = useAuth();
  const { notify } = useToast();

  const [typeFilter, setTypeFilter] = useState<string>(
    initialView === 'receivables' ? 'receivable' : '',
  );
  const [statusFilter, setStatusFilter] = useState('unpaid');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [ownerFilter, setOwnerFilter] = useState('');
  const [propertyFilter, setPropertyFilter] = useState('');
  const [contractFilter, setContractFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<FinancialTransactionRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [counts, setCounts] = useState({ all: 0, unpaid: 0, paid: 0, cancelled: 0 });
  const [summary, setSummary] = useState<SummaryPayload | null>(null);
  const [categories, setCategories] = useState<FinancialCategoryRecord[]>([]);
  const [owners, setOwners] = useState<PersonRecord[]>([]);
  const [propertiesList, setPropertiesList] = useState<PropertyRecord[]>([]);
  const [contractsStatusList, setContractsStatusList] = useState<
    Array<{
      id: number;
      code: string;
      type: 'rent' | 'sale';
      status: string;
      dueDay: number;
      startDate: string;
      billingPaymentMethod: 'PIX';
      totalCents: number;
      targetMonth: string;
      hasTargetMonthTx: boolean;
      hasAnyTx: boolean;
      propertyCode: string | null;
      propertyTitle: string | null;
      clientName: string | null;
    }>
  >([]);
  const [generatingContractId, setGeneratingContractId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<FinancialTransactionRecord | null>(null);
  const [settlingTx, setSettlingTx] = useState<FinancialTransactionRecord | null>(null);
  const [detailTx, setDetailTx] = useState<FinancialTransactionRecord | null>(null);
  const [downloadingPdfId, setDownloadingPdfId] = useState<number | null>(null);
  const [generatingChargeTxId, setGeneratingChargeTxId] = useState<number | null>(null);
  const [categoriesOpen, setCategoriesOpen] = useState(false);

  const canWrite = can('financial_write');
  const canSettle = can('financial_settle');
  const canEmitCharge = can('charges_emit');

  useEffect(() => {
    setTypeFilter(initialView === 'receivables' ? 'receivable' : '');
    setPage(1);
  }, [initialView]);

  useEffect(() => {
    if (createSignal > 0) {
      setEditing(null);
      setFormOpen(true);
    }
  }, [createSignal]);

  const loadAuxData = useCallback(async () => {
    if (!activeAgency) return;
    try {
      const [catRes, ownerRes, propRes, ctrRes] = await Promise.all([
        apiFetch<{ items: FinancialCategoryRecord[] }>('/api/financial/categories'),
        apiFetch<{ items: PersonRecord[] }>('/api/people?role=owner&limit=100'),
        apiFetch<{ items: PropertyRecord[] }>('/api/properties?limit=100'),
        apiFetch<{ items: any[] }>('/api/financial/contracts-status').catch(() => ({ items: [] })),
      ]);
      setCategories(catRes.items);
      setOwners(ownerRes.items);
      setPropertiesList(propRes.items);
      setContractsStatusList(ctrRes.items || []);
    } catch {
      // ignore
    }
  }, [activeAgency, apiFetch]);

  useEffect(() => {
    loadAuxData();
  }, [loadAuxData]);

  const buildParams = useCallback(
    (includePagination: boolean) => {
      const params = new URLSearchParams();
      if (includePagination) {
        params.set('page', String(page));
        params.set('limit', '20');
      }
      if (typeFilter) params.set('type', typeFilter);
      if (statusFilter) params.set('status', statusFilter);
      if (categoryFilter) params.set('categoryId', categoryFilter);
      if (ownerFilter) params.set('ownerPersonId', ownerFilter);
      if (propertyFilter) params.set('propertyId', propertyFilter);
      if (contractFilter) params.set('contractId', contractFilter);
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);
      if (search.trim()) params.set('search', search.trim());
      return params;
    },
    [
      categoryFilter,
      contractFilter,
      fromDate,
      ownerFilter,
      page,
      propertyFilter,
      search,
      statusFilter,
      toDate,
      typeFilter,
    ],
  );

  const loadFinancialData = useCallback(async () => {
    if (!activeAgency) return;
    setLoading(true);
    try {
      const txParams = buildParams(true);
      const sumParams = buildParams(false);
      const [txRes, sumRes] = await Promise.all([
        apiFetch<{
          items: FinancialTransactionRecord[];
          total: number;
          totalPages: number;
          counts?: { all: number; unpaid: number; paid: number; cancelled: number };
        }>(`/api/financial/transactions?${txParams.toString()}`),
        apiFetch<SummaryPayload>(`/api/financial/summary?${sumParams.toString()}`),
      ]);
      setItems(txRes.items);
      setTotal(txRes.total);
      setTotalPages(txRes.totalPages);
      if (txRes.counts) setCounts(txRes.counts);
      setSummary(sumRes);
    } catch (err: any) {
      notify(err.message || 'Falha ao carregar dados financeiros.', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeAgency, apiFetch, buildParams, notify]);

  useEffect(() => {
    const timer = window.setTimeout(() => loadFinancialData(), 180);
    return () => window.clearTimeout(timer);
  }, [loadFinancialData]);

  const handleExportCsv = async () => {
    const token = await getAccessToken();
    if (!token || !activeAgency) return;
    setExporting(true);
    try {
      const params = buildParams(false);
      const res = await fetch(`/api/financial/export?${params.toString()}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Agency-Id': String(activeAgency.id),
        },
      });
      if (!res.ok) throw new Error('Falha ao exportar planilha financeira.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `financeiro-${initialView}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify('Planilha CSV exportada com sucesso.', 'success');
    } catch (err: any) {
      notify(err.message || 'Erro ao exportar CSV.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleDelete = async (tx: FinancialTransactionRecord) => {
    try {
      await apiFetch(`/api/financial/transactions/${tx.id}`, { method: 'DELETE' });
      notify('Lançamento excluído.', 'success');
      loadFinancialData();
    } catch (err: any) {
      notify(err.message || 'Falha ao excluir lançamento.', 'error');
    }
  };

  const handleGenerateFromContract = async (contractId: number, referenceMonth?: string) => {
    setGeneratingContractId(contractId);
    try {
      await apiFetch('/api/financial/generate-from-contract', {
        method: 'POST',
        body: JSON.stringify({ contractId, referenceMonth }),
      });
      notify('Lançamento financeiro do contrato gerado com sucesso.', 'success');
      await Promise.all([loadFinancialData(), loadAuxData()]);
    } catch (err: any) {
      notify(err.message || 'Falha ao gerar lançamento do contrato.', 'error');
    } finally {
      setGeneratingContractId(null);
    }
  };

  const handleQuickDownloadPdf = async (tx: FinancialTransactionRecord) => {
    setDownloadingPdfId(tx.id);
    try {
      const details = await apiFetch<FinancialTransactionDetails>(
        `/api/financial/transactions/${tx.id}/details`,
      );
      generateTransactionPdf(details);
      notify('PDF completo do lançamento gerado.', 'success');
    } catch (err: any) {
      notify(err.message || 'Falha ao gerar PDF do lançamento.', 'error');
    } finally {
      setDownloadingPdfId(null);
    }
  };

  const handleGenerateChargeFromTx = async (tx: FinancialTransactionRecord) => {
    setGeneratingChargeTxId(tx.id);
    try {
      const res = await apiFetch<{ charge: any }>(`/api/charges/from-transaction/${tx.id}`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      notify('Cobrança Pix / Fatura gerada! Baixando PDF...', 'success');
      if (res.charge && activeAgency) {
        generateChargePdf(res.charge, activeAgency);
      }
      loadFinancialData();
    } catch (err: any) {
      notify(err.message || 'Falha ao gerar cobrança deste lançamento.', 'error');
    } finally {
      setGeneratingChargeTxId(null);
    }
  };

  const handleDownloadStatementPdf = () => {
    if (!activeAgency) return;
    const viewLabel =
      initialView === 'receivables' ? 'Contas a Receber' : 'Extrato Financeiro Geral';
    generateStatementPdf({
      agencyName: activeAgency.name,
      title: viewLabel,
      items,
      totals: summary?.totals || null,
    });
    notify('Relatório PDF gerado com sucesso.', 'success');
  };

  const totals = summary?.totals;
  const maxChartCents = Math.max(
    100000,
    ...(summary?.monthlyCashFlow || []).flatMap((m) => [m.incomeCents, m.expenseCents]),
  );

  return (
    <div className="space-y-5">
      {/* Indicadores Financeiros */}
      {totals && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {true && (
            <>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">Receitas Liquidadas</div>
                <div className="font-mono text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                  {formatCurrencyBRL(totals.totalReceivedCents)}
                </div>
                <div className="text-[11px] text-slate-400 mt-1">Entradas confirmadas</div>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  A Receber (Pendente / Vencido)
                </div>
                <div className="font-mono text-xl font-semibold tabular-nums text-amber-700 dark:text-amber-400 mt-1">
                  {formatCurrencyBRL(
                    totals.totalReceivablePendingCents + totals.totalReceivableOverdueCents,
                  )}
                </div>
                <div className="text-[11px] text-rose-600 dark:text-rose-400 mt-1 font-mono">
                  Vencido: {formatCurrencyBRL(totals.totalReceivableOverdueCents)}
                </div>
              </div>
            </>
          )}

          {initialView !== 'receivables' && (
            <>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Despesas e Repasses Pagos
                </div>
                <div className="font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1">
                  {formatCurrencyBRL(totals.totalPaidExpenseCents)}
                </div>
                <div className="text-[11px] text-slate-400 mt-1">Saídas quitadas</div>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  A Pagar (Pendente / Vencido)
                </div>
                <div className="font-mono text-xl font-semibold tabular-nums text-rose-700 dark:text-rose-400 mt-1">
                  {formatCurrencyBRL(
                    totals.totalPayablePendingCents + totals.totalPayableOverdueCents,
                  )}
                </div>
                <div className="text-[11px] text-slate-400 mt-1 font-mono">
                  {initialView === 'overview'
                    ? `Saldo realizado: ${formatCurrencyBRL(totals.netBalanceCents)}`
                    : `Vencido: ${formatCurrencyBRL(totals.totalPayableOverdueCents)}`}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Fluxo de Caixa Mensal (somente na visão geral do Financeiro) */}
      {initialView === 'overview' && summary && summary.monthlyCashFlow.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="font-display text-sm font-semibold">Fluxo de Caixa Realizado por Mês</h3>
              <p className="text-xs text-slate-500">
                Receitas liquidadas versus despesas e repasses do período filtrado
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-600" /> Entradas
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-slate-400 dark:bg-slate-600" /> Saídas
              </span>
            </div>
          </div>
          <div className="h-44 flex items-end gap-3 overflow-x-auto pt-2">
            {summary.monthlyCashFlow.slice(-12).map((m) => {
              const inH = Math.max(4, Math.round((m.incomeCents / maxChartCents) * 100));
              const outH = Math.max(4, Math.round((m.expenseCents / maxChartCents) * 100));
              return (
                <div key={m.month} className="flex-1 min-w-[44px] flex flex-col items-center gap-2 h-full justify-end">
                  <div className="w-full h-full flex items-end justify-center gap-1">
                    <div
                      title={`Entradas: ${formatCurrencyBRL(m.incomeCents)}`}
                      style={{ height: `${inH}%` }}
                      className="w-4 rounded-t-sm bg-emerald-600 dark:bg-emerald-500"
                    />
                    <div
                      title={`Saídas: ${formatCurrencyBRL(m.expenseCents)}`}
                      style={{ height: `${outH}%` }}
                      className="w-4 rounded-t-sm bg-slate-300 dark:bg-slate-700"
                    />
                  </div>
                  <span className="text-[11px] font-mono text-slate-500">{m.month}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Barra de Filtros e Exportação */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Buscar descrição ou observações..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {initialView === 'overview' && (
              <select
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-medium"
              >
                <option value="">Receitas e Despesas</option>
                <option value="receivable">A Receber</option>
                <option value="payable">A Pagar</option>
              </select>
            )}

            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-medium"
            >
              <option value="unpaid">Não Pagas (Abertas + Vencidas)</option>
              <option value="pending">Somente Pendente</option>
              <option value="overdue">Somente Vencido</option>
              <option value="paid">Pagas / Quitadas</option>
              <option value="cancelled">Canceladas</option>
              <option value="">Todos os status</option>
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-medium"
            >
              <option value="">Todas as categorias</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {canSettle && (
              <button
                type="button"
                onClick={() => setCategoriesOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Tags className="h-3.5 w-3.5" /> Categorias
              </button>
            )}
            <button
              type="button"
              disabled={exporting}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" /> Excel / CSV
            </button>
            <button
              type="button"
              onClick={handleDownloadStatementPdf}
              disabled={items.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
            >
              <FileDown className="h-3.5 w-3.5" /> PDF
            </button>
            {canWrite && (
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-4 py-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-4 w-4" />{' '}
                {initialView === 'receivables' ? 'Novo Recebível' : 'Novo Lançamento'}
              </button>
            )}
          </div>
        </div>

        {/* Filtros avançados por proprietário, imóvel e período */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <select
            value={ownerFilter}
            onChange={(e) => {
              setOwnerFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
          >
            <option value="">Todos os proprietários</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.fullName}
              </option>
            ))}
          </select>

          <select
            value={propertyFilter}
            onChange={(e) => {
              setPropertyFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
          >
            <option value="">Todos os imóveis</option>
            {propertiesList.map((p) => (
              <option key={p.id} value={p.id}>
                {p.internalCode} — {p.title}
              </option>
            ))}
          </select>

          <select
            value={contractFilter}
            onChange={(e) => {
              setContractFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
          >
            <option value="">Todos os contratos</option>
            {contractsStatusList.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.clientName || c.propertyCode || 'Contrato'}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5">
            <span className="text-slate-500">De:</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono"
            />
            <span className="text-slate-500">Até:</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono"
            />
          </div>

          {(ownerFilter ||
            propertyFilter ||
            contractFilter ||
            fromDate ||
            toDate ||
            categoryFilter ||
            statusFilter) && (
            <button
              type="button"
              onClick={() => {
                setOwnerFilter('');
                setPropertyFilter('');
                setContractFilter('');
                setFromDate('');
                setToDate('');
                setCategoryFilter('');
                setStatusFilter('');
                setPage(1);
              }}
              className="text-blue-600 hover:underline cursor-pointer"
            >
              Limpar filtros
            </button>
          )}
        </div>
      </div>

      {/* Contratos cadastrados sem lançamento na competência atual */}
      {contractsStatusList.some((c) => !c.hasTargetMonthTx) && (
          <div className="rounded-xl border border-blue-200 dark:border-blue-900/70 bg-blue-50/60 dark:bg-blue-950/20 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileSignature className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                    Contratos cadastrados prontos para lançamento financeiro (
                    {contractsStatusList.filter((c) => !c.hasTargetMonthTx).length})
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Contratos ativos geram parcela automaticamente na ativação; contratos em
                    preparação ou cadastrados antes também podem ser lançados aqui com 1 clique.
                  </p>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {contractsStatusList
                .filter((c) => !c.hasTargetMonthTx)
                .map((c) => {
                  const stMeta = CONTRACT_STATUS_META[c.status as keyof typeof CONTRACT_STATUS_META];
                  return (
                    <div
                      key={c.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                            {c.code}
                          </span>
                          {stMeta && (
                            <span
                              className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-medium ${stMeta.className}`}
                            >
                              {stMeta.label}
                            </span>
                          )}
                        </div>
                        <div className="font-medium text-slate-900 dark:text-white truncate mt-0.5">
                          {c.clientName || 'Cliente'} · {c.propertyCode || 'Imóvel'}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          Comp. {c.targetMonth} · {formatCurrencyBRL(c.totalCents)}
                        </div>
                      </div>
                      {canWrite && (
                        <button
                          type="button"
                          disabled={generatingContractId === c.id}
                          onClick={() => handleGenerateFromContract(c.id, c.targetMonth)}
                          className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white px-3 py-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {generatingContractId === c.id ? 'Gerando...' : 'Lançar no Financeiro'}
                        </button>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        )}

      {/* Abas de Separação: Não Pagas vs Pagas */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900 p-1">
          {[
            {
              key: 'unpaid',
              label: 'Não Pagas',
              count: counts.unpaid,
              activeCls: 'bg-white dark:bg-slate-800 text-amber-700 dark:text-amber-300 shadow-xs',
              badgeCls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
            },
            {
              key: 'paid',
              label: 'Pagas',
              count: counts.paid,
              activeCls: 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 shadow-xs',
              badgeCls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
            },
            {
              key: 'cancelled',
              label: 'Canceladas',
              count: counts.cancelled,
              activeCls: 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 shadow-xs',
              badgeCls: 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
            },
            {
              key: '',
              label: 'Todas',
              count: counts.all,
              activeCls: 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-300 shadow-xs',
              badgeCls: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300',
            },
          ].map((t) => {
            const isActive =
              statusFilter === t.key ||
              (t.key === 'unpaid' && (statusFilter === 'pending' || statusFilter === 'overdue'));
            return (
              <button
                key={t.key || 'all'}
                type="button"
                onClick={() => {
                  setStatusFilter(t.key);
                  setPage(1);
                }}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  isActive
                    ? t.activeCls
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span>{t.label}</span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-mono tabular-nums ${
                    isActive
                      ? t.badgeCls
                      : 'bg-slate-200/60 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tabela de Lançamentos */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-11 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="py-14 px-6 text-center">
            <Wallet className="h-9 w-9 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
              Nenhum lançamento financeiro encontrado
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mb-5">
              Registre receitas, aluguéis, despesas operacionais e repasses ou gere cobranças Pix
              diretamente pelo sistema.
            </p>
            {canWrite && (
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-4 py-2 cursor-pointer"
              >
                <Plus className="h-4 w-4" /> Registrar Primeiro Lançamento
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-slate-500">
                  <th className="py-3 px-4 text-left font-medium">Vencimento</th>
                  <th className="py-3 px-4 text-left font-medium">Descrição e Categoria</th>
                  <th className="py-3 px-4 text-left font-medium">Pessoa / Imóvel</th>
                  <th className="py-3 px-4 text-left font-medium">Status</th>
                  <th className="py-3 px-4 text-right font-medium">Valor</th>
                  <th className="py-3 px-4 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((tx) => {
                  const meta = FINANCIAL_STATUS_META[tx.effectiveStatus];
                  const isReceivable = tx.type === 'receivable';
                  return (
                    <tr
                      key={tx.id}
                      onClick={() => setDetailTx(tx)}
                      className="group hover:bg-slate-50/90 dark:hover:bg-slate-800/50 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                        <div>{formatDateBR(tx.dueDate)}</div>
                        <div className="text-[10px] font-sans text-slate-400">
                          {isReceivable ? 'Receber' : 'Pagar'}
                          {tx.chargeId && ' · Cobrança Pix'}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-white group-hover:text-blue-600">
                          {tx.description}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {tx.categoryName || 'Sem categoria'}
                          {tx.contractCode && ` · Contrato ${tx.contractCode}`}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[11px]">
                        <div className="font-medium text-slate-700 dark:text-slate-200">
                          {tx.personName || '—'}
                        </div>
                        <div className="text-slate-500">
                          {tx.propertyCode ? `${tx.propertyCode} · ${tx.propertyTitle}` : 'Lançamento geral'}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium ${meta?.className}`}
                        >
                          {meta?.label}
                        </span>
                        {tx.paidAt && (
                          <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                            Pago em {formatDateTimeBR(tx.paidAt)}
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                          isReceivable
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {isReceivable ? '+' : '-'} {formatCurrencyBRL(tx.amountCents)}
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailTx(tx)}
                            title="Abrir demonstrativo completo"
                            className="p-1.5 rounded-md text-slate-500 hover:text-blue-600 cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={downloadingPdfId === tx.id}
                            onClick={() => handleQuickDownloadPdf(tx)}
                            title="Baixar PDF completo"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 cursor-pointer disabled:opacity-50"
                          >
                            <FileDown className="h-3 w-3" />
                            {downloadingPdfId === tx.id ? '...' : 'PDF'}
                          </button>
                          {canEmitCharge &&
                            isReceivable &&
                            !tx.chargeId &&
                            (tx.effectiveStatus === 'pending' ||
                              tx.effectiveStatus === 'overdue') && (
                              <button
                                type="button"
                                disabled={generatingChargeTxId === tx.id}
                                onClick={() => handleGenerateChargeFromTx(tx)}
                                title="Gerar Pix QR Code / Fatura em 1 clique"
                                className="inline-flex items-center gap-1 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 px-2 py-1 text-[11px] font-medium hover:bg-blue-100 cursor-pointer disabled:opacity-50"
                              >
                                <QrCode className="h-3 w-3" />
                                {generatingChargeTxId === tx.id ? '...' : 'Gerar Pix'}
                              </button>
                            )}
                          {canSettle &&
                            (tx.effectiveStatus === 'pending' ||
                              tx.effectiveStatus === 'overdue') && (
                              <button
                                type="button"
                                onClick={() => setSettlingTx(tx)}
                                title="Dar baixa / Confirmar pagamento"
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                              >
                                <CheckCircle2 className="h-3 w-3" /> Baixar
                              </button>
                            )}
                          {canSettle && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditing(tx);
                                setFormOpen(true);
                              }}
                              title="Editar"
                              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {canSettle && (
                            <button
                              type="button"
                              onClick={() => handleDelete(tx)}
                              title="Excluir"
                              className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {total > 0 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500">
            <span className="tabular-nums">
              {total} lançamento(s) · Página {page} de {totalPages}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {formOpen && (
        <TransactionFormModal
          initial={editing}
          defaultType="receivable"
          categories={categories}
          onClose={() => setFormOpen(false)}
          onSaved={() => {
            setFormOpen(false);
            loadFinancialData();
            loadAuxData();
          }}
        />
      )}

      {settlingTx && (
        <SettleTransactionModal
          tx={settlingTx}
          onClose={() => setSettlingTx(null)}
          onSaved={() => {
            setSettlingTx(null);
            loadFinancialData();
          }}
        />
      )}

      {detailTx && (
        <TransactionDetailModal
          tx={detailTx}
          canSettle={canSettle}
          onClose={() => setDetailTx(null)}
          onSettle={() => {
            const current = detailTx;
            setDetailTx(null);
            setSettlingTx(current);
          }}
          onEdit={() => {
            const current = detailTx;
            setDetailTx(null);
            setEditing(current);
            setFormOpen(true);
          }}
        />
      )}

      {categoriesOpen && (
        <CategoriesModal
          categories={categories}
          onClose={() => setCategoriesOpen(false)}
          onChanged={loadAuxData}
        />
      )}
    </div>
  );
}

function TransactionFormModal({
  initial,
  defaultType,
  categories,
  onClose,
  onSaved,
}: {
  initial: FinancialTransactionRecord | null;
  defaultType: 'receivable' | 'payable';
  categories: FinancialCategoryRecord[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { activeAgency, apiFetch } = useAuth();
  const { notify } = useToast();

  const [peopleList, setPeopleList] = useState<PersonRecord[]>([]);
  const [propertiesList, setPropertiesList] = useState<PropertyRecord[]>([]);
  const [contractsList, setContractsList] = useState<ContractRecord[]>([]);

  const [type, setType] = useState<'receivable' | 'payable'>(initial?.type || defaultType);
  const [description, setDescription] = useState(initial?.description || '');
  const [categoryId, setCategoryId] = useState(initial?.categoryId ? String(initial.categoryId) : '');
  const [amount, setAmount] = useState(formatCentsForInput(initial?.amountCents));
  const [dueDate, setDueDate] = useState(initial?.dueDate || new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState(initial?.paymentMethod || 'PIX');
  const [personId, setPersonId] = useState(initial?.personId ? String(initial.personId) : '');
  const [propertyId, setPropertyId] = useState(initial?.propertyId ? String(initial.propertyId) : '');
  const [contractId, setContractId] = useState(initial?.contractId ? String(initial.contractId) : '');
  const [receivingAccountInfo, setReceivingAccountInfo] = useState(
    initial?.receivingAccountInfo || '',
  );
  const [notes, setNotes] = useState(initial?.notes || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      apiFetch<{ items: PersonRecord[] }>('/api/people?limit=100'),
      apiFetch<{ items: PropertyRecord[] }>('/api/properties?limit=100'),
      apiFetch<{ items: ContractRecord[] }>('/api/contracts?limit=100'),
    ])
      .then(([pe, pr, ct]) => {
        setPeopleList(pe.items);
        setPropertiesList(pr.items);
        setContractsList(ct.items);
      })
      .catch(() => {});
  }, [apiFetch]);

  const filteredCats = categories.filter((c) =>
    type === 'receivable' ? c.kind === 'income' : c.kind === 'expense',
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = parseCurrencyToCents(amount);
    if (amountCents <= 0) {
      notify('Informe um valor maior que zero.', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        type,
        description: description.trim(),
        categoryId: categoryId ? Number(categoryId) : null,
        amountCents,
        dueDate,
        paymentMethod: paymentMethod || null,
        personId: personId ? Number(personId) : null,
        propertyId: propertyId ? Number(propertyId) : null,
        contractId: contractId ? Number(contractId) : null,
        receivingAccountInfo:
          type === 'receivable' && receivingAccountInfo.trim()
            ? receivingAccountInfo.trim()
            : null,
        notes: notes || null,
      };
      if (initial) {
        await apiFetch(`/api/financial/transactions/${initial.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        notify('Lançamento atualizado.', 'success');
      } else {
        await apiFetch('/api/financial/transactions', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        notify('Lançamento cadastrado.', 'success');
      }
      onSaved();
    } catch (err: any) {
      notify(err.message || 'Erro ao salvar lançamento.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-base font-semibold">
            {initial ? 'Editar Lançamento Financeiro' : 'Novo Lançamento Financeiro'}
          </h3>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Natureza *</label>
              <select
                disabled={Boolean(initial)}
                value={type}
                onChange={(e) => {
                  setType(e.target.value as 'receivable' | 'payable');
                  setCategoryId('');
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
              >
                <option value="receivable">Conta a Receber</option>
                <option value="payable">Conta a Pagar</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Categoria Financeira</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">Selecionar categoria...</option>
                {filteredCats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Descrição *</label>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex.: Aluguel 12/2026 ou Manutenção elétrica Apt 204"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Valor (R$) *</label>
              <input
                type="text"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="1.500,00"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Vencimento *</label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Forma Prevista</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="PIX">Pix</option>
                <option value="TRANSFERENCIA">Transferência / TED</option>
                <option value="DINHEIRO">Dinheiro</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Pessoa / Favorecido</label>
              <select
                value={personId}
                onChange={(e) => setPersonId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">Sem vínculo</option>
                {peopleList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Imóvel</label>
              <select
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">Sem imóvel</option>
                {propertiesList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.internalCode} — {p.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Contrato</label>
              <select
                value={contractId}
                onChange={(e) => {
                  const val = e.target.value;
                  setContractId(val);
                  if (initial || !val) return;
                  const ctr = contractsList.find((c) => String(c.id) === val);
                  if (!ctr) return;
                  setType('receivable');
                  setPersonId(String(ctr.clientPersonId));
                  setPropertyId(String(ctr.propertyId));
                  setPaymentMethod('PIX');
                  const totalCents =
                    ctr.type === 'rent'
                      ? Number(ctr.monthlyRentCents || 0) +
                        Number(ctr.condoFeeCents || 0) +
                        Number(ctr.iptuCents || 0)
                      : Number(ctr.negotiatedValueCents || 0);
                  if (totalCents > 0) setAmount(formatCentsForInput(totalCents));
                  const nowMonth = new Date().toISOString().slice(0, 7);
                  if (ctr.type === 'rent') {
                    const safeDay = String(Math.min(28, Math.max(1, ctr.dueDay || 10))).padStart(2, '0');
                    const [yy, mm] = nowMonth.split('-');
                    setDueDate(`${nowMonth}-${safeDay}`);
                    setDescription(`Aluguel + encargos · Contrato ${ctr.code} (${mm}/${yy})`);
                  } else {
                    setDueDate(ctr.startDate || new Date().toISOString().slice(0, 10));
                    setDescription(`Venda de imóvel · Contrato ${ctr.code}`);
                  }
                  const kw = ctr.type === 'rent' ? 'alugu' : 'vend';
                  const matchCat =
                    categories.find(
                      (cat) => cat.kind === 'income' && cat.name.toLowerCase().includes(kw),
                    ) || categories.find((cat) => cat.kind === 'income');
                  if (matchCat) setCategoryId(String(matchCat.id));
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">Sem contrato</option>
                {contractsList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.clientName || 'Cliente'} ({c.propertyCode || 'Imóvel'})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {type === 'receivable' && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <QrCode className="h-3.5 w-3.5 text-blue-600" />
                  Pix / Conta de Recebimento
                </span>
                {activeAgency?.receivingAccount?.pixKey || activeAgency?.receivingAccount?.bankAccount ? (
                  <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                    Padrão configurado
                  </span>
                ) : (
                  <span className="text-[11px] text-amber-600 dark:text-amber-400">
                    Sem padrão nas configurações
                  </span>
                )}
              </div>
              {(activeAgency?.receivingAccount?.pixKey || activeAgency?.receivingAccount?.bankAccount) && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Padrão da imobiliária:{' '}
                  {[
                    activeAgency.receivingAccount.pixKey
                      ? `Pix ${activeAgency.receivingAccount.pixKey}`
                      : null,
                    activeAgency.receivingAccount.bankName
                      ? `${activeAgency.receivingAccount.bankName} (Ag. ${activeAgency.receivingAccount.bankBranch || '—'} · Cc. ${activeAgency.receivingAccount.bankAccount || '—'})`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Pix ou Conta específica para este lançamento (opcional — deixe em branco para usar o padrão)
                </label>
                <input
                  type="text"
                  value={receivingAccountInfo}
                  onChange={(e) => setReceivingAccountInfo(e.target.value)}
                  maxLength={400}
                  placeholder="Ex.: Chave Pix CNPJ 00.000.000/0001-00 ou Banco Itaú Ag 0001 Cc 12345-6"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-1">Observações</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 px-5 py-2 text-sm font-medium text-white cursor-pointer"
            >
              {saving ? 'Salvando...' : initial ? 'Salvar Alterações' : 'Criar Lançamento'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function SettleTransactionModal({
  tx,
  onClose,
  onSaved,
}: {
  tx: FinancialTransactionRecord;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const [paidAmount, setPaidAmount] = useState(formatCentsForInput(tx.amountCents));
  const [paidAt, setPaidAt] = useState(new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState(tx.paymentMethod || 'PIX');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{
        receiptDispatch?: { whatsappSent: boolean };
      }>(`/api/financial/transactions/${tx.id}/settle`, {
        method: 'POST',
        body: JSON.stringify({
          paidAmountCents: parseCurrencyToCents(paidAmount),
          paidAt,
          paymentMethod,
          notes: notes || undefined,
        }),
      });
      notify(
        res?.receiptDispatch?.whatsappSent
          ? 'Baixa registrada e comprovante enviado pelo WhatsApp!'
          : 'Baixa financeira registrada.',
        'success',
      );
      onSaved();
    } catch (err: any) {
      notify(err.message || 'Falha ao confirmar pagamento.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-base font-semibold">Confirmar Baixa de Pagamento</h3>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 text-xs">
            <div className="font-medium text-slate-900 dark:text-white">{tx.description}</div>
            <div className="text-slate-500 mt-0.5">
              Previsto: <span className="font-mono">{formatCurrencyBRL(tx.amountCents)}</span> ·
              Venc.: <span className="font-mono">{formatDateBR(tx.dueDate)}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Valor Pago (R$) *</label>
              <input
                type="text"
                required
                value={paidAmount}
                onChange={(e) => setPaidAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Data do Pagamento *</label>
              <input
                type="date"
                required
                value={paidAt}
                onChange={(e) => setPaidAt(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Meio Utilizado</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="PIX">Pix</option>
              <option value="TRANSFERENCIA">Transferência / TED</option>
              <option value="DINHEIRO">Dinheiro</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Observação</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 text-xs font-medium cursor-pointer"
            >
              {saving ? 'Confirmando...' : 'Confirmar Baixa'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function CategoriesModal({
  categories,
  onClose,
  onChanged,
}: {
  categories: FinancialCategoryRecord[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const { apiFetch } = useAuth();
  const { notify } = useToast();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'income' | 'expense'>('expense');
  const [saving, setSaving] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return;
    setSaving(true);
    try {
      await apiFetch('/api/financial/categories', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), kind }),
      });
      setName('');
      notify('Categoria adicionada.', 'success');
      onChanged();
    } catch (err: any) {
      notify(err.message || 'Erro ao adicionar categoria.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (cat: FinancialCategoryRecord) => {
    try {
      await apiFetch(`/api/financial/categories/${cat.id}`, { method: 'DELETE' });
      notify(`Categoria "${cat.name}" removida.`, 'success');
      onChanged();
    } catch (err: any) {
      notify(err.message || 'Erro ao remover categoria.', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-base font-semibold">Categorias Financeiras</h3>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
            {categories.map((c) => (
              <div key={c.id} className="flex items-center justify-between px-3.5 py-2">
                <div>
                  <span className="font-medium">{c.name}</span>
                  <span className="ml-2 text-[11px] text-slate-400">
                    {c.kind === 'income' ? 'Receita' : 'Despesa'}
                  </span>
                </div>
                {c.isSystem ? (
                  <span className="text-[11px] text-slate-400">Padrão</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleDelete(c)}
                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={handleAdd} className="flex flex-wrap gap-2">
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as 'income' | 'expense')}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs"
            >
              <option value="income">Receita</option>
              <option value="expense">Despesa</option>
            </select>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nome da nova categoria..."
              className="flex-1 min-w-[160px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={saving || name.trim().length < 2}
              className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white px-4 py-2 text-xs font-medium cursor-pointer"
            >
              Adicionar
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

function TransactionDetailModal({
  tx,
  canSettle,
  onClose,
  onSettle,
  onEdit,
}: {
  tx: FinancialTransactionRecord;
  canSettle: boolean;
  onClose: () => void;
  onSettle: () => void;
  onEdit: () => void;
}) {
  const { apiFetch } = useAuth();
  const { notify } = useToast();
  const [details, setDetails] = useState<FinancialTransactionDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [generatingPdf, setGeneratingPdf] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<FinancialTransactionDetails>(`/api/financial/transactions/${tx.id}/details`)
      .then((res) => {
        if (active) setDetails(res);
      })
      .catch((err: any) => {
        if (active) notify(err.message || 'Falha ao carregar demonstrativo completo.', 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiFetch, notify, tx.id]);

  const handleExportPdf = () => {
    if (!details) return;
    setGeneratingPdf(true);
    try {
      generateTransactionPdf(details);
      notify('PDF completo gerado e baixado com sucesso.', 'success');
    } catch (err: any) {
      notify(err.message || 'Erro ao gerar PDF.', 'error');
    } finally {
      setGeneratingPdf(false);
    }
  };

  const activeTx = details?.transaction || tx;
  const meta = FINANCIAL_STATUS_META[activeTx.effectiveStatus] || FINANCIAL_STATUS_META.pending;
  const isReceivable = activeTx.type === 'receivable';
  const recAccount = details?.agency?.receivingAccount;
  const hasDefaultReceiving = Boolean(
    recAccount?.pixKey || recAccount?.bankName || recAccount?.bankAccount,
  );
  const pixTypeLabels: Record<string, string> = {
    CNPJ: 'CNPJ',
    CPF: 'CPF',
    EMAIL: 'E-mail',
    PHONE: 'Telefone / Celular',
    EVP: 'Chave Aleatória (EVP)',
  };
  const copyValue = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    notify(`${label} copiado.`, 'success');
  };

  const isPaidTx = activeTx.effectiveStatus === 'paid' || activeTx.status === 'paid';
  const showWhatsappAction = isReceivable && activeTx.effectiveStatus !== 'cancelled' && Boolean(details);
  const rawContactPhone = details?.person?.whatsapp || details?.person?.phone || '';
  const phoneDigits = rawContactPhone.replace(/\D/g, '');
  const normalizedPhone = phoneDigits
    ? phoneDigits.startsWith('55') && phoneDigits.length >= 12
      ? phoneDigits
      : `55${phoneDigits}`
    : '';
  const whatsappMessage = (() => {
    if (!details) return '';
    const clientName = details.person?.fullName || 'cliente';
    const agencyName = details.agency?.name || 'Imobiliária';
    const divider = '────────────────────';
    const amountText = formatCurrencyBRL(
      isPaidTx ? activeTx.paidAmountCents || activeTx.amountCents : activeTx.amountCents,
    );
    if (isPaidTx) {
      const paidDateText = activeTx.paidAt ? formatDateBR(activeTx.paidAt) : formatDateBR(activeTx.dueDate);
      return [
        `*COMPROVANTE DE PAGAMENTO*`,
        agencyName,
        divider,
        '',
        `Olá, *${clientName}*!`,
        '',
        `Confirmamos o recebimento do seu pagamento.`,
        '',
        `• *Lançamento:* #${String(activeTx.id).padStart(6, '0')}`,
        `• *Referência:* ${activeTx.description}`,
        `• *Valor pago:* ${amountText}`,
        `• *Data:* ${paidDateText}`,
        activeTx.paymentMethod ? `• *Forma:* ${activeTx.paymentMethod}` : null,
        '',
        divider,
        `Obrigado pela pontualidade!`,
        `_${agencyName}_`,
      ]
        .filter((line) => line !== null)
        .join('\n');
    }
    const pixCode = details.charge?.pixCopyPaste || '';
    const pixKeyFallback = recAccount?.pixKey || '';
    const lines = [
      `*COBRANÇA PIX*`,
      agencyName,
      divider,
      '',
      `Olá, *${clientName}*!`,
      '',
      `Segue os dados para pagamento via Pix:`,
      '',
      `• *Referência:* ${activeTx.description}`,
      `• *Valor:* ${amountText}`,
      `• *Vencimento:* ${formatDateBR(activeTx.dueDate)}`,
    ];
    if (pixCode) {
      lines.push(
        '',
        `*Pix Copia e Cola*`,
        `_Copie o código abaixo e pague no app do seu banco:_`,
        '',
        `\`\`\`${pixCode}\`\`\``,
      );
    } else if (pixKeyFallback) {
      lines.push(
        '',
        `*Chave Pix (${recAccount?.pixKeyType || 'Pix'})*`,
        `\`\`\`${pixKeyFallback}\`\`\``,
      );
    }
    lines.push('', divider, `Qualquer dúvida, estamos à disposição.`, `_${agencyName}_`);
    return lines.join('\n');
  })();
  const whatsappHref = normalizedPhone
    ? `https://api.whatsapp.com/send?phone=${normalizedPhone}&text=${encodeURIComponent(whatsappMessage)}`
    : '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[92vh] overflow-hidden flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho executivo */}
        <div className="bg-[#0B1528] text-white px-6 py-5 flex items-start justify-between gap-4 border-b border-slate-800 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-blue-300 font-mono">
              <FileText className="h-3.5 w-3.5 shrink-0" />
              <span>Lançamento #{String(activeTx.id).padStart(6, '0')}</span>
              <span>·</span>
              <span>{isReceivable ? 'Conta a Receber' : 'Conta a Pagar'}</span>
            </div>
            <h3 className="font-display text-lg font-semibold mt-1 truncate">
              {activeTx.description}
            </h3>
            {details?.agency && (
              <p className="text-xs text-slate-300 mt-0.5 truncate">
                {details.agency.name}
                {details.agency.cnpj ? ` · CNPJ ${formatDocument(details.agency.cnpj)}` : ''}
                {details.agency.creci ? ` · CRECI ${details.agency.creci}` : ''}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar detalhes"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Conteúdo rolável */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 text-xs">
          {/* Resumo de valores */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 p-3.5">
              <div className="text-slate-500">Valor Previsto</div>
              <div className="font-mono text-base font-semibold tabular-nums mt-1 text-slate-900 dark:text-white">
                {formatCurrencyBRL(activeTx.amountCents)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 p-3.5">
              <div className="text-slate-500">Valor Liquidado</div>
              <div className="font-mono text-base font-semibold tabular-nums mt-1 text-emerald-700 dark:text-emerald-400">
                {formatCurrencyBRL(activeTx.paidAmountCents)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 p-3.5">
              <div className="text-slate-500">Vencimento</div>
              <div className="font-mono text-base font-semibold tabular-nums mt-1 text-slate-900 dark:text-white">
                {formatDateBR(activeTx.dueDate)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 p-3.5">
              <div className="text-slate-500 mb-1.5">Situação</div>
              <span
                className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium ${meta?.className}`}
              >
                {meta?.label}
              </span>
            </div>
          </div>

          {loading ? (
            <div className="space-y-3">
              <div className="h-20 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
              <div className="h-24 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
            </div>
          ) : details ? (
            <>
              {/* Informações Gerais */}
              <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
                <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
                  Informações do Lançamento
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <span className="text-slate-500 block">Categoria</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {activeTx.categoryName || 'Não categorizado'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Forma de Pagamento</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {activeTx.paymentMethod || 'Não informado'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Competência</span>
                    <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                      {activeTx.referenceMonth || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Data de Cadastro</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300">
                      {formatDateTimeBR(activeTx.createdAt)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Data da Liquidação</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300">
                      {activeTx.paidAt ? formatDateTimeBR(activeTx.paidAt) : 'Em aberto'}
                    </span>
                  </div>
                  {activeTx.notes && (
                    <div className="sm:col-span-3">
                      <span className="text-slate-500 block">Observações</span>
                      <span className="text-slate-800 dark:text-slate-200">{activeTx.notes}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Dados de Recebimento (Pix e Conta Bancária) */}
              {isReceivable && (activeTx.receivingAccountInfo || hasDefaultReceiving) && (
                <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-2.5 flex items-center gap-1.5">
                    <Landmark className="h-3.5 w-3.5 text-blue-600" />
                    Dados para Recebimento (Pix e Conta Bancária)
                  </h4>
                  <div className="rounded-lg border border-blue-200/80 dark:border-blue-900/70 bg-blue-50/50 dark:bg-blue-950/20 p-4 space-y-3">
                    {activeTx.receivingAccountInfo && (
                      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-blue-200/60 dark:border-blue-900/50">
                        <div>
                          <span className="text-[11px] font-medium text-blue-700 dark:text-blue-300 block">
                            Conta / Pix específica deste lançamento
                          </span>
                          <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white break-all">
                            {activeTx.receivingAccountInfo}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyValue(activeTx.receivingAccountInfo!, 'Dados de recebimento')}
                          className="p-1.5 rounded-md text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40 shrink-0 cursor-pointer"
                          title="Copiar dados de recebimento"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    {hasDefaultReceiving && recAccount && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {recAccount.pixKey && (
                          <div className="sm:col-span-2 flex items-center justify-between gap-2 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
                            <div className="min-w-0">
                              <span className="text-[11px] text-slate-500 block">
                                Chave Pix ({pixTypeLabels[recAccount.pixKeyType || ''] || 'Pix'})
                              </span>
                              <span className="font-mono font-semibold text-slate-900 dark:text-white break-all">
                                {recAccount.pixKey}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => copyValue(recAccount.pixKey!, 'Chave Pix')}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                            >
                              <Copy className="h-3 w-3" /> Copiar Pix
                            </button>
                          </div>
                        )}
                        {recAccount.bankName && (
                          <div>
                            <span className="text-slate-500 block">Banco / Instituição</span>
                            <span className="font-medium text-slate-900 dark:text-white">
                              {recAccount.bankName}
                            </span>
                          </div>
                        )}
                        {(recAccount.bankBranch || recAccount.bankAccount) && (
                          <div>
                            <span className="text-slate-500 block">Agência e Conta</span>
                            <span className="font-mono font-medium text-slate-900 dark:text-white">
                              Ag. {recAccount.bankBranch || '—'} · Cc. {recAccount.bankAccount || '—'}
                              {recAccount.bankAccountType
                                ? ` (${recAccount.bankAccountType === 'savings' ? 'Poupança' : recAccount.bankAccountType === 'payment' ? 'Pagamento' : 'Corrente'})`
                                : ''}
                            </span>
                          </div>
                        )}
                        {recAccount.accountHolder && (
                          <div>
                            <span className="text-slate-500 block">Favorecido / Titular</span>
                            <span className="font-medium text-slate-900 dark:text-white">
                              {recAccount.accountHolder}
                            </span>
                          </div>
                        )}
                        {recAccount.accountDocument && (
                          <div>
                            <span className="text-slate-500 block">CPF / CNPJ do Titular</span>
                            <span className="font-mono text-slate-800 dark:text-slate-200">
                              {formatDocument(recAccount.accountDocument)}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Favorecido / Pagador e Imóvel */}
              {(details.person || details.property) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 border-t border-slate-200 dark:border-slate-800 pt-4">
                  {details.person && (
                    <div>
                      <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-2.5 flex items-center gap-1.5">
                        <User className="h-3.5 w-3.5 text-blue-600" />
                        {isReceivable ? 'Pagador / Cliente' : 'Favorecido / Beneficiário'}
                      </h4>
                      <div className="space-y-1.5 text-slate-700 dark:text-slate-300">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {details.person.fullName}
                        </div>
                        {details.person.documentNumber && (
                          <div className="font-mono">
                            {details.person.personType === 'PJ' ? 'CNPJ: ' : 'CPF: '}
                            {formatDocument(details.person.documentNumber)}
                          </div>
                        )}
                        {(details.person.phone || details.person.whatsapp) && (
                          <div>
                            Contato: {[details.person.phone, details.person.whatsapp].filter(Boolean).join(' / ')}
                          </div>
                        )}
                        {details.person.email && <div>E-mail: {details.person.email}</div>}
                        {details.person.street && (
                          <div className="text-slate-500">
                            {[
                              details.person.street,
                              details.person.number,
                              details.person.neighborhood,
                              details.person.city && details.person.state
                                ? `${details.person.city}/${details.person.state}`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(', ')}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {details.property && (
                    <div>
                      <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-2.5 flex items-center gap-1.5">
                        <Building2 className="h-3.5 w-3.5 text-blue-600" />
                        Imóvel Vinculado
                      </h4>
                      <div className="space-y-1.5 text-slate-700 dark:text-slate-300">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {details.property.internalCode} · {details.property.title}
                        </div>
                        <div>Tipo: {details.property.propertyType}</div>
                        {details.property.ownerName && (
                          <div>Proprietário: {details.property.ownerName}</div>
                        )}
                        <div className="text-slate-500">
                          {[
                            details.property.street,
                            details.property.number,
                            details.property.neighborhood,
                            `${details.property.city}/${details.property.state}`,
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Contrato e Cobrança Emitida */}
              {(details.contract || details.charge) && (
                <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-4">
                  {details.contract && (
                    <div>
                      <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-2">
                        Contrato {details.contract.code}
                      </h4>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-slate-700 dark:text-slate-300">
                        <div>
                          <span className="text-slate-500 block">Locador</span>
                          <span className="font-medium">{details.contract.ownerName || '—'}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Locatário / Cliente</span>
                          <span className="font-medium">{details.contract.clientName || '—'}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Vigência</span>
                          <span className="font-mono">
                            {formatDateBR(details.contract.startDate)}
                            {details.contract.endDate ? ` - ${formatDateBR(details.contract.endDate)}` : ''}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Taxas (Adm / Corretor)</span>
                          <span className="font-mono">
                            {details.contract.agencyCommissionPercent}% / {details.contract.brokerCommissionPercent}%
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {details.charge?.splitBreakdownJson && (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4">
                      <div className="font-semibold text-slate-800 dark:text-slate-200 mb-2">
                        Composição da Cobrança (#{details.charge.id})
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                        <div>
                          <span className="text-slate-500 block">Aluguel</span>
                          <span className="font-mono font-medium">
                            {formatCurrencyBRL(details.charge.splitBreakdownJson.rentCents)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Cond. / IPTU</span>
                          <span className="font-mono font-medium">
                            {formatCurrencyBRL(
                              details.charge.splitBreakdownJson.condoFeeCents +
                                details.charge.splitBreakdownJson.iptuCents,
                            )}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">
                            Taxa Adm ({details.charge.splitBreakdownJson.agencyFeePercent}%)
                          </span>
                          <span className="font-mono font-medium">
                            {formatCurrencyBRL(details.charge.splitBreakdownJson.agencyFeeCents)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Corretor</span>
                          <span className="font-mono font-medium">
                            {formatCurrencyBRL(details.charge.splitBreakdownJson.brokerCommissionCents)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Repasse Proprietário</span>
                          <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                            {formatCurrencyBRL(details.charge.splitBreakdownJson.ownerPayoutCents)}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Comissões e Repasses vinculados */}
              {details.commissions.length > 0 && (
                <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-2.5">
                    Comissões e Repasses Vinculados
                  </h4>
                  <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-950/50 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                          <th className="py-2 px-3 text-left font-medium">Favorecido</th>
                          <th className="py-2 px-3 text-left font-medium">Tipo</th>
                          <th className="py-2 px-3 text-right font-medium">Valor Líquido</th>
                          <th className="py-2 px-3 text-right font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {details.commissions.map((c) => (
                          <tr key={c.id}>
                            <td className="py-2 px-3 font-medium">
                              {c.personName || details.agency.name}
                            </td>
                            <td className="py-2 px-3 text-slate-500">
                              {COMMISSION_TYPE_LABELS[c.recipientType] || c.recipientType}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">
                              {formatCurrencyBRL(c.netAmountCents)}
                            </td>
                            <td className="py-2 px-3 text-right">
                              {COMMISSION_STATUS_META[c.status]?.label || c.status}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>

        {/* Rodapé de Ações */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            {canSettle &&
              (activeTx.effectiveStatus === 'pending' || activeTx.effectiveStatus === 'overdue') && (
                <button
                  type="button"
                  onClick={onSettle}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2 text-xs font-medium cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Dar Baixa
                </button>
              )}
            {canSettle && (
              <button
                type="button"
                onClick={onEdit}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" /> Editar
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {showWhatsappAction &&
              (whatsappHref ? (
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-white px-3.5 py-2 text-xs font-semibold shadow-xs transition-colors"
                >
                  <MessageCircle className="h-4 w-4" />
                  {isPaidTx ? 'Recibo por WhatsApp' : 'Enviar por WhatsApp'}
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => copyValue(whatsappMessage, 'Mensagem do WhatsApp')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-white px-3.5 py-2 text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                  title="Cliente sem telefone/WhatsApp cadastrado — clique para copiar a mensagem"
                >
                  <MessageCircle className="h-4 w-4" />
                  {isPaidTx ? 'Copiar Recibo WhatsApp' : 'Copiar p/ WhatsApp'}
                </button>
              ))}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium cursor-pointer"
            >
              Fechar
            </button>
            <button
              type="button"
              disabled={loading || !details || generatingPdf}
              onClick={handleExportPdf}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white px-4 py-2 text-xs font-medium cursor-pointer"
            >
              <FileDown className="h-4 w-4" />
              {generatingPdf ? 'Gerando PDF...' : 'Gerar PDF Completo'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
