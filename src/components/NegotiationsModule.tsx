import React, { useCallback, useEffect, useState } from 'react';
import {
  FileSignature,
  Handshake,
  LayoutGrid,
  List,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  formatCentsForInput,
  formatCurrencyBRL,
  formatDateBR,
  NEGOTIATION_STAGE_META,
  parseCurrencyToCents,
} from '../lib/formatters';
import {
  ModuleKey,
  NegotiationRecord,
  NegotiationStage,
  PersonRecord,
  PropertyRecord,
} from '../types/erp';

const STAGES: NegotiationStage[] = [
  'lead',
  'visit',
  'proposal',
  'analysis',
  'approved',
  'closed',
  'lost',
];

interface NegotiationsModuleProps {
  createSignal?: number;
  onNavigate?: (mod: ModuleKey) => void;
}

export function NegotiationsModule({ createSignal = 0, onNavigate }: NegotiationsModuleProps) {
  const { activeAgency, apiFetch, can } = useAuth();
  const { notify } = useToast();
  const canWrite = can('negotiations_write');
  const canConvertToContract = canWrite && can('contracts_write');

  const [items, setItems] = useState<NegotiationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [viewMode, setViewMode] = useState<'kanban' | 'table'>('kanban');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<NegotiationRecord | null>(null);

  useEffect(() => {
    if (createSignal > 0 && canWrite) {
      setEditing(null);
      setFormOpen(true);
    }
  }, [createSignal, canWrite]);

  const loadNegotiations = useCallback(async () => {
    if (!activeAgency) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (stageFilter) params.set('stage', stageFilter);
      if (typeFilter) params.set('type', typeFilter);

      const data = await apiFetch<{ items: NegotiationRecord[] }>(
        `/api/negotiations?${params.toString()}`,
      );
      setItems(data.items);
    } catch (err: any) {
      notify(err.message || 'Falha ao carregar negociações.', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeAgency, apiFetch, notify, search, stageFilter, typeFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => loadNegotiations(), 180);
    return () => window.clearTimeout(timer);
  }, [loadNegotiations]);

  const handleStageChange = async (neg: NegotiationRecord, nextStage: NegotiationStage) => {
    try {
      await apiFetch(`/api/negotiations/${neg.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ stage: nextStage }),
      });
      notify(`Negociação ${neg.code} movida para "${NEGOTIATION_STAGE_META[nextStage].label}".`, 'success');
      loadNegotiations();
    } catch (err: any) {
      notify(err.message || 'Erro ao mover negociação.', 'error');
    }
  };

  const handleConvertToContract = async (neg: NegotiationRecord) => {
    try {
      const res = await apiFetch<{ contract: { code: string } }>(
        `/api/negotiations/${neg.id}/convert-to-contract`,
        { method: 'POST' },
      );
      notify(`Contrato ${res.contract.code} gerado a partir da negociação ${neg.code}.`, 'success');
      loadNegotiations();
      if (onNavigate) onNavigate('contracts');
    } catch (err: any) {
      notify(err.message || 'Erro ao converter negociação em contrato.', 'error');
    }
  };

  const handleDelete = async (neg: NegotiationRecord) => {
    try {
      await apiFetch(`/api/negotiations/${neg.id}`, { method: 'DELETE' });
      notify(`Negociação ${neg.code} excluída.`, 'success');
      loadNegotiations();
    } catch (err: any) {
      notify(err.message || 'Erro ao excluir negociação.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por código ou observações..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="">Locação e Venda</option>
            <option value="rent">Locação</option>
            <option value="sale">Venda</option>
          </select>
          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="">Todas as etapas</option>
            {STAGES.map((st) => (
              <option key={st} value={st}>
                {NEGOTIATION_STAGE_META[st].label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              title="Funil Kanban"
              className={`p-1.5 rounded-md cursor-pointer ${
                viewMode === 'kanban'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              title="Lista em Tabela"
              className={`p-1.5 rounded-md cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500'
              }`}
            >
              <List className="h-4 w-4" />
            </button>
          </div>
          {canWrite && (
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-4 py-2.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Nova Negociação
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-14 px-6 text-center">
          <Handshake className="h-9 w-9 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
            Nenhuma negociação em andamento
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mb-5">
            Registre atendimentos, visitas e propostas comerciais vinculadas a imóveis e clientes
            interessados, com conversão direta em contrato.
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
              <Plus className="h-4 w-4" /> Iniciar Primeira Negociação
            </button>
          )}
        </div>
      ) : viewMode === 'kanban' ? (
        <div className="flex gap-4 overflow-x-auto pb-3">
          {STAGES.filter((st) => !stageFilter || st === stageFilter).map((stage) => {
            const stageItems = items.filter((i) => i.stage === stage);
            const meta = NEGOTIATION_STAGE_META[stage];
            return (
              <div
                key={stage}
                className="w-[290px] shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/70 p-3 flex flex-col gap-3"
              >
                <div className="flex items-center justify-between px-1">
                  <span className="font-display text-xs font-semibold text-slate-900 dark:text-white">
                    {meta.label}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {stageItems.length}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {stageItems.map((neg) => (
                    <div
                      key={neg.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                          {neg.code}
                        </span>
                        <span className="text-slate-500">
                          {neg.type === 'sale' ? 'Venda' : 'Locação'}
                        </span>
                      </div>

                      <div>
                        {canWrite ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEditing(neg);
                              setFormOpen(true);
                            }}
                            className="text-left text-xs font-semibold text-slate-900 dark:text-white hover:text-blue-600 cursor-pointer line-clamp-1"
                          >
                            {neg.propertyCode} · {neg.propertyTitle}
                          </button>
                        ) : (
                          <div className="text-left text-xs font-semibold text-slate-900 dark:text-white line-clamp-1">
                            {neg.propertyCode} · {neg.propertyTitle}
                          </div>
                        )}
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          Cliente: {neg.clientName}
                        </div>
                        {neg.brokerName && (
                          <div className="text-[11px] text-slate-400 truncate">
                            Corretor: {neg.brokerName}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                        <span className="font-mono font-semibold tabular-nums">
                          {formatCurrencyBRL(neg.proposedValueCents)}
                        </span>
                        {!neg.convertedContractId && canWrite && (
                          <select
                            aria-label="Alterar etapa"
                            value={neg.stage}
                            onChange={(e) =>
                              handleStageChange(neg, e.target.value as NegotiationStage)
                            }
                            className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-1.5 py-1 text-[11px]"
                          >
                            {STAGES.map((st) => (
                              <option key={st} value={st}>
                                {NEGOTIATION_STAGE_META[st].label}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      {!neg.convertedContractId &&
                        canConvertToContract &&
                        ['proposal', 'analysis', 'approved'].includes(neg.stage) && (
                          <button
                            type="button"
                            onClick={() => handleConvertToContract(neg)}
                            className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-[#0B1528] hover:bg-[#13223F] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-[11px] font-medium py-1.5 cursor-pointer"
                          >
                            <FileSignature className="h-3.5 w-3.5" /> Converter em Contrato
                          </button>
                        )}
                    </div>
                  ))}
                  {stageItems.length === 0 && (
                    <div className="py-6 text-center text-[11px] text-slate-400">
                      Sem negociações nesta etapa
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-slate-500">
                  <th className="py-3 px-4 text-left font-medium">Código</th>
                  <th className="py-3 px-4 text-left font-medium">Imóvel</th>
                  <th className="py-3 px-4 text-left font-medium">Cliente</th>
                  <th className="py-3 px-4 text-left font-medium">Etapa</th>
                  <th className="py-3 px-4 text-right font-medium">Valor Proposto</th>
                  <th className="py-3 px-4 text-left font-medium">Previsão</th>
                  <th className="py-3 px-4 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((neg) => {
                  const meta = NEGOTIATION_STAGE_META[neg.stage];
                  return (
                    <tr key={neg.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono font-semibold text-blue-600 dark:text-blue-400">
                        {neg.code}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {neg.propertyCode} · {neg.propertyTitle}
                        </div>
                        <div className="text-[11px] text-slate-500">{neg.propertyLocation}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div>{neg.clientName}</div>
                        <div className="text-[11px] text-slate-500">{neg.brokerName || 'Sem corretor'}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium ${meta?.className}`}
                        >
                          {meta?.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium">
                        {formatCurrencyBRL(neg.proposedValueCents)}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                        {formatDateBR(neg.expectedCloseDate)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {!neg.convertedContractId && canConvertToContract && (
                            <button
                              type="button"
                              onClick={() => handleConvertToContract(neg)}
                              title="Converter em Contrato"
                              className="rounded-md bg-slate-900 dark:bg-blue-600 text-white px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                            >
                              Gerar Contrato
                            </button>
                          )}
                          {canWrite && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditing(neg);
                                  setFormOpen(true);
                                }}
                                className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                              >
                                Editar
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(neg)}
                                className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 cursor-pointer"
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
        </div>
      )}

      {formOpen && (
        <NegotiationFormModal
          initial={editing}
          onClose={() => setFormOpen(false)}
          onSaved={() => {
            setFormOpen(false);
            loadNegotiations();
          }}
        />
      )}
    </div>
  );
}

function NegotiationFormModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: NegotiationRecord | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const [propertiesList, setPropertiesList] = useState<PropertyRecord[]>([]);
  const [peopleList, setPeopleList] = useState<PersonRecord[]>([]);
  const [code, setCode] = useState(initial?.code || '');
  const [propertyId, setPropertyId] = useState(initial?.propertyId ? String(initial.propertyId) : '');
  const [clientPersonId, setClientPersonId] = useState(
    initial?.clientPersonId ? String(initial.clientPersonId) : '',
  );
  const [brokerPersonId, setBrokerPersonId] = useState(
    initial?.brokerPersonId ? String(initial.brokerPersonId) : '',
  );
  const [type, setType] = useState<'rent' | 'sale'>(initial?.type || 'rent');
  const [stage, setStage] = useState<NegotiationStage>(initial?.stage || 'lead');
  const [proposedValue, setProposedValue] = useState(
    formatCentsForInput(initial?.proposedValueCents),
  );
  const [expectedCloseDate, setExpectedCloseDate] = useState(initial?.expectedCloseDate || '');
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        code: code.trim() || undefined,
        propertyId: Number(propertyId),
        clientPersonId: Number(clientPersonId),
        brokerPersonId: brokerPersonId ? Number(brokerPersonId) : null,
        type,
        stage,
        proposedValueCents: parseCurrencyToCents(proposedValue),
        expectedCloseDate: expectedCloseDate || null,
        notes: notes || null,
      };
      if (initial) {
        await apiFetch(`/api/negotiations/${initial.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        notify('Negociação atualizada.', 'success');
      } else {
        await apiFetch('/api/negotiations', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        notify('Negociação criada com sucesso.', 'success');
      }
      onSaved();
    } catch (err: any) {
      notify(err.message || 'Erro ao salvar negociação.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const brokers = peopleList.filter((p) => p.roles.includes('broker'));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-base font-semibold">
            {initial ? `Editar Negociação ${initial.code}` : 'Nova Negociação'}
          </h3>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Código (opcional)</label>
              <input
                type="text"
                value={code}
                disabled={Boolean(initial)}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="Automático"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono uppercase disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Modalidade *</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as 'rent' | 'sale')}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="rent">Locação</option>
                <option value="sale">Compra e Venda</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Etapa Atual *</label>
              <select
                value={stage}
                onChange={(e) => setStage(e.target.value as NegotiationStage)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {STAGES.map((st) => (
                  <option key={st} value={st}>
                    {NEGOTIATION_STAGE_META[st].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Imóvel *</label>
              <select
                required
                disabled={Boolean(initial)}
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
              >
                <option value="">Selecione um imóvel...</option>
                {propertiesList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.internalCode} — {p.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Cliente Interessado *</label>
              <select
                required
                disabled={Boolean(initial)}
                value={clientPersonId}
                onChange={(e) => setClientPersonId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
              >
                <option value="">Selecione uma pessoa...</option>
                {peopleList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Corretor Responsável</label>
              <select
                value={brokerPersonId}
                onChange={(e) => setBrokerPersonId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">Não definido</option>
                {(brokers.length > 0 ? brokers : peopleList).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Valor Proposto (R$)</label>
              <input
                type="text"
                value={proposedValue}
                onChange={(e) => setProposedValue(e.target.value)}
                placeholder="2.400,00"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Previsão de Fechamento</label>
              <input
                type="date"
                value={expectedCloseDate}
                onChange={(e) => setExpectedCloseDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Observações e Contrapropostas</label>
            <textarea
              rows={3}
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
              {saving ? 'Salvando...' : initial ? 'Salvar Alterações' : 'Criar Negociação'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
