import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  FileSignature,
  Percent,
  Plus,
  QrCode,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { generateChargePdf } from '../lib/financialPdf';
import {
  CONTRACT_STATUS_META,
  DOCUMENT_CATEGORY_LABELS,
  formatCentsForInput,
  formatCurrencyBRL,
  formatDateBR,
  formatDateTimeBR,
  parseCurrencyToCents,
} from '../lib/formatters';
import {
  ChargeRecord,
  ContractReadjustmentRecord,
  ContractRecord,
  ContractStatus,
  PersonRecord,
  PropertyRecord,
} from '../types/erp';

const ALL_STATUSES: ContractStatus[] = [
  'draft',
  'awaiting_docs',
  'awaiting_signature',
  'active',
  'suspended',
  'ended',
  'cancelled',
];

interface ContractDetailPayload {
  contract: ContractRecord;
  property: PropertyRecord | null;
  owner: PersonRecord | null;
  client: PersonRecord | null;
  guarantor: PersonRecord | null;
  broker: PersonRecord | null;
  history: {
    id: number;
    eventType: string;
    description: string;
    createdAt: string;
    actorName: string | null;
  }[];
  documents: {
    id: number;
    title: string;
    category: string;
    fileName: string;
    expiresAt: string | null;
    createdAt: string;
  }[];
  readjustments: ContractReadjustmentRecord[];
}

export function ContractsModule({ createSignal = 0 }: { createSignal?: number }) {
  const { activeAgency, apiFetch, can } = useAuth();
  const { notify } = useToast();
  const canWrite = can('contracts_write');
  const canEmitCharge = can('charges_emit');

  const [items, setItems] = useState<ContractRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ContractRecord | null>(null);
  const [detailView, setDetailView] = useState<ContractDetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [readjustOpen, setReadjustOpen] = useState(false);
  const [generatingCharge, setGeneratingCharge] = useState(false);

  useEffect(() => {
    if (createSignal > 0 && canWrite) {
      setEditing(null);
      setFormOpen(true);
    }
  }, [createSignal, canWrite]);

  const loadContracts = useCallback(async () => {
    if (!activeAgency) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '15' });
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      if (typeFilter) params.set('type', typeFilter);

      const data = await apiFetch<{
        items: ContractRecord[];
        total: number;
        totalPages: number;
      }>(`/api/contracts?${params.toString()}`);

      setItems(data.items);
      setTotal(data.total);
      setTotalPages(data.totalPages);
    } catch (err: any) {
      notify(err.message || 'Falha ao carregar contratos.', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeAgency, apiFetch, notify, page, search, statusFilter, typeFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => loadContracts(), 180);
    return () => window.clearTimeout(timer);
  }, [loadContracts]);

  const openContractDetail = async (id: number) => {
    setDetailLoading(true);
    try {
      const payload = await apiFetch<ContractDetailPayload>(`/api/contracts/${id}`);
      setDetailView(payload);
    } catch (err: any) {
      notify(err.message || 'Erro ao carregar ficha do contrato.', 'error');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleDelete = async (ctr: ContractRecord) => {
    try {
      await apiFetch(`/api/contracts/${ctr.id}`, { method: 'DELETE' });
      notify(`Contrato ${ctr.code} excluído.`, 'success');
      if (detailView?.contract.id === ctr.id) setDetailView(null);
      loadContracts();
    } catch (err: any) {
      notify(err.message || 'Não foi possível excluir o contrato.', 'error');
    }
  };

  const handleQuickGenerateCharge = async (ctr: ContractRecord) => {
    setGeneratingCharge(true);
    try {
      const currentMonth = new Date().toISOString().slice(0, 7);
      const res = await apiFetch<{ charge: ChargeRecord }>('/api/charges', {
        method: 'POST',
        body: JSON.stringify({
          contractId: ctr.id,
          referenceMonth: currentMonth,
        }),
      });
      notify(`Cobrança da competência ${currentMonth} gerada! Baixando PDF...`, 'success');
      if (res.charge && activeAgency) {
        generateChargePdf(res.charge, activeAgency);
      }
    } catch (err: any) {
      notify(err.message || 'Falha ao gerar cobrança deste contrato.', 'error');
    } finally {
      setGeneratingCharge(false);
    }
  };

  if (detailLoading || detailView) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setDetailView(null)}
            className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" /> Voltar para Contratos
          </button>

          {detailView && (
            <div className="flex flex-wrap items-center gap-2">
              {canEmitCharge &&
                (detailView.contract.status === 'active' ||
                  detailView.contract.status === 'awaiting_signature') && (
                  <button
                    type="button"
                    disabled={generatingCharge}
                    onClick={() => handleQuickGenerateCharge(detailView.contract)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white px-3 py-2 text-xs font-medium cursor-pointer"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    {generatingCharge ? 'Gerando...' : 'Gerar Pix / Fatura do Mês'}
                  </button>
                )}
              {canWrite && detailView.contract.type === 'rent' && (
                <button
                  type="button"
                  onClick={() => setReadjustOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 px-3 py-2 text-xs font-medium cursor-pointer"
                >
                  <Percent className="h-3.5 w-3.5" /> Aplicar Reajuste Anual
                </button>
              )}
              {canWrite && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(detailView.contract);
                      setFormOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" /> Editar Contrato
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(detailView.contract)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 px-3 py-2 text-xs font-medium cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Excluir
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {detailLoading ? (
          <div className="h-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
        ) : (
          detailView && (
            <div className="space-y-6">
              {/* Alertas do contrato */}
              {detailView.contract.alerts && detailView.contract.alerts.length > 0 && (
                <div className="space-y-2">
                  {detailView.contract.alerts.map((al, i) => (
                    <div
                      key={i}
                      className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2.5"
                    >
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>{al.message}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <div className="flex items-center gap-2 text-xs mb-1">
                      <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                        {detailView.contract.code}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span>
                        {detailView.contract.type === 'rent' ? 'Locação' : 'Compra e Venda'}
                      </span>
                      <span
                        className={`ml-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                          CONTRACT_STATUS_META[detailView.contract.status]?.className
                        }`}
                      >
                        {CONTRACT_STATUS_META[detailView.contract.status]?.label}
                      </span>
                    </div>
                    <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                      {detailView.property
                        ? `${detailView.property.internalCode} — ${detailView.property.title}`
                        : 'Contrato Imobiliário'}
                    </h2>
                  </div>

                  <div className="sm:text-right">
                    <div className="text-[11px] text-slate-500">
                      {detailView.contract.type === 'rent' ? 'Aluguel Mensal' : 'Valor Negociado'}
                    </div>
                    <div className="font-mono text-2xl font-semibold tabular-nums">
                      {formatCurrencyBRL(
                        detailView.contract.type === 'rent'
                          ? detailView.contract.monthlyRentCents
                          : detailView.contract.negotiatedValueCents,
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-5 pt-5 text-xs">
                  <div>
                    <span className="text-slate-500 block">Inquilino / Comprador</span>
                    <span className="font-medium text-sm">{detailView.client?.fullName || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Proprietário</span>
                    <span className="font-medium text-sm">{detailView.owner?.fullName || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Fiador</span>
                    <span className="font-medium text-sm">
                      {detailView.guarantor?.fullName || 'Não exigido'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Corretor</span>
                    <span className="font-medium text-sm">{detailView.broker?.fullName || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Vigência</span>
                    <span className="font-mono tabular-nums text-sm">
                      {formatDateBR(detailView.contract.startDate)} até{' '}
                      {detailView.contract.endDate
                        ? formatDateBR(detailView.contract.endDate)
                        : 'Indeterminado'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Dia de Vencimento</span>
                    <span className="font-mono text-sm">Dia {detailView.contract.dueDay}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Condomínio / IPTU</span>
                    <span className="font-mono tabular-nums text-sm">
                      {formatCurrencyBRL(detailView.contract.condoFeeCents)} /{' '}
                      {formatCurrencyBRL(detailView.contract.iptuCents)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Multa / Juros / Reajuste</span>
                    <span className="font-mono text-sm">
                      {detailView.contract.lateFeePercent}% · {detailView.contract.dailyInterestPercent}%/dia ·{' '}
                      {detailView.contract.readjustmentIndex}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Comissão Imob. / Corretor</span>
                    <span className="font-mono text-sm">
                      {detailView.contract.agencyCommissionPercent}% /{' '}
                      {detailView.contract.brokerCommissionPercent}%
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Cobrança Mensal Automática</span>
                    <span className="font-medium text-sm">
                      {detailView.contract.autoGenerateBilling
                        ? `Habilitada (${detailView.contract.billingPaymentMethod} · ${detailView.contract.billingDaysBeforeDue}d antes)`
                        : 'Desativada'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Documentos vinculados */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <h3 className="font-display text-sm font-semibold mb-3">
                    Documentos Anexados ({detailView.documents.length})
                  </h3>
                  {detailView.documents.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Nenhum documento vinculado a este contrato. Adicione anexos no módulo de
                      Documentos.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {detailView.documents.map((doc) => (
                        <li key={doc.id} className="py-2.5 flex items-center justify-between">
                          <div>
                            <div className="font-medium">{doc.title}</div>
                            <div className="text-slate-500">
                              {DOCUMENT_CATEGORY_LABELS[doc.category] || doc.category} · {doc.fileName}
                            </div>
                          </div>
                          {doc.expiresAt && (
                            <span className="font-mono text-slate-400">
                              Val.: {formatDateBR(doc.expiresAt)}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Histórico do contrato */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <h3 className="font-display text-sm font-semibold mb-3">
                    Histórico do Contrato
                  </h3>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs max-h-64 overflow-y-auto">
                    {detailView.history.map((h) => (
                      <div key={h.id} className="py-2.5 flex items-start justify-between gap-4">
                        <div>
                          <div>{h.description}</div>
                          <div className="text-slate-500 mt-0.5">{h.actorName || 'Sistema'}</div>
                        </div>
                        <span className="font-mono text-slate-400 shrink-0">
                          {formatDateTimeBR(h.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Histórico de Reajustes Anuais */}
              {detailView.contract.type === 'rent' && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h3 className="font-display text-sm font-semibold">
                      Histórico de Reajustes Anuais ({detailView.readjustments?.length || 0})
                    </h3>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => setReadjustOpen(true)}
                        className="text-xs font-medium text-blue-600 hover:underline cursor-pointer"
                      >
                        + Aplicar Novo Reajuste
                      </button>
                    )}
                  </div>
                  {!detailView.readjustments || detailView.readjustments.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Nenhum reajuste anual aplicado até o momento. Índice configurado:{' '}
                      <strong>{detailView.contract.readjustmentIndex}</strong>.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                            <th className="py-2 text-left font-medium">Data</th>
                            <th className="py-2 text-left font-medium">Índice / %</th>
                            <th className="py-2 text-right font-medium">Aluguel Anterior</th>
                            <th className="py-2 text-right font-medium">Novo Aluguel</th>
                            <th className="py-2 text-left font-medium pl-4">Responsável / Obs.</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {detailView.readjustments.map((r) => (
                            <tr key={r.id}>
                              <td className="py-2 font-mono">{formatDateTimeBR(r.appliedAt)}</td>
                              <td className="py-2 font-mono font-semibold">
                                {r.indexName} ({Number(r.percentage).toFixed(2)}%)
                              </td>
                              <td className="py-2 text-right font-mono text-slate-500">
                                {formatCurrencyBRL(r.previousRentCents)}
                              </td>
                              <td className="py-2 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                                {formatCurrencyBRL(r.newRentCents)}
                              </td>
                              <td className="py-2 pl-4 text-slate-500">
                                {r.appliedByName || 'Sistema'}
                                {r.notes ? ` · ${r.notes}` : ''}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        )}

        {formOpen && (
          <ContractFormModal
            initial={editing}
            onClose={() => setFormOpen(false)}
            onSaved={() => {
              setFormOpen(false);
              if (detailView) openContractDetail(detailView.contract.id);
              loadContracts();
            }}
          />
        )}

        {readjustOpen && detailView && (
          <ContractReadjustModal
            contract={detailView.contract}
            onClose={() => setReadjustOpen(false)}
            onApplied={() => {
              setReadjustOpen(false);
              openContractDetail(detailView.contract.id);
              loadContracts();
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Buscar por código ou observações..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium"
          >
            <option value="">Locação e Venda</option>
            <option value="rent">Locação</option>
            <option value="sale">Compra e Venda</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium"
          >
            <option value="">Todos os status</option>
            {ALL_STATUSES.map((st) => (
              <option key={st} value={st}>
                {CONTRACT_STATUS_META[st].label}
              </option>
            ))}
          </select>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-4 py-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Novo Contrato
          </button>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-11 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="py-14 px-6 text-center">
            <FileSignature className="h-9 w-9 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
              Nenhum contrato cadastrado
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mb-5">
              Cadastre contratos de locação ou venda com regras de reajuste, multas, comissões e
              preparação para geração mensal automática de cobranças.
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
                <Plus className="h-4 w-4" /> Cadastrar Primeiro Contrato
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-slate-500">
                  <th className="py-3 px-4 text-left font-medium">Código</th>
                  <th className="py-3 px-4 text-left font-medium">Imóvel</th>
                  <th className="py-3 px-4 text-left font-medium">Inquilino / Comprador</th>
                  <th className="py-3 px-4 text-left font-medium">Vigência</th>
                  <th className="py-3 px-4 text-left font-medium">Status e Alertas</th>
                  <th className="py-3 px-4 text-right font-medium">Valor</th>
                  <th className="py-3 px-4 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((ctr) => {
                  const meta = CONTRACT_STATUS_META[ctr.status];
                  return (
                    <tr key={ctr.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openContractDetail(ctr.id)}
                          className="hover:underline cursor-pointer"
                        >
                          {ctr.code}
                        </button>
                        <div className="text-[10px] font-sans font-normal text-slate-500">
                          {ctr.type === 'rent' ? 'Locação' : 'Venda'}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {ctr.propertyCode} · {ctr.propertyTitle}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Prop.: {ctr.ownerName || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium">{ctr.clientName}</div>
                        {ctr.guarantorName && (
                          <div className="text-[11px] text-slate-500">Fiador: {ctr.guarantorName}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                        <div>{formatDateBR(ctr.startDate)}</div>
                        <div className="text-[11px] text-slate-400">
                          {ctr.endDate ? `até ${formatDateBR(ctr.endDate)}` : 'Prazo aberto'}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium ${meta?.className}`}
                        >
                          {meta?.label}
                        </span>
                        {ctr.alerts && ctr.alerts.length > 0 && (
                          <div className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">
                            {ctr.alerts[0].message}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        {formatCurrencyBRL(
                          ctr.type === 'rent' ? ctr.monthlyRentCents : ctr.negotiatedValueCents,
                        )}
                        {ctr.type === 'rent' && (
                          <div className="text-[10px] font-normal text-slate-400">
                            Venc. dia {ctr.dueDay}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openContractDetail(ctr.id)}
                            title="Ficha do contrato"
                            className="p-1.5 rounded-md text-slate-500 hover:text-blue-600 cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          {canWrite && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditing(ctr);
                                  setFormOpen(true);
                                }}
                                title="Editar"
                                className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(ctr)}
                                title="Excluir"
                                className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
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
              {total} contrato(s) · Página {page} de {totalPages}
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
        <ContractFormModal
          initial={editing}
          onClose={() => setFormOpen(false)}
          onSaved={() => {
            setFormOpen(false);
            loadContracts();
          }}
        />
      )}
    </div>
  );
}

function ContractFormModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: ContractRecord | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const [propertiesList, setPropertiesList] = useState<PropertyRecord[]>([]);
  const [peopleList, setPeopleList] = useState<PersonRecord[]>([]);

  const [code, setCode] = useState(initial?.code || '');
  const [type, setType] = useState<'rent' | 'sale'>(initial?.type || 'rent');
  const [status, setStatus] = useState<ContractStatus>(initial?.status || 'draft');
  const [propertyId, setPropertyId] = useState(initial?.propertyId ? String(initial.propertyId) : '');
  const [ownerPersonId, setOwnerPersonId] = useState(
    initial?.ownerPersonId ? String(initial.ownerPersonId) : '',
  );
  const [clientPersonId, setClientPersonId] = useState(
    initial?.clientPersonId ? String(initial.clientPersonId) : '',
  );
  const [guarantorPersonId, setGuarantorPersonId] = useState(
    initial?.guarantorPersonId ? String(initial.guarantorPersonId) : '',
  );
  const [brokerPersonId, setBrokerPersonId] = useState(
    initial?.brokerPersonId ? String(initial.brokerPersonId) : '',
  );
  const [startDate, setStartDate] = useState(
    initial?.startDate || new Date().toISOString().slice(0, 10),
  );
  const [endDate, setEndDate] = useState(initial?.endDate || '');
  const [negotiatedValue, setNegotiatedValue] = useState(
    formatCentsForInput(initial?.negotiatedValueCents),
  );
  const [monthlyRent, setMonthlyRent] = useState(formatCentsForInput(initial?.monthlyRentCents));
  const [dueDay, setDueDay] = useState(String(initial?.dueDay ?? 10));
  const [condoFee, setCondoFee] = useState(formatCentsForInput(initial?.condoFeeCents));
  const [iptu, setIptu] = useState(formatCentsForInput(initial?.iptuCents));
  const [lateFeePercent, setLateFeePercent] = useState(initial?.lateFeePercent || '2.00');
  const [dailyInterestPercent, setDailyInterestPercent] = useState(
    initial?.dailyInterestPercent || '0.033',
  );
  const [readjustmentIndex, setReadjustmentIndex] = useState(initial?.readjustmentIndex || 'IGPM');
  const [readjustmentBaseMonth, setReadjustmentBaseMonth] = useState(
    initial?.readjustmentBaseMonth || '',
  );
  const [readjustmentConditions, setReadjustmentConditions] = useState(
    initial?.readjustmentConditions || '',
  );
  const [agencyCommissionPercent, setAgencyCommissionPercent] = useState(
    initial?.agencyCommissionPercent || '10.00',
  );
  const [brokerCommissionPercent, setBrokerCommissionPercent] = useState(
    initial?.brokerCommissionPercent || '0.00',
  );
  const [autoGenerateBilling, setAutoGenerateBilling] = useState(
    initial?.autoGenerateBilling ?? false,
  );
  const [billingDaysBeforeDue, setBillingDaysBeforeDue] = useState(
    String(initial?.billingDaysBeforeDue ?? 10),
  );
  const billingPaymentMethod = 'PIX' as const;
  const [notes, setNotes] = useState(initial?.notes || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      apiFetch<{ items: PropertyRecord[] }>('/api/properties?limit=100'),
      apiFetch<{ items: PersonRecord[] }>('/api/people?limit=100'),
    ])
      .then(([pr, pe]) => {
        setPropertiesList(pr.items);
        setPeopleList(pe.items);
      })
      .catch(() => {});
  }, [apiFetch]);

  const handlePropertySelect = (val: string) => {
    setPropertyId(val);
    const selected = propertiesList.find((p) => String(p.id) === val);
    if (!selected || initial) return;
    if (selected.ownerPersonId) setOwnerPersonId(String(selected.ownerPersonId));
    if (selected.brokerPersonId) setBrokerPersonId(String(selected.brokerPersonId));
    if (selected.rentPriceCents > 0) setMonthlyRent(formatCentsForInput(selected.rentPriceCents));
    if (selected.salePriceCents > 0)
      setNegotiatedValue(formatCentsForInput(selected.salePriceCents));
    if (selected.condoFeeCents > 0) setCondoFee(formatCentsForInput(selected.condoFeeCents));
    if (selected.iptuCents > 0) setIptu(formatCentsForInput(selected.iptuCents));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        code: code.trim() || undefined,
        type,
        status,
        propertyId: Number(propertyId),
        ownerPersonId: ownerPersonId ? Number(ownerPersonId) : null,
        clientPersonId: Number(clientPersonId),
        guarantorPersonId: guarantorPersonId ? Number(guarantorPersonId) : null,
        brokerPersonId: brokerPersonId ? Number(brokerPersonId) : null,
        startDate,
        endDate: endDate || null,
        negotiatedValueCents: parseCurrencyToCents(negotiatedValue),
        monthlyRentCents: parseCurrencyToCents(monthlyRent),
        dueDay: Number(dueDay || 10),
        condoFeeCents: parseCurrencyToCents(condoFee),
        iptuCents: parseCurrencyToCents(iptu),
        lateFeePercent: Number(lateFeePercent || 2),
        dailyInterestPercent: Number(dailyInterestPercent || 0.033),
        readjustmentIndex,
        readjustmentBaseMonth: readjustmentBaseMonth || null,
        readjustmentConditions: readjustmentConditions || null,
        agencyCommissionPercent: Number(agencyCommissionPercent || 10),
        brokerCommissionPercent: Number(brokerCommissionPercent || 0),
        autoGenerateBilling,
        billingDaysBeforeDue: Number(billingDaysBeforeDue || 10),
        billingPaymentMethod,
        notes: notes || null,
      };

      if (initial) {
        await apiFetch(`/api/contracts/${initial.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        notify('Contrato atualizado com sucesso.', 'success');
      } else {
        await apiFetch('/api/contracts', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        notify('Contrato cadastrado com sucesso.', 'success');
      }
      onSaved();
    } catch (err: any) {
      notify(err.message || 'Erro ao salvar contrato.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-base font-semibold">
            {initial ? `Editar Contrato ${initial.code}` : 'Novo Contrato'}
          </h3>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          {/* Dados principais */}
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Código do Contrato</label>
              <input
                type="text"
                disabled={Boolean(initial)}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="Automático"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono uppercase disabled:opacity-60"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Tipo *</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as 'rent' | 'sale')}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="rent">Locação</option>
                <option value="sale">Compra e Venda</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Status *</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ContractStatus)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {ALL_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {CONTRACT_STATUS_META[st].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium mb-1">Imóvel Relacionado *</label>
              <select
                required
                disabled={Boolean(initial)}
                value={propertyId}
                onChange={(e) => handlePropertySelect(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
              >
                <option value="">Selecione o imóvel...</option>
                {propertiesList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.internalCode} — {p.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium mb-1">
                {type === 'rent' ? 'Inquilino *' : 'Comprador *'}
              </label>
              <select
                required
                disabled={Boolean(initial)}
                value={clientPersonId}
                onChange={(e) => setClientPersonId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
              >
                <option value="">Selecione a pessoa...</option>
                {peopleList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Proprietário</label>
              <select
                value={ownerPersonId}
                onChange={(e) => setOwnerPersonId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">Não informado</option>
                {peopleList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Fiador (se aplicável)</label>
              <select
                value={guarantorPersonId}
                onChange={(e) => setGuarantorPersonId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">Sem fiador</option>
                {peopleList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Corretor Responsável</label>
              <select
                value={brokerPersonId}
                onChange={(e) => setBrokerPersonId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">Não informado</option>
                {peopleList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Prazos e Valores */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-6 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Data de Início *</label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Data de Término</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Dia de Vencimento</label>
              <input
                type="number"
                min={1}
                max={28}
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Aluguel Mensal (R$)</label>
              <input
                type="text"
                value={monthlyRent}
                onChange={(e) => setMonthlyRent(e.target.value)}
                placeholder="2.500,00"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Valor Negociado Total (R$)</label>
              <input
                type="text"
                value={negotiatedValue}
                onChange={(e) => setNegotiatedValue(e.target.value)}
                placeholder="0,00"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Condomínio (R$)</label>
              <input
                type="text"
                value={condoFee}
                onChange={(e) => setCondoFee(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">IPTU (R$)</label>
              <input
                type="text"
                value={iptu}
                onChange={(e) => setIptu(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          {/* Multa, Reajuste e Comissões */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-6 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Multa (%)</label>
              <input
                type="number"
                step="0.01"
                value={lateFeePercent}
                onChange={(e) => setLateFeePercent(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Juros/dia (%)</label>
              <input
                type="number"
                step="0.001"
                value={dailyInterestPercent}
                onChange={(e) => setDailyInterestPercent(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Índice Reajuste</label>
              <select
                value={readjustmentIndex}
                onChange={(e) => setReadjustmentIndex(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="IGPM">IGP-M</option>
                <option value="IPCA">IPCA</option>
                <option value="INPC">INPC</option>
                <option value="FIXED">Percentual Fixo</option>
                <option value="NONE">Sem reajuste</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Mês-Base (MM)</label>
              <input
                type="text"
                maxLength={7}
                placeholder="01 ou 01/2027"
                value={readjustmentBaseMonth}
                onChange={(e) => setReadjustmentBaseMonth(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Comissão Imob. (%)</label>
              <input
                type="number"
                step="0.01"
                value={agencyCommissionPercent}
                onChange={(e) => setAgencyCommissionPercent(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Comissão Corretor (%)</label>
              <input
                type="number"
                step="0.01"
                value={brokerCommissionPercent}
                onChange={(e) => setBrokerCommissionPercent(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          {/* Recorrência mensal */}
          {type === 'rent' && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-3">
              <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-900 dark:text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoGenerateBilling}
                  onChange={(e) => setAutoGenerateBilling(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>GERAR COBRANÇAS AUTOMATICAMENTE TODOS OS MESES</span>
              </label>

              {autoGenerateBilling && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div>
                    <label className="block text-xs font-medium mb-1">Forma de Pagamento Padrão</label>
                    <div className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                      Pix (QR Code + Copia e Cola)
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Gerar quantos dias antes do vencimento
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={25}
                      value={billingDaysBeforeDue}
                      onChange={(e) => setBillingDaysBeforeDue(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Condições de Reajuste</label>
              <input
                type="text"
                value={readjustmentConditions}
                onChange={(e) => setReadjustmentConditions(e.target.value)}
                placeholder="Ex.: Reajuste anual pelo índice positivo acumulado"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Observações Gerais</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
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
              {saving ? 'Salvando...' : initial ? 'Salvar Alterações' : 'Cadastrar Contrato'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ContractReadjustModal({
  contract,
  onClose,
  onApplied,
}: {
  contract: ContractRecord;
  onClose: () => void;
  onApplied: () => void;
}) {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const [indexName, setIndexName] = useState<'IGPM' | 'IPCA' | 'INPC' | 'FIXED'>(
    (contract.readjustmentIndex as any) || 'IGPM',
  );
  const [percentage, setPercentage] = useState('4.50');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const pctNum = Number(percentage);
  const validPct = Number.isFinite(pctNum) && pctNum > -100 && pctNum <= 200;
  const previewNewRent = validPct
    ? Math.max(0, Math.round(contract.monthlyRentCents * (1 + pctNum / 100)))
    : contract.monthlyRentCents;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validPct) {
      notify('Informe um percentual válido.', 'error');
      return;
    }
    setSaving(true);
    try {
      await apiFetch(`/api/contracts/${contract.id}/readjust`, {
        method: 'POST',
        body: JSON.stringify({
          indexName,
          percentage: pctNum,
          notes: notes.trim() || null,
        }),
      });
      notify('Reajuste anual aplicado e registrado no histórico do contrato.', 'success');
      onApplied();
    } catch (err: any) {
      notify(err.message || 'Falha ao aplicar reajuste.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-base font-semibold">
            Aplicar Reajuste Anual · {contract.code}
          </h3>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Índice Aplicado</label>
              <select
                value={indexName}
                onChange={(e) => setIndexName(e.target.value as any)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="IGPM">IGP-M (FGV)</option>
                <option value="IPCA">IPCA (IBGE)</option>
                <option value="INPC">INPC</option>
                <option value="FIXED">Acordo / Percentual Fixo</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Percentual (%)</label>
              <input
                type="number"
                step="0.01"
                required
                value={percentage}
                onChange={(e) => setPercentage(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 grid grid-cols-2 gap-3 font-mono">
            <div>
              <span className="block text-[10px] font-sans text-slate-500">Aluguel Atual</span>
              <span className="text-sm font-medium">
                {formatCurrencyBRL(contract.monthlyRentCents)}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-sans text-slate-500">Novo Aluguel</span>
              <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                {formatCurrencyBRL(previewNewRent)}
              </span>
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1">Observações (opcional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Índice acumulado dos últimos 12 meses"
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
              className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 px-4 py-2 text-sm font-medium text-white cursor-pointer"
            >
              {saving ? 'Aplicando...' : 'Confirmar Reajuste'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
