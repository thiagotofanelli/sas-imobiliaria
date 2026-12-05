import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ArrowUpDown,
  Bath,
  BedDouble,
  Building2,
  Car,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  ImagePlus,
  LayoutGrid,
  List,
  MapPin,
  Maximize2,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  formatCentsForInput,
  formatCurrencyBRL,
  formatDateTimeBR,
  formatDocument,
  parseCurrencyToCents,
  PROPERTY_PURPOSE_LABELS,
  PROPERTY_STATUS_META,
  PROPERTY_TYPES,
} from '../lib/formatters';
import {
  PersonRecord,
  PropertyPhotoRecord,
  PropertyPurpose,
  PropertyRecord,
  PropertyStatus,
} from '../types/erp';

interface PropertyDetailPayload {
  property: PropertyRecord;
  photos: PropertyPhotoRecord[];
  owner: PersonRecord | null;
  broker: PersonRecord | null;
  negotiations: any[];
  contracts: any[];
  history: {
    id: number;
    eventType: string;
    description: string;
    changesJson: any;
    createdAt: string;
    actorName: string | null;
  }[];
}

interface PropertiesModuleProps {
  createSignal?: number;
}

export function PropertiesModule({ createSignal = 0 }: PropertiesModuleProps) {
  const { activeAgency, apiFetch, can } = useAuth();
  const { notify } = useToast();
  const canWrite = can('properties_write');
  const canDelete = can('properties_delete');

  const [items, setItems] = useState<PropertyRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [purposeFilter, setPurposeFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [showArchived, setShowArchived] = useState(false);
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [sortBy, setSortBy] = useState<'createdAt' | 'internalCode' | 'rentPriceCents' | 'salePriceCents'>('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editingDetail, setEditingDetail] = useState<PropertyDetailPayload | null>(null);
  const [detailView, setDetailView] = useState<PropertyDetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<'overview' | 'relations' | 'history'>('overview');
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);

  useEffect(() => {
    if (createSignal > 0 && canWrite) {
      setEditingDetail(null);
      setFormOpen(true);
    }
  }, [createSignal, canWrite]);

  const loadProperties = useCallback(async () => {
    if (!activeAgency) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '12',
        sortBy,
        sortDir,
        archived: String(showArchived),
      });
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      if (purposeFilter) params.set('purpose', purposeFilter);
      if (typeFilter) params.set('propertyType', typeFilter);

      const data = await apiFetch<{
        items: PropertyRecord[];
        total: number;
        totalPages: number;
      }>(`/api/properties?${params.toString()}`);

      setItems(data.items);
      setTotal(data.total);
      setTotalPages(data.totalPages);
    } catch (err: any) {
      notify(err.message || 'Falha ao carregar imóveis.', 'error');
    } finally {
      setLoading(false);
    }
  }, [
    activeAgency,
    apiFetch,
    notify,
    page,
    purposeFilter,
    search,
    showArchived,
    sortBy,
    sortDir,
    statusFilter,
    typeFilter,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadProperties();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadProperties]);

  const openPropertyPage = async (propertyId: number) => {
    setDetailLoading(true);
    setDetailTab('overview');
    setActivePhotoIndex(0);
    try {
      const payload = await apiFetch<PropertyDetailPayload>(`/api/properties/${propertyId}`);
      setDetailView(payload);
    } catch (err: any) {
      notify(err.message || 'Erro ao carregar página do imóvel.', 'error');
    } finally {
      setDetailLoading(false);
    }
  };

  const openEditForProperty = async (propertyId: number) => {
    try {
      const payload = await apiFetch<PropertyDetailPayload>(`/api/properties/${propertyId}`);
      setEditingDetail(payload);
      setFormOpen(true);
    } catch (err: any) {
      notify(err.message || 'Erro ao carregar imóvel para edição.', 'error');
    }
  };

  const handleArchiveToggle = async (prop: PropertyRecord, restore: boolean) => {
    try {
      await apiFetch(`/api/properties/${prop.id}/archive`, {
        method: 'POST',
        body: JSON.stringify({ restore }),
      });
      notify(
        restore ? `Imóvel ${prop.internalCode} restaurado.` : `Imóvel ${prop.internalCode} arquivado.`,
        'success',
      );
      if (detailView?.property.id === prop.id) {
        setDetailView(null);
      }
      loadProperties();
    } catch (err: any) {
      notify(err.message || 'Falha ao atualizar arquivamento.', 'error');
    }
  };

  const handleDelete = async (prop: PropertyRecord) => {
    try {
      await apiFetch(`/api/properties/${prop.id}`, { method: 'DELETE' });
      notify(`Imóvel ${prop.internalCode} excluído.`, 'success');
      if (detailView?.property.id === prop.id) {
        setDetailView(null);
      }
      loadProperties();
    } catch (err: any) {
      notify(err.message || 'Não foi possível excluir o imóvel.', 'error');
    }
  };

  const toggleSort = (col: 'createdAt' | 'internalCode' | 'rentPriceCents' | 'salePriceCents') => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir('asc');
    }
  };

  // Página individual do imóvel
  if (detailLoading || detailView) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setDetailView(null)}
            className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer w-fit"
          >
            <ArrowLeft className="h-4 w-4" /> Voltar para Carteira de Imóveis
          </button>

          {detailView && (canWrite || canDelete) && (
            <div className="flex items-center gap-2">
              {canWrite && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingDetail(detailView);
                    setFormOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" /> Editar Imóvel
                </button>
              )}
              {canDelete && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      handleArchiveToggle(detailView.property, Boolean(detailView.property.archivedAt))
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {detailView.property.archivedAt ? (
                      <>
                        <ArchiveRestore className="h-3.5 w-3.5" /> Restaurar
                      </>
                    ) : (
                      <>
                        <Archive className="h-3.5 w-3.5" /> Arquivar
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(detailView.property)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 px-3 py-2 text-xs font-medium hover:bg-rose-100 dark:hover:bg-rose-950/60 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Excluir
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {detailLoading ? (
          <div className="h-96 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
        ) : (
          detailView && (
            <div className="space-y-6">
              {/* Cabeçalho do Imóvel */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs mb-2">
                      <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                        {detailView.property.internalCode}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="text-slate-600 dark:text-slate-400">
                        {detailView.property.propertyType}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="text-slate-600 dark:text-slate-400">
                        {PROPERTY_PURPOSE_LABELS[detailView.property.purpose]}
                      </span>
                      <span
                        className={`ml-1 inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                          PROPERTY_STATUS_META[detailView.property.status]?.className
                        }`}
                      >
                        {PROPERTY_STATUS_META[detailView.property.status]?.label}
                      </span>
                    </div>

                    <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white tracking-tight">
                      {detailView.property.title}
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1.5">
                      <MapPin className="h-4 w-4 shrink-0" />
                      <span>
                        {detailView.property.street}
                        {detailView.property.number ? `, ${detailView.property.number}` : ''}
                        {detailView.property.complement ? ` (${detailView.property.complement})` : ''} —{' '}
                        {detailView.property.neighborhood}, {detailView.property.city}/
                        {detailView.property.state}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-6 lg:text-right shrink-0">
                    {detailView.property.rentPriceCents > 0 && (
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Valor Locação
                        </div>
                        <div className="font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatCurrencyBRL(detailView.property.rentPriceCents)}
                        </div>
                      </div>
                    )}
                    {detailView.property.salePriceCents > 0 && (
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Valor Venda
                        </div>
                        <div className="font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatCurrencyBRL(detailView.property.salePriceCents)}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Galeria + Resumo lateral */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                  {detailView.photos.length > 0 ? (
                    <>
                      <div className="aspect-video rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                        <img
                          src={detailView.photos[activePhotoIndex]?.url}
                          alt={detailView.property.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      {detailView.photos.length > 1 && (
                        <div className="flex gap-2 overflow-x-auto pb-1">
                          {detailView.photos.map((ph, idx) => (
                            <button
                              key={ph.id || idx}
                              type="button"
                              onClick={() => setActivePhotoIndex(idx)}
                              className={`h-16 w-24 rounded-md overflow-hidden border shrink-0 cursor-pointer ${
                                idx === activePhotoIndex
                                  ? 'border-blue-600 ring-2 ring-blue-600/30'
                                  : 'border-slate-200 dark:border-slate-700 opacity-75 hover:opacity-100'
                              }`}
                            >
                              <img
                                src={ph.url}
                                alt=""
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="aspect-video rounded-lg bg-slate-100 dark:bg-slate-950 border border-dashed border-slate-300 dark:border-slate-800 flex flex-col items-center justify-center text-slate-400">
                      <Building2 className="h-10 w-10 mb-2" />
                      <span className="text-xs">Nenhuma foto cadastrada neste imóvel</span>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 space-y-4">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                    <h3 className="font-display text-sm font-semibold">Características e Encargos</h3>
                    <div className="grid grid-cols-2 gap-4 text-xs">
                      <div>
                        <span className="text-slate-500 block">Quartos</span>
                        <span className="font-mono font-medium text-sm">{detailView.property.bedrooms}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Banheiros</span>
                        <span className="font-mono font-medium text-sm">{detailView.property.bathrooms}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Vagas</span>
                        <span className="font-mono font-medium text-sm">{detailView.property.parkingSpaces}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Área Total / Constr.</span>
                        <span className="font-mono font-medium text-sm">
                          {detailView.property.totalArea || '—'} / {detailView.property.builtArea || '—'} m²
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Condomínio</span>
                        <span className="font-mono font-medium text-sm">
                          {formatCurrencyBRL(detailView.property.condoFeeCents)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">IPTU Mensal</span>
                        <span className="font-mono font-medium text-sm">
                          {formatCurrencyBRL(detailView.property.iptuCents)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 text-xs">
                    <h3 className="font-display text-sm font-semibold">Responsáveis Vinculados</h3>
                    <div>
                      <span className="text-slate-500 block">Proprietário</span>
                      {detailView.owner ? (
                        <div className="font-medium text-sm text-slate-900 dark:text-white mt-0.5">
                          {detailView.owner.fullName}{' '}
                          <span className="font-mono text-xs text-slate-500">
                            · {formatDocument(detailView.owner.documentNumber)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-slate-400">Não vinculado</span>
                      )}
                    </div>
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                      <span className="text-slate-500 block">Corretor Responsável</span>
                      {detailView.broker ? (
                        <div className="font-medium text-sm text-slate-900 dark:text-white mt-0.5">
                          {detailView.broker.fullName}
                        </div>
                      ) : (
                        <span className="text-slate-400">Não vinculado</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Abas: Descrição, Contratos/Negociações, Histórico */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
                <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 w-fit">
                  {[
                    { id: 'overview', label: 'Descrição Completa' },
                    {
                      id: 'relations',
                      label: `Negociações e Contratos (${
                        detailView.negotiations.length + detailView.contracts.length
                      })`,
                    },
                    { id: 'history', label: `Histórico (${detailView.history.length})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setDetailTab(tab.id as any)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                        detailTab === tab.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {detailTab === 'overview' && (
                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                    {detailView.property.description || 'Nenhuma descrição adicional informada.'}
                  </p>
                )}

                {detailTab === 'relations' && (
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {detailView.contracts.length === 0 && detailView.negotiations.length === 0
                      ? 'Nenhum contrato ou negociação vinculada a este imóvel até o momento.'
                      : `${detailView.negotiations.length} negociação(ões) e ${detailView.contracts.length} contrato(s) registrados.`}
                  </div>
                )}

                {detailTab === 'history' && (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {detailView.history.map((h) => (
                      <div key={h.id} className="py-3 flex items-start justify-between gap-4">
                        <div>
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {h.description}
                          </div>
                          <div className="text-slate-500 mt-0.5">{h.actorName || 'Sistema'}</div>
                        </div>
                        <span className="font-mono text-slate-400 shrink-0">
                          {formatDateTimeBR(h.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )
        )}

        {formOpen && (
          <PropertyFormModal
            initial={editingDetail}
            onClose={() => setFormOpen(false)}
            onSaved={() => {
              setFormOpen(false);
              if (detailView) openPropertyPage(detailView.property.id);
              loadProperties();
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Barra de pesquisa e filtros */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-1 flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Buscar por código, título, bairro, rua ou cidade..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">Todos os status</option>
              {(Object.keys(PROPERTY_STATUS_META) as PropertyStatus[]).map((st) => (
                <option key={st} value={st}>
                  {PROPERTY_STATUS_META[st].label}
                </option>
              ))}
            </select>

            <select
              value={purposeFilter}
              onChange={(e) => {
                setPurposeFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">Todas as finalidades</option>
              <option value="rent">Locação</option>
              <option value="sale">Venda</option>
              <option value="both">Venda e Locação</option>
            </select>

            <select
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">Todos os tipos</option>
              {PROPERTY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowArchived((v) => !v);
                setPage(1);
              }}
              className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                showArchived
                  ? 'border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {showArchived ? 'Exibindo Arquivados' : 'Ver Arquivados'}
            </button>

            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                title="Visualização em tabela"
                className={`p-1.5 rounded-md cursor-pointer ${
                  viewMode === 'table'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                <List className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                title="Visualização em grade"
                className={`p-1.5 rounded-md cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
            </div>

            {canWrite && (
              <button
                type="button"
                onClick={() => {
                  setEditingDetail(null);
                  setFormOpen(true);
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-4 py-2.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-4 w-4" /> Novo Imóvel
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Lista ou Grade */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-12 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-14 px-6 text-center">
          <Building2 className="h-9 w-9 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
            {showArchived ? 'Nenhum imóvel arquivado' : 'Nenhum imóvel cadastrado'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mb-5">
            {showArchived
              ? 'Imóveis arquivados ficam preservados aqui caso deseje restaurá-los.'
              : 'Cadastre imóveis com fotos, valores de venda/locação, encargos e proprietário vinculado.'}
          </p>
          {!showArchived && canWrite && (
            <button
              type="button"
              onClick={() => {
                setEditingDetail(null);
                setFormOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-4 py-2 cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Cadastrar Primeiro Imóvel
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {items.map((prop) => {
            const stMeta = PROPERTY_STATUS_META[prop.status];
            return (
              <div
                key={prop.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => openPropertyPage(prop.id)}
                  className="aspect-video w-full bg-slate-100 dark:bg-slate-950 overflow-hidden relative cursor-pointer"
                >
                  {prop.coverPhotoUrl ? (
                    <img
                      src={prop.coverPhotoUrl}
                      alt={prop.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-300 dark:text-slate-700">
                      <Building2 className="h-10 w-10" />
                    </div>
                  )}
                </button>
                <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                      <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                        {prop.internalCode}
                      </span>
                      <span className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${stMeta?.className}`}>
                        {stMeta?.label}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openPropertyPage(prop.id)}
                      className="text-left font-display text-sm font-semibold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 line-clamp-1 cursor-pointer"
                    >
                      {prop.title}
                    </button>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {prop.neighborhood}, {prop.city}/{prop.state}
                    </p>
                  </div>

                  <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="inline-flex items-center gap-1 font-mono">
                      <BedDouble className="h-3.5 w-3.5" /> {prop.bedrooms}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Bath className="h-3.5 w-3.5" /> {prop.bathrooms}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Car className="h-3.5 w-3.5" /> {prop.parkingSpaces}
                    </span>
                    {prop.totalArea && (
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Maximize2 className="h-3 w-3" /> {prop.totalArea}m²
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                      {prop.purpose === 'sale'
                        ? formatCurrencyBRL(prop.salePriceCents)
                        : formatCurrencyBRL(prop.rentPriceCents)}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openPropertyPage(prop.id)}
                        className="p-1.5 rounded-md text-slate-500 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        title="Abrir página do imóvel"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                      {canWrite && (
                        <button
                          type="button"
                          onClick={() => openEditForProperty(prop.id)}
                          className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          title="Editar"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 text-left font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort('internalCode')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      Código <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-left font-medium">Imóvel</th>
                  <th className="py-3 px-4 text-left font-medium">Finalidade</th>
                  <th className="py-3 px-4 text-left font-medium">Status</th>
                  <th className="py-3 px-4 text-left font-medium">Proprietário</th>
                  <th className="py-3 px-4 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort('rentPriceCents')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      Aluguel <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort('salePriceCents')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      Venda <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {items.map((prop) => {
                  const stMeta = PROPERTY_STATUS_META[prop.status];
                  return (
                    <tr
                      key={prop.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openPropertyPage(prop.id)}
                          className="hover:underline cursor-pointer"
                        >
                          {prop.internalCode}
                        </button>
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => openPropertyPage(prop.id)}
                          className="text-left font-medium text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                        >
                          {prop.title}
                        </button>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {prop.propertyType} · {prop.neighborhood}, {prop.city}/{prop.state}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {PROPERTY_PURPOSE_LABELS[prop.purpose]}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${stMeta?.className}`}
                        >
                          {stMeta?.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        {prop.ownerName || <span className="text-slate-400">Não vinculado</span>}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {prop.rentPriceCents > 0 ? formatCurrencyBRL(prop.rentPriceCents) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {prop.salePriceCents > 0 ? formatCurrencyBRL(prop.salePriceCents) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openPropertyPage(prop.id)}
                            title="Página do imóvel"
                            className="p-1.5 rounded-md text-slate-500 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          {canWrite && (
                            <button
                              type="button"
                              onClick={() => openEditForProperty(prop.id)}
                              title="Editar"
                              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {canDelete && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleArchiveToggle(prop, Boolean(prop.archivedAt))}
                                title={prop.archivedAt ? 'Restaurar' : 'Arquivar'}
                                className="p-1.5 rounded-md text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 cursor-pointer"
                              >
                                {prop.archivedAt ? (
                                  <ArchiveRestore className="h-3.5 w-3.5" />
                                ) : (
                                  <Archive className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(prop)}
                                title="Excluir"
                                className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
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

      {/* Paginação */}
      {total > 0 && (
        <div className="flex items-center justify-between px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-500 dark:text-slate-400">
          <span className="tabular-nums">
            {total} imóvel(is) · Página {page} de {totalPages}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {formOpen && (
        <PropertyFormModal
          initial={editingDetail}
          onClose={() => setFormOpen(false)}
          onSaved={() => {
            setFormOpen(false);
            loadProperties();
          }}
        />
      )}
    </div>
  );
}

interface PropertyFormModalProps {
  initial: PropertyDetailPayload | null;
  onClose: () => void;
  onSaved: () => void;
}

function PropertyFormModal({ initial, onClose, onSaved }: PropertyFormModalProps) {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const prop = initial?.property;
  const [internalCode, setInternalCode] = useState(prop?.internalCode || '');
  const [title, setTitle] = useState(prop?.title || '');
  const [propertyType, setPropertyType] = useState(prop?.propertyType || 'Apartamento');
  const [purpose, setPurpose] = useState<PropertyPurpose>(prop?.purpose || 'rent');
  const [status, setStatus] = useState<PropertyStatus>(prop?.status || 'available');
  const [zipCode, setZipCode] = useState(prop?.zipCode || '');
  const [street, setStreet] = useState(prop?.street || '');
  const [number, setNumber] = useState(prop?.number || '');
  const [complement, setComplement] = useState(prop?.complement || '');
  const [neighborhood, setNeighborhood] = useState(prop?.neighborhood || '');
  const [city, setCity] = useState(prop?.city || '');
  const [stateUf, setStateUf] = useState(prop?.state || '');
  const [totalArea, setTotalArea] = useState(prop?.totalArea || '');
  const [builtArea, setBuiltArea] = useState(prop?.builtArea || '');
  const [bedrooms, setBedrooms] = useState(String(prop?.bedrooms ?? 0));
  const [bathrooms, setBathrooms] = useState(String(prop?.bathrooms ?? 0));
  const [parkingSpaces, setParkingSpaces] = useState(String(prop?.parkingSpaces ?? 0));
  const [salePrice, setSalePrice] = useState(formatCentsForInput(prop?.salePriceCents));
  const [rentPrice, setRentPrice] = useState(formatCentsForInput(prop?.rentPriceCents));
  const [condoFee, setCondoFee] = useState(formatCentsForInput(prop?.condoFeeCents));
  const [iptu, setIptu] = useState(formatCentsForInput(prop?.iptuCents));
  const [ownerPersonId, setOwnerPersonId] = useState(prop?.ownerPersonId ? String(prop.ownerPersonId) : '');
  const [brokerPersonId, setBrokerPersonId] = useState(prop?.brokerPersonId ? String(prop.brokerPersonId) : '');
  const [description, setDescription] = useState(prop?.description || '');
  const [photos, setPhotos] = useState<PropertyPhotoRecord[]>(initial?.photos || []);
  const [photoUrlInput, setPhotoUrlInput] = useState('');

  const [ownersList, setOwnersList] = useState<PersonRecord[]>([]);
  const [brokersList, setBrokersList] = useState<PersonRecord[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      apiFetch<{ items: PersonRecord[] }>('/api/people?role=owner&limit=100'),
      apiFetch<{ items: PersonRecord[] }>('/api/people?role=broker&limit=100'),
    ])
      .then(([o, b]) => {
        setOwnersList(o.items);
        setBrokersList(b.items);
      })
      .catch(() => {});
  }, [apiFetch]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    files.slice(0, 6).forEach((file) => {
      if (!file.type.startsWith('image/')) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxW = 1200;
          const scale = img.width > maxW ? maxW / img.width : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
          setPhotos((prev) => [
            ...prev,
            { url: dataUrl, isCover: prev.length === 0 },
          ]);
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
    e.target.value = '';
  };

  const addPhotoByUrl = () => {
    const trimmed = photoUrlInput.trim();
    if (!trimmed) return;
    if (!/^https?:\/\//i.test(trimmed)) {
      notify('Informe uma URL HTTP/HTTPS válida para a imagem.', 'error');
      return;
    }
    setPhotos((prev) => [...prev, { url: trimmed, isCover: prev.length === 0 }]);
    setPhotoUrlInput('');
  };

  const setCoverPhoto = (idx: number) => {
    setPhotos((prev) => prev.map((ph, i) => ({ ...ph, isCover: i === idx })));
  };

  const removePhoto = (idx: number) => {
    setPhotos((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (next.length > 0 && !next.some((p) => p.isCover)) {
        next[0] = { ...next[0], isCover: true };
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        internalCode,
        title,
        propertyType,
        purpose,
        status,
        zipCode,
        street,
        number,
        complement,
        neighborhood,
        city,
        state: stateUf,
        totalArea: totalArea ? Number(totalArea) : null,
        builtArea: builtArea ? Number(builtArea) : null,
        bedrooms: Number(bedrooms || 0),
        bathrooms: Number(bathrooms || 0),
        parkingSpaces: Number(parkingSpaces || 0),
        salePriceCents: parseCurrencyToCents(salePrice),
        rentPriceCents: parseCurrencyToCents(rentPrice),
        condoFeeCents: parseCurrencyToCents(condoFee),
        iptuCents: parseCurrencyToCents(iptu),
        ownerPersonId: ownerPersonId ? Number(ownerPersonId) : null,
        brokerPersonId: brokerPersonId ? Number(brokerPersonId) : null,
        description,
        photos,
      };

      if (prop) {
        await apiFetch(`/api/properties/${prop.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        notify('Imóvel atualizado com sucesso.', 'success');
      } else {
        await apiFetch('/api/properties', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        notify('Imóvel cadastrado com sucesso.', 'success');
      }
      onSaved();
    } catch (err: any) {
      notify(err.message || 'Erro ao salvar imóvel.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            {prop ? `Editar Imóvel ${prop.internalCode}` : 'Cadastrar Novo Imóvel'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          {/* Identificação */}
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Código Interno *
              </label>
              <input
                type="text"
                required
                value={internalCode}
                onChange={(e) => setInternalCode(e.target.value.toUpperCase())}
                placeholder="Ex.: AP-0102"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Título / Identificação do Imóvel *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Apartamento 3 dormitórios com varanda gourmet"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tipo de Imóvel *
              </label>
              <select
                value={propertyType}
                onChange={(e) => setPropertyType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {PROPERTY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Finalidade *
              </label>
              <select
                value={purpose}
                onChange={(e) => setPurpose(e.target.value as PropertyPurpose)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="rent">Locação</option>
                <option value="sale">Venda</option>
                <option value="both">Venda e Locação</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Status *
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as PropertyStatus)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {(Object.keys(PROPERTY_STATUS_META) as PropertyStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {PROPERTY_STATUS_META[st].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Endereço */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-6 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                CEP
              </label>
              <input
                type="text"
                value={zipCode}
                onChange={(e) => setZipCode(e.target.value)}
                placeholder="00000-000"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Logradouro *
              </label>
              <input
                type="text"
                required
                value={street}
                onChange={(e) => setStreet(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Número
              </label>
              <input
                type="text"
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Complemento
              </label>
              <input
                type="text"
                value={complement}
                onChange={(e) => setComplement(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Bairro *
              </label>
              <input
                type="text"
                required
                value={neighborhood}
                onChange={(e) => setNeighborhood(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-2 grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Cidade *
                </label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  UF *
                </label>
                <input
                  type="text"
                  required
                  maxLength={2}
                  value={stateUf}
                  onChange={(e) => setStateUf(e.target.value.toUpperCase())}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2 text-sm uppercase focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>

          {/* Características e Valores */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-5 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Área Total (m²)
              </label>
              <input
                type="number"
                step="0.01"
                value={totalArea}
                onChange={(e) => setTotalArea(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Área Constr. (m²)
              </label>
              <input
                type="number"
                step="0.01"
                value={builtArea}
                onChange={(e) => setBuiltArea(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Quartos
              </label>
              <input
                type="number"
                min={0}
                value={bedrooms}
                onChange={(e) => setBedrooms(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Banheiros
              </label>
              <input
                type="number"
                min={0}
                value={bathrooms}
                onChange={(e) => setBathrooms(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Vagas
              </label>
              <input
                type="number"
                min={0}
                value={parkingSpaces}
                onChange={(e) => setParkingSpaces(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Valor Aluguel (R$)
              </label>
              <input
                type="text"
                value={rentPrice}
                onChange={(e) => setRentPrice(e.target.value)}
                placeholder="2.500,00"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Valor Venda (R$)
              </label>
              <input
                type="text"
                value={salePrice}
                onChange={(e) => setSalePrice(e.target.value)}
                placeholder="650.000,00"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Condomínio (R$)
              </label>
              <input
                type="text"
                value={condoFee}
                onChange={(e) => setCondoFee(e.target.value)}
                placeholder="480,00"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                IPTU Mensal (R$)
              </label>
              <input
                type="text"
                value={iptu}
                onChange={(e) => setIptu(e.target.value)}
                placeholder="190,00"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {/* Vínculos */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Proprietário Vinculado
              </label>
              <select
                value={ownerPersonId}
                onChange={(e) => setOwnerPersonId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">Sem proprietário vinculado</option>
                {ownersList.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Corretor Responsável
              </label>
              <select
                value={brokerPersonId}
                onChange={(e) => setBrokerPersonId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">Sem corretor vinculado</option>
                {brokersList.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Fotos */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Galeria de Fotos do Imóvel
              </label>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                  <ImagePlus className="h-3.5 w-3.5" /> Enviar Arquivo
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <div className="flex gap-2">
              <input
                type="url"
                value={photoUrlInput}
                onChange={(e) => setPhotoUrlInput(e.target.value)}
                placeholder="Ou cole a URL da imagem (https://...)"
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="button"
                onClick={addPhotoByUrl}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Adicionar URL
              </button>
            </div>

            {photos.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
                {photos.map((ph, idx) => (
                  <div
                    key={idx}
                    className="relative group rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 aspect-video bg-slate-100 dark:bg-slate-950"
                  >
                    <img
                      src={ph.url}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-slate-950/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCoverPhoto(idx)}
                        title="Definir como capa"
                        className={`p-1 rounded bg-white/90 text-slate-900 ${
                          ph.isCover ? 'text-amber-500' : ''
                        }`}
                      >
                        <Star className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removePhoto(idx)}
                        title="Remover"
                        className="p-1 rounded bg-white/90 text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {ph.isCover && (
                      <span className="absolute bottom-1 left-1 rounded bg-slate-950/80 text-white px-1.5 py-0.5 text-[10px]">
                        Capa
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Descrição Comercial
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="flex justify-end gap-2 pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 px-5 py-2 text-sm font-medium text-white cursor-pointer"
            >
              {saving ? 'Salvando...' : prop ? 'Salvar Alterações' : 'Cadastrar Imóvel'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
