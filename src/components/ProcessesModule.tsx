import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckSquare,
  ClipboardList,
  Edit3,
  Eye,
  FolderOpen,
  LayoutGrid,
  List,
  MessageSquare,
  Plus,
  Search,
  Settings2,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  DOCUMENT_CATEGORY_LABELS,
  formatDateBR,
  formatDateTimeBR,
  PROCESS_PRIORITY_META,
  PROCESS_STATUS_LABELS,
} from '../lib/formatters';
import {
  ContractRecord,
  PersonRecord,
  ProcessChecklistItem,
  ProcessRecord,
  ProcessStageRecord,
  PropertyRecord,
} from '../types/erp';

const PROCESS_TYPES = [
  'Locação',
  'Venda',
  'Análise Cadastral',
  'Análise Documental',
  'Aprovação de Proposta',
  'Elaboração de Contrato',
  'Renovação Contratual',
  'Encerramento de Contrato',
];

const STATUS_STYLE_MAP: Record<string, string> = {
  open: 'text-slate-700 bg-slate-100 border-slate-200 dark:text-slate-300 dark:bg-slate-800 dark:border-slate-700',
  in_progress:
    'text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-400 dark:bg-blue-950/50 dark:border-blue-800/60',
  blocked:
    'text-rose-700 bg-rose-50 border-rose-200 dark:text-rose-400 dark:bg-rose-950/50 dark:border-rose-800/60',
  completed:
    'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-400 dark:bg-emerald-950/50 dark:border-emerald-800/60',
  cancelled:
    'text-slate-500 bg-slate-100 border-slate-200 dark:text-slate-400 dark:bg-slate-800/70 dark:border-slate-700',
};

const SUGGESTED_CHECKLISTS: Record<string, string[]> = {
  Locação: [
    'Receber documentos pessoais do pretendente e fiador',
    'Consultar certidões e comprovação de renda',
    'Aprovar ficha cadastral junto ao proprietário',
    'Emitir minuta do contrato de locação',
    'Realizar vistoria inicial com registro fotográfico',
  ],
  Venda: [
    'Conferir matrícula atualizada e ônus do imóvel',
    'Validar certidões negativas dos vendedores',
    'Aprovar proposta formal e sinal',
    'Elaborar contrato de compra e venda',
    'Acompanhar lavratura de escritura / financiamento',
  ],
  'Análise Cadastral': [
    'Validar RG/CNH e CPF/CNPJ',
    'Conferir comprovante de residência atualizado',
    'Analisar comprovantes de renda / IR',
  ],
  'Análise Documental': [
    'Verificar validade das certidões',
    'Conferir procurações e poderes de assinatura',
    'Arquivar cópias autenticadas no repositório',
  ],
};

interface ProcessDetailPayload {
  process: ProcessRecord;
  comments: {
    id: number;
    comment: string;
    createdAt: string;
    authorName: string | null;
  }[];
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
}

export function ProcessesModule({ createSignal = 0 }: { createSignal?: number }) {
  const { activeAgency, apiFetch, can } = useAuth();
  const { notify } = useToast();

  const [stages, setStages] = useState<ProcessStageRecord[]>([]);
  const [items, setItems] = useState<ProcessRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [viewMode, setViewMode] = useState<'kanban' | 'table'>('kanban');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ProcessRecord | null>(null);
  const [stagesModalOpen, setStagesModalOpen] = useState(false);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<ProcessDetailPayload | null>(null);

  const canManageStages = can('processes_write');
  const canEdit = can('processes_write');

  useEffect(() => {
    if (createSignal > 0) {
      setEditing(null);
      setFormOpen(true);
    }
  }, [createSignal]);

  const loadProcesses = useCallback(async () => {
    if (!activeAgency) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      if (priorityFilter) params.set('priority', priorityFilter);
      if (typeFilter) params.set('type', typeFilter);

      const data = await apiFetch<{
        stages: ProcessStageRecord[];
        items: ProcessRecord[];
      }>(`/api/processes?${params.toString()}`);

      setStages(data.stages);
      setItems(data.items);
    } catch (err: any) {
      notify(err.message || 'Falha ao carregar processos administrativos.', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeAgency, apiFetch, notify, priorityFilter, search, statusFilter, typeFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => loadProcesses(), 180);
    return () => window.clearTimeout(timer);
  }, [loadProcesses]);

  const openDetail = async (id: number) => {
    setDetailOpen(true);
    setDetailLoading(true);
    try {
      const data = await apiFetch<ProcessDetailPayload>(`/api/processes/${id}`);
      setDetailData(data);
    } catch (err: any) {
      notify(err.message || 'Erro ao carregar ficha do processo.', 'error');
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleQuickStageChange = async (proc: ProcessRecord, stageCode: string) => {
    try {
      await apiFetch(`/api/processes/${proc.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ stageCode }),
      });
      const stageName = stages.find((s) => s.code === stageCode)?.name || stageCode;
      notify(`Processo ${proc.processNumber} movido para "${stageName}".`, 'success');
      loadProcesses();
      if (detailData?.process.id === proc.id) {
        openDetail(proc.id);
      }
    } catch (err: any) {
      notify(err.message || 'Erro ao atualizar etapa.', 'error');
    }
  };

  const handleDelete = async (proc: ProcessRecord) => {
    try {
      await apiFetch(`/api/processes/${proc.id}`, { method: 'DELETE' });
      notify(`Processo ${proc.processNumber} excluído.`, 'success');
      if (detailData?.process.id === proc.id) {
        setDetailOpen(false);
        setDetailData(null);
      }
      loadProcesses();
    } catch (err: any) {
      notify(err.message || 'Não foi possível excluir o processo.', 'error');
    }
  };

  const stageLabel = (code: string) => stages.find((s) => s.code === code)?.name || code;

  return (
    <div className="space-y-5">
      {/* Barra de filtros e ações */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[210px] max-w-xs">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por número, título ou tipo..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium"
          >
            <option value="">Todos os tipos</option>
            {PROCESS_TYPES.map((tp) => (
              <option key={tp} value={tp}>
                {tp}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium"
          >
            <option value="">Todos os status</option>
            {Object.entries(PROCESS_STATUS_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium"
          >
            <option value="">Todas as prioridades</option>
            {Object.entries(PROCESS_PRIORITY_META).map(([k, meta]) => (
              <option key={k} value={k}>
                {meta.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              title="Quadro por Etapas"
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

          {canManageStages && (
            <button
              type="button"
              onClick={() => setStagesModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium cursor-pointer"
            >
              <Settings2 className="h-3.5 w-3.5" /> Etapas
            </button>
          )}

          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-4 py-2.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Novo Processo
            </button>
          )}
        </div>
      </div>

      {/* Conteúdo principal */}
      {loading ? (
        <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-14 px-6 text-center">
          <ClipboardList className="h-9 w-9 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
            Nenhum processo administrativo registrado
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mb-5">
            Controle fluxos internos de análise cadastral, conferência documental, elaboração de
            minutas e encerramento de contratos com checklists e histórico auditável.
          </p>
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-4 py-2 cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Abrir Primeiro Processo
            </button>
          )}
        </div>
      ) : viewMode === 'kanban' ? (
        <div className="flex gap-4 overflow-x-auto pb-3">
          {stages.map((stage) => {
            const stageItems = items.filter((p) => p.stageCode === stage.code);
            return (
              <div
                key={stage.id}
                className="w-[300px] shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/70 p-3 flex flex-col gap-3"
              >
                <div className="flex items-center justify-between px-1">
                  <span className="font-display text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {stage.name}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                    {stageItems.length}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {stageItems.map((proc) => {
                    const pMeta = PROCESS_PRIORITY_META[proc.priority];
                    const totalChk = proc.checklistJson?.length || 0;
                    const doneChk = proc.checklistJson?.filter((c) => c.done).length || 0;

                    return (
                      <div
                        key={proc.id}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                            {proc.processNumber}
                          </span>
                          <span
                            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${pMeta?.className}`}
                          >
                            {pMeta?.label}
                          </span>
                        </div>

                        <div>
                          <button
                            type="button"
                            onClick={() => openDetail(proc.id)}
                            className="text-left text-xs font-semibold text-slate-900 dark:text-white hover:text-blue-600 cursor-pointer line-clamp-2"
                          >
                            {proc.title}
                          </button>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {proc.type}
                          </div>
                        </div>

                        <div className="text-[11px] text-slate-500 space-y-0.5">
                          {proc.personName && <div className="truncate">Pessoa: {proc.personName}</div>}
                          {proc.propertyCode && (
                            <div className="truncate">
                              Imóvel: {proc.propertyCode} · {proc.propertyTitle}
                            </div>
                          )}
                          {proc.contractCode && (
                            <div className="font-mono truncate">Contrato: {proc.contractCode}</div>
                          )}
                          {proc.assigneeName && (
                            <div className="truncate text-slate-400">
                              Resp.: {proc.assigneeName}
                            </div>
                          )}
                        </div>

                        {totalChk > 0 && (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10px] text-slate-500">
                              <span>Checklist</span>
                              <span className="font-mono tabular-nums">
                                {doneChk}/{totalChk}
                              </span>
                            </div>
                            <div className="h-1.5 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div
                                className="h-full bg-blue-600 transition-all"
                                style={{
                                  width: `${Math.round((doneChk / totalChk) * 100)}%`,
                                }}
                              />
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                          <span
                            className={`rounded border px-1.5 py-0.5 font-medium ${
                              STATUS_STYLE_MAP[proc.status] || ''
                            }`}
                          >
                            {PROCESS_STATUS_LABELS[proc.status] || proc.status}
                          </span>
                          {canEdit && (
                            <select
                              aria-label="Mover etapa"
                              value={proc.stageCode}
                              onChange={(e) => handleQuickStageChange(proc, e.target.value)}
                              className="max-w-[130px] rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-1.5 py-1 text-[11px]"
                            >
                              {stages.map((st) => (
                                <option key={st.code} value={st.code}>
                                  {st.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>

                        {proc.dueDate && (
                          <div className="text-[10px] font-mono text-slate-400">
                            Prazo: {formatDateBR(proc.dueDate)}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {stageItems.length === 0 && (
                    <div className="py-6 text-center text-[11px] text-slate-400">
                      Nenhum processo nesta etapa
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
                  <th className="py-3 px-4 text-left font-medium">Número</th>
                  <th className="py-3 px-4 text-left font-medium">Processo e Tipo</th>
                  <th className="py-3 px-4 text-left font-medium">Vínculos</th>
                  <th className="py-3 px-4 text-left font-medium">Etapa Atual</th>
                  <th className="py-3 px-4 text-left font-medium">Status / Prioridade</th>
                  <th className="py-3 px-4 text-left font-medium">Prazo</th>
                  <th className="py-3 px-4 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((proc) => {
                  const pMeta = PROCESS_PRIORITY_META[proc.priority];
                  const totalChk = proc.checklistJson?.length || 0;
                  const doneChk = proc.checklistJson?.filter((c) => c.done).length || 0;

                  return (
                    <tr key={proc.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openDetail(proc.id)}
                          className="hover:underline cursor-pointer"
                        >
                          {proc.processNumber}
                        </button>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-white">{proc.title}</div>
                        <div className="text-[11px] text-slate-500">
                          {proc.type}
                          {totalChk > 0 && ` · Checklist ${doneChk}/${totalChk}`}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[11px] text-slate-600 dark:text-slate-300">
                        <div>{proc.personName || '—'}</div>
                        <div className="text-slate-400">
                          {proc.propertyCode || proc.contractCode || 'Sem imóvel/contrato'}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-medium">{stageLabel(proc.stageCode)}</td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                              STATUS_STYLE_MAP[proc.status] || ''
                            }`}
                          >
                            {PROCESS_STATUS_LABELS[proc.status] || proc.status}
                          </span>
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${pMeta?.className}`}
                          >
                            {pMeta?.label}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {formatDateBR(proc.dueDate)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openDetail(proc.id)}
                            title="Visualizar ficha"
                            className="p-1.5 rounded-md text-slate-500 hover:text-blue-600 cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditing(proc);
                                setFormOpen(true);
                              }}
                              title="Editar"
                              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {canManageStages && (
                            <button
                              type="button"
                              onClick={() => handleDelete(proc)}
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
        </div>
      )}

      {formOpen && (
        <ProcessFormModal
          initial={editing}
          stages={stages}
          onClose={() => setFormOpen(false)}
          onSaved={() => {
            setFormOpen(false);
            loadProcesses();
            if (editing && detailData?.process.id === editing.id) {
              openDetail(editing.id);
            }
          }}
        />
      )}

      {stagesModalOpen && (
        <StagesConfigModal
          stages={stages}
          onClose={() => setStagesModalOpen(false)}
          onChanged={loadProcesses}
        />
      )}

      {detailOpen && (
        <ProcessDetailDrawer
          loading={detailLoading}
          detail={detailData}
          stages={stages}
          canEdit={canEdit}
          canDelete={canManageStages}
          onClose={() => {
            setDetailOpen(false);
            setDetailData(null);
          }}
          onEdit={(proc) => {
            setEditing(proc);
            setFormOpen(true);
          }}
          onDelete={handleDelete}
          onRefresh={(id) => {
            openDetail(id);
            loadProcesses();
          }}
        />
      )}
    </div>
  );
}

function ProcessFormModal({
  initial,
  stages,
  onClose,
  onSaved,
}: {
  initial: ProcessRecord | null;
  stages: ProcessStageRecord[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const [peopleList, setPeopleList] = useState<PersonRecord[]>([]);
  const [propertiesList, setPropertiesList] = useState<PropertyRecord[]>([]);
  const [contractsList, setContractsList] = useState<ContractRecord[]>([]);

  const [processNumber, setProcessNumber] = useState(initial?.processNumber || '');
  const [type, setType] = useState(initial?.type || 'Locação');
  const [title, setTitle] = useState(initial?.title || '');
  const [stageCode, setStageCode] = useState(initial?.stageCode || stages[0]?.code || 'triagem');
  const [status, setStatus] = useState<ProcessRecord['status']>(initial?.status || 'open');
  const [priority, setPriority] = useState<ProcessRecord['priority']>(initial?.priority || 'medium');
  const [dueDate, setDueDate] = useState(initial?.dueDate || '');
  const [personId, setPersonId] = useState(initial?.personId ? String(initial.personId) : '');
  const [propertyId, setPropertyId] = useState(initial?.propertyId ? String(initial.propertyId) : '');
  const [contractId, setContractId] = useState(initial?.contractId ? String(initial.contractId) : '');
  const [assigneePersonId, setAssigneePersonId] = useState(
    initial?.assigneePersonId ? String(initial.assigneePersonId) : '',
  );
  const [checklist, setChecklist] = useState<ProcessChecklistItem[]>(
    initial?.checklistJson?.length
      ? initial.checklistJson
      : [
          { id: 'chk_1', label: 'Receber documentação completa', done: false },
          { id: 'chk_2', label: 'Validar assinatura das partes', done: false },
        ],
  );
  const [newCheckLabel, setNewCheckLabel] = useState('');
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

  const applySuggestedChecklist = () => {
    const template = SUGGESTED_CHECKLISTS[type];
    if (!template) {
      notify('Não há checklist modelo específico para este tipo.', 'info');
      return;
    }
    setChecklist(
      template.map((label, idx) => ({
        id: `chk_tpl_${Date.now()}_${idx}`,
        label,
        done: false,
      })),
    );
  };

  const addCheckItem = () => {
    const clean = newCheckLabel.trim();
    if (!clean) return;
    setChecklist((prev) => [...prev, { id: `chk_${Date.now()}`, label: clean, done: false }]);
    setNewCheckLabel('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        processNumber: processNumber.trim() || undefined,
        type,
        title: title.trim(),
        stageCode,
        status,
        priority,
        dueDate: dueDate || null,
        personId: personId ? Number(personId) : null,
        propertyId: propertyId ? Number(propertyId) : null,
        contractId: contractId ? Number(contractId) : null,
        assigneePersonId: assigneePersonId ? Number(assigneePersonId) : null,
        checklistJson: checklist,
        notes: notes || null,
      };

      if (initial) {
        await apiFetch(`/api/processes/${initial.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        notify('Processo atualizado com sucesso.', 'success');
      } else {
        await apiFetch('/api/processes', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        notify('Processo administrativo aberto.', 'success');
      }
      onSaved();
    } catch (err: any) {
      notify(err.message || 'Erro ao salvar processo.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const staffCandidates = peopleList.filter(
    (p) => p.roles.includes('employee') || p.roles.includes('broker'),
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-base font-semibold">
            {initial ? `Editar Processo ${initial.processNumber}` : 'Novo Processo Administrativo'}
          </h3>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Número (opcional)</label>
              <input
                type="text"
                disabled={Boolean(initial)}
                value={processNumber}
                onChange={(e) => setProcessNumber(e.target.value.toUpperCase())}
                placeholder="Automático"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono uppercase disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Tipo de Processo *</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {PROCESS_TYPES.map((tp) => (
                  <option key={tp} value={tp}>
                    {tp}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Título do Processo *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Análise de ficha - Locação Apt 402"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Etapa</label>
              <select
                value={stageCode}
                onChange={(e) => setStageCode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {stages.map((st) => (
                  <option key={st.code} value={st.code}>
                    {st.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ProcessRecord['status'])}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {Object.entries(PROCESS_STATUS_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Prioridade</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as ProcessRecord['priority'])}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {Object.entries(PROCESS_PRIORITY_META).map(([k, meta]) => (
                  <option key={k} value={k}>
                    {meta.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Prazo Limite</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div>
              <label className="block text-xs font-medium mb-1">Pessoa / Cliente</label>
              <select
                value={personId}
                onChange={(e) => setPersonId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">Sem vínculo direto</option>
                {peopleList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Responsável Interno</label>
              <select
                value={assigneePersonId}
                onChange={(e) => setAssigneePersonId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">Não atribuído</option>
                {(staffCandidates.length > 0 ? staffCandidates : peopleList).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Imóvel Relacionado</label>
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
              <label className="block text-xs font-medium mb-1">Contrato Relacionado</label>
              <select
                value={contractId}
                onChange={(e) => setContractId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">Sem contrato</option>
                {contractsList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.propertyTitle || 'Contrato'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Checklist */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium">Checklist de Conferência</label>
              {SUGGESTED_CHECKLISTS[type] && (
                <button
                  type="button"
                  onClick={applySuggestedChecklist}
                  className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Carregar etapas modelo ({type})
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              {checklist.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setChecklist((prev) =>
                        prev.map((c) => (c.id === item.id ? { ...c, done: !c.done } : c)),
                      )
                    }
                    className="flex items-center gap-2 text-left flex-1 cursor-pointer"
                  >
                    {item.done ? (
                      <CheckSquare className="h-4 w-4 text-blue-600 shrink-0" />
                    ) : (
                      <Square className="h-4 w-4 text-slate-400 shrink-0" />
                    )}
                    <span className={item.done ? 'line-through text-slate-400' : ''}>
                      {item.label}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setChecklist((prev) => prev.filter((c) => c.id !== item.id))}
                    className="text-slate-400 hover:text-rose-600 p-1"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={newCheckLabel}
                onChange={(e) => setNewCheckLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCheckItem();
                  }
                }}
                placeholder="Adicionar tarefa ao checklist..."
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={addCheckItem}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Adicionar
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Observações Internas</label>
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
              {saving ? 'Salvando...' : initial ? 'Salvar Alterações' : 'Abrir Processo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function StagesConfigModal({
  stages,
  onClose,
  onChanged,
}: {
  stages: ProcessStageRecord[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const { apiFetch } = useAuth();
  const { notify } = useToast();
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return;
    setSaving(true);
    try {
      await apiFetch('/api/processes/stages', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim() }),
      });
      setName('');
      notify('Etapa personalizada adicionada.', 'success');
      onChanged();
    } catch (err: any) {
      notify(err.message || 'Erro ao adicionar etapa.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (stage: ProcessStageRecord) => {
    try {
      await apiFetch(`/api/processes/stages/${stage.id}`, { method: 'DELETE' });
      notify(`Etapa "${stage.name}" removida.`, 'success');
      onChanged();
    } catch (err: any) {
      notify(err.message || 'Não foi possível remover a etapa.', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-base font-semibold">Etapas do Fluxo de Processos</h3>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
            {stages.map((st) => (
              <div key={st.id} className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                <div>
                  <div className="font-medium text-slate-900 dark:text-white">{st.name}</div>
                  <div className="text-[11px] font-mono text-slate-400">{st.code}</div>
                </div>
                {st.isSystem ? (
                  <span className="text-[11px] text-slate-400">Padrão</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleDelete(st)}
                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    title="Excluir etapa"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={handleAdd} className="flex gap-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nova etapa (ex.: Vistoria de Entrega)"
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={saving || name.trim().length < 2}
              className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium px-4 py-2 cursor-pointer"
            >
              Adicionar
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

function ProcessDetailDrawer({
  loading,
  detail,
  stages,
  canEdit,
  canDelete,
  onClose,
  onEdit,
  onDelete,
  onRefresh,
}: {
  loading: boolean;
  detail: ProcessDetailPayload | null;
  stages: ProcessStageRecord[];
  canEdit: boolean;
  canDelete: boolean;
  onClose: () => void;
  onEdit: (proc: ProcessRecord) => void;
  onDelete: (proc: ProcessRecord) => void;
  onRefresh: (id: number) => void;
}) {
  const { apiFetch } = useAuth();
  const { notify } = useToast();
  const [commentText, setCommentText] = useState('');
  const [newItemLabel, setNewItemLabel] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  const toggleChecklistItem = async (itemId: string) => {
    if (!detail || !canEdit) return;
    const nextList = detail.process.checklistJson.map((item) =>
      item.id === itemId ? { ...item, done: !item.done } : item,
    );
    try {
      await apiFetch(`/api/processes/${detail.process.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ checklistJson: nextList }),
      });
      onRefresh(detail.process.id);
    } catch (err: any) {
      notify(err.message || 'Falha ao atualizar checklist.', 'error');
    }
  };

  const addChecklistItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !canEdit || !newItemLabel.trim()) return;
    const nextList = [
      ...(detail.process.checklistJson || []),
      { id: `chk_${Date.now()}`, label: newItemLabel.trim(), done: false },
    ];
    try {
      await apiFetch(`/api/processes/${detail.process.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ checklistJson: nextList }),
      });
      setNewItemLabel('');
      onRefresh(detail.process.id);
    } catch (err: any) {
      notify(err.message || 'Erro ao adicionar tarefa.', 'error');
    }
  };

  const handleStageOrStatus = async (patch: Record<string, string>) => {
    if (!detail || !canEdit) return;
    try {
      await apiFetch(`/api/processes/${detail.process.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      notify('Processo atualizado.', 'success');
      onRefresh(detail.process.id);
    } catch (err: any) {
      notify(err.message || 'Erro ao atualizar processo.', 'error');
    }
  };

  const submitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !commentText.trim()) return;
    setSubmittingComment(true);
    try {
      await apiFetch(`/api/processes/${detail.process.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ comment: commentText.trim() }),
      });
      setCommentText('');
      onRefresh(detail.process.id);
    } catch (err: any) {
      notify(err.message || 'Erro ao registrar comentário.', 'error');
    } finally {
      setSubmittingComment(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-[2px]">
      <div className="w-full max-w-2xl h-full overflow-y-auto bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col">
        <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
              {detail?.process.processNumber || 'Processo'}
            </span>
            <h3 className="font-display text-base font-semibold truncate">
              {detail?.process.title || 'Carregando...'}
            </h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {detail && canEdit && (
              <button
                type="button"
                onClick={() => onEdit(detail.process)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                Editar
              </button>
            )}
            {detail && canDelete && (
              <button
                type="button"
                onClick={() => onDelete(detail.process)}
                className="rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 px-2.5 py-1.5 text-xs font-medium cursor-pointer"
              >
                Excluir
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {loading || !detail ? (
          <div className="p-6 space-y-4">
            <div className="h-24 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
            <div className="h-40 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
          </div>
        ) : (
          <div className="p-6 space-y-6 text-xs">
            {/* Controles rápidos de etapa/status */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4">
              <div>
                <span className="text-slate-500 block mb-1">Etapa Atual</span>
                <select
                  disabled={!canEdit}
                  value={detail.process.stageCode}
                  onChange={(e) => handleStageOrStatus({ stageCode: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium"
                >
                  {stages.map((st) => (
                    <option key={st.code} value={st.code}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Status</span>
                <select
                  disabled={!canEdit}
                  value={detail.process.status}
                  onChange={(e) => handleStageOrStatus({ status: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium"
                >
                  {Object.entries(PROCESS_STATUS_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Prazo</span>
                <div className="font-mono text-sm font-medium pt-1">
                  {formatDateBR(detail.process.dueDate)}
                </div>
              </div>
            </div>

            {detail.process.notes && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 bg-slate-50/50 dark:bg-slate-950/30">
                <div className="text-[11px] font-medium text-slate-500 mb-1">Observações</div>
                <p className="text-slate-700 dark:text-slate-300 whitespace-pre-line">
                  {detail.process.notes}
                </p>
              </div>
            )}

            {/* Checklist interativo */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-display text-sm font-semibold">
                  Checklist ({detail.process.checklistJson?.filter((c) => c.done).length || 0}/
                  {detail.process.checklistJson?.length || 0})
                </h4>
              </div>
              <div className="space-y-1.5">
                {(detail.process.checklistJson || []).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => toggleChecklistItem(item.id)}
                    className="w-full flex items-center gap-2.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                  >
                    {item.done ? (
                      <CheckSquare className="h-4 w-4 text-blue-600 shrink-0" />
                    ) : (
                      <Square className="h-4 w-4 text-slate-400 shrink-0" />
                    )}
                    <span className={item.done ? 'line-through text-slate-400' : 'font-medium'}>
                      {item.label}
                    </span>
                  </button>
                ))}
              </div>
              {canEdit && (
                <form onSubmit={addChecklistItem} className="flex gap-2">
                  <input
                    type="text"
                    value={newItemLabel}
                    onChange={(e) => setNewItemLabel(e.target.value)}
                    placeholder="Novo item no checklist..."
                    className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Adicionar
                  </button>
                </form>
              )}
            </div>

            {/* Documentos vinculados */}
            <div className="space-y-2.5">
              <h4 className="font-display text-sm font-semibold flex items-center gap-2">
                <FolderOpen className="h-4 w-4 text-slate-400" />
                Documentos Vinculados ({detail.documents.length})
              </h4>
              {detail.documents.length === 0 ? (
                <p className="text-slate-500">
                  Nenhum arquivo anexado a este processo. Envie anexos no módulo de Documentos.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {detail.documents.map((doc) => (
                    <div key={doc.id} className="px-3.5 py-2.5 flex items-center justify-between">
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
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Comentários internos */}
            <div className="space-y-3">
              <h4 className="font-display text-sm font-semibold flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-slate-400" />
                Comentários Internos ({detail.comments.length})
              </h4>
              <div className="space-y-2 max-h-52 overflow-y-auto">
                {detail.comments.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/70 dark:bg-slate-950/40"
                  >
                    <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {c.authorName || 'Equipe'}
                      </span>
                      <span className="font-mono">{formatDateTimeBR(c.createdAt)}</span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-200 whitespace-pre-line">
                      {c.comment}
                    </p>
                  </div>
                ))}
                {detail.comments.length === 0 && (
                  <p className="text-slate-500">Sem comentários registrados.</p>
                )}
              </div>

              <form onSubmit={submitComment} className="flex gap-2">
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Registrar parecer ou atualização interna..."
                  className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={submittingComment || !commentText.trim()}
                  className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white px-4 py-2 font-medium cursor-pointer"
                >
                  Enviar
                </button>
              </form>
            </div>

            {/* Histórico */}
            <div className="space-y-2.5">
              <h4 className="font-display text-sm font-semibold">Histórico de Movimentações</h4>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg max-h-56 overflow-y-auto">
                {detail.history.map((h) => (
                  <div key={h.id} className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                    <div>
                      <div>{h.description}</div>
                      <div className="text-slate-400 mt-0.5">{h.actorName || 'Sistema'}</div>
                    </div>
                    <span className="font-mono text-slate-400 shrink-0">
                      {formatDateTimeBR(h.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
