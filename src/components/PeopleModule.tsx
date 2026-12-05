import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  formatDateBR,
  formatDateTimeBR,
  formatDocument,
  PERSON_ROLE_LABELS,
} from '../lib/formatters';
import { PersonRecord, PersonRoleType } from '../types/erp';

interface PeopleModuleProps {
  defaultRoleFilter?: PersonRoleType | '';
  createSignal?: number;
}

const ALL_ROLES: PersonRoleType[] = [
  'owner',
  'tenant',
  'buyer',
  'seller',
  'guarantor',
  'broker',
  'employee',
  'provider',
];

interface PersonDetailPayload {
  person: PersonRecord;
  relationships: {
    ownedProperties: any[];
    brokeredProperties: any[];
    contracts: any[];
    negotiations: any[];
    financialTransactions: any[];
    history: any[];
  };
}

export function PeopleModule({ defaultRoleFilter = '', createSignal = 0 }: PeopleModuleProps) {
  const { activeAgency, apiFetch, can } = useAuth();
  const { notify } = useToast();
  const canWrite = can('people_write');
  const canDelete = can('people_delete');

  const [items, setItems] = useState<PersonRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<PersonRoleType | ''>(defaultRoleFilter);
  const [personTypeFilter, setPersonTypeFilter] = useState<'' | 'PF' | 'PJ'>('');
  const [sortBy, setSortBy] = useState<'createdAt' | 'fullName' | 'city'>('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editingPerson, setEditingPerson] = useState<PersonRecord | null>(null);
  const [detailData, setDetailData] = useState<PersonDetailPayload | null>(null);
  const [detailTab, setDetailTab] = useState<'overview' | 'properties' | 'contracts' | 'history'>(
    'overview',
  );
  const [detailLoading, setDetailLoading] = useState(false);

  useEffect(() => {
    setRoleFilter(defaultRoleFilter);
    setPage(1);
  }, [defaultRoleFilter]);

  useEffect(() => {
    if (createSignal > 0 && canWrite) {
      openCreateModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createSignal, canWrite]);

  const loadPeople = useCallback(async () => {
    if (!activeAgency) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '15',
        sortBy,
        sortDir,
      });
      if (search.trim()) params.set('search', search.trim());
      if (roleFilter) params.set('role', roleFilter);
      if (personTypeFilter) params.set('personType', personTypeFilter);

      const data = await apiFetch<{
        items: PersonRecord[];
        total: number;
        totalPages: number;
      }>(`/api/people?${params.toString()}`);

      setItems(data.items);
      setTotal(data.total);
      setTotalPages(data.totalPages);
    } catch (err: any) {
      notify(err.message || 'Erro ao carregar pessoas.', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeAgency, apiFetch, notify, page, personTypeFilter, roleFilter, search, sortBy, sortDir]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadPeople();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadPeople]);

  const openCreateModal = () => {
    setEditingPerson(null);
    setFormOpen(true);
  };

  const openEditModal = (person: PersonRecord) => {
    setEditingPerson(person);
    setFormOpen(true);
  };

  const openPersonDetail = async (personId: number) => {
    setDetailLoading(true);
    setDetailTab('overview');
    try {
      const data = await apiFetch<PersonDetailPayload>(`/api/people/${personId}`);
      setDetailData(data);
    } catch (err: any) {
      notify(err.message || 'Falha ao carregar ficha da pessoa.', 'error');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleDelete = async (person: PersonRecord) => {
    try {
      await apiFetch(`/api/people/${person.id}`, { method: 'DELETE' });
      notify(`Cadastro de "${person.fullName}" removido.`, 'success');
      if (detailData?.person.id === person.id) {
        setDetailData(null);
      }
      loadPeople();
    } catch (err: any) {
      notify(err.message || 'Não foi possível excluir este cadastro.', 'error');
    }
  };

  const toggleSort = (col: 'createdAt' | 'fullName' | 'city') => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir('asc');
    }
  };

  return (
    <div className="space-y-5">
      {/* Barra de pesquisa, filtros e ação principal */}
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
                placeholder="Pesquisar por nome, CPF/CNPJ, e-mail ou cidade..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <select
              value={personTypeFilter}
              onChange={(e) => {
                setPersonTypeFilter(e.target.value as '' | 'PF' | 'PJ');
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">Pessoa Física e Jurídica</option>
              <option value="PF">Somente Pessoa Física (CPF)</option>
              <option value="PJ">Somente Pessoa Jurídica (CNPJ)</option>
            </select>
          </div>

          {canWrite && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-4 py-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Nova Pessoa</span>
            </button>
          )}
        </div>

        {/* Filtro segmentado por papel */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => {
              setRoleFilter('');
              setPage(1);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              roleFilter === ''
                ? 'bg-[#0B1528] text-white dark:bg-blue-600'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Todos
          </button>
          {ALL_ROLES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => {
                setRoleFilter(r);
                setPage(1);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                roleFilter === r
                  ? 'bg-[#0B1528] text-white dark:bg-blue-600'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {PERSON_ROLE_LABELS[r]}
            </button>
          ))}
        </div>
      </div>

      {/* Tabela Interativa */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-10 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="py-14 px-6 text-center">
            <Users className="h-9 w-9 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
              Nenhum cadastro encontrado
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mb-5">
              Cadastre proprietários, inquilinos, compradores, corretores e funcionários em uma base
              única sem duplicidade de CPF ou CNPJ.
            </p>
            {canWrite && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-4 py-2 cursor-pointer"
              >
                <UserPlus className="h-4 w-4" /> Cadastrar Primeira Pessoa
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 text-left font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort('fullName')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      Nome / Razão Social <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-left font-medium">CPF / CNPJ</th>
                  <th className="py-3 px-4 text-left font-medium">Papéis</th>
                  <th className="py-3 px-4 text-left font-medium">Contato</th>
                  <th className="py-3 px-4 text-left font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort('city')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      Cidade/UF <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {items.map((person) => (
                  <tr
                    key={person.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => openPersonDetail(person.id)}
                        className="text-left font-medium text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                      >
                        {person.fullName}
                      </button>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {person.personType === 'PJ' ? 'Pessoa Jurídica' : 'Pessoa Física'}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatDocument(person.documentNumber)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-600 dark:text-slate-300">
                        {person.roles.map((r) => PERSON_ROLE_LABELS[r] || r).join(' · ')}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                      <div className="font-mono tabular-nums">{person.whatsapp || person.phone || '—'}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                        {person.email || ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {person.city ? `${person.city}${person.state ? `/${person.state}` : ''}` : '—'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openPersonDetail(person.id)}
                          title="Abrir ficha individual"
                          className="p-1.5 rounded-md text-slate-500 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => openEditModal(person)}
                            title="Editar cadastro"
                            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDelete(person)}
                            title="Excluir cadastro"
                            className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Paginação */}
        {total > 0 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            <span className="tabular-nums">
              {total} registro(s) · Página {page} de {totalPages}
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
      </div>

      {/* Modal de Cadastro / Edição */}
      {formOpen && (
        <PersonFormModal
          initial={editingPerson}
          defaultRole={roleFilter || 'owner'}
          onClose={() => setFormOpen(false)}
          onSaved={() => {
            setFormOpen(false);
            loadPeople();
          }}
          onOpenExisting={(existingId) => {
            setFormOpen(false);
            openPersonDetail(existingId);
          }}
        />
      )}

      {/* Drawer Ficha Individual da Pessoa */}
      {(detailLoading || detailData) && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-[1px]">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full overflow-y-auto shadow-2xl flex flex-col">
            <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-4 flex items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  {detailLoading ? 'Carregando ficha...' : detailData?.person.fullName}
                </h3>
                {detailData && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                    {formatDocument(detailData.person.documentNumber)} ·{' '}
                    {detailData.person.roles.map((r) => PERSON_ROLE_LABELS[r]).join(' / ')}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                {detailData && canWrite && (
                  <button
                    type="button"
                    onClick={() => {
                      const p = detailData.person;
                      setDetailData(null);
                      openEditModal(p);
                    }}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Editar Ficha
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetailData(null)}
                  className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {detailLoading ? (
              <div className="p-6 space-y-4">
                <div className="h-24 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
                <div className="h-48 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
              </div>
            ) : (
              detailData && (
                <div className="p-6 space-y-6">
                  {/* Abas da ficha */}
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 w-fit">
                    {[
                      { id: 'overview', label: 'Dados Gerais' },
                      {
                        id: 'properties',
                        label: `Imóveis (${
                          detailData.relationships.ownedProperties.length +
                          detailData.relationships.brokeredProperties.length
                        })`,
                      },
                      {
                        id: 'contracts',
                        label: `Contratos (${detailData.relationships.contracts.length})`,
                      },
                      { id: 'history', label: 'Histórico' },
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
                    <div className="space-y-6 text-xs">
                      <div className="grid grid-cols-2 gap-4">
                        <InfoField label="Tipo" value={detailData.person.personType === 'PJ' ? 'Pessoa Jurídica' : 'Pessoa Física'} />
                        <InfoField label="CPF / CNPJ" value={formatDocument(detailData.person.documentNumber)} mono />
                        <InfoField label="Telefone" value={detailData.person.phone || '—'} mono />
                        <InfoField label="WhatsApp" value={detailData.person.whatsapp || '—'} mono />
                        <InfoField label="E-mail" value={detailData.person.email || '—'} />
                        <InfoField label="Data de Nascimento" value={formatDateBR(detailData.person.birthDate)} mono />
                        <InfoField label="Estado Civil" value={detailData.person.maritalStatus || '—'} />
                        <InfoField label="Profissão" value={detailData.person.profession || '—'} />
                      </div>

                      <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                        <div className="font-medium text-slate-500 dark:text-slate-400 mb-1">
                          Endereço
                        </div>
                        <div className="text-sm text-slate-900 dark:text-slate-100">
                          {detailData.person.street
                            ? `${detailData.person.street}${detailData.person.number ? `, ${detailData.person.number}` : ''}${
                                detailData.person.complement ? ` · ${detailData.person.complement}` : ''
                              } — ${detailData.person.neighborhood || ''}, ${detailData.person.city || ''}/${
                                detailData.person.state || ''
                              }`
                            : 'Endereço não informado.'}
                        </div>
                      </div>

                      {detailData.person.internalNotes && (
                        <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                          <div className="font-medium text-slate-500 dark:text-slate-400 mb-1">
                            Observações Internas
                          </div>
                          <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-line">
                            {detailData.person.internalNotes}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {detailTab === 'properties' && (
                    <div className="space-y-4 text-xs">
                      <div>
                        <h4 className="font-semibold text-slate-900 dark:text-white mb-2">
                          Como Proprietário ({detailData.relationships.ownedProperties.length})
                        </h4>
                        {detailData.relationships.ownedProperties.length === 0 ? (
                          <p className="text-slate-500">Nenhum imóvel vinculado como proprietário.</p>
                        ) : (
                          <ul className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                            {detailData.relationships.ownedProperties.map((pr) => (
                              <li key={pr.id} className="px-4 py-3 flex items-center justify-between">
                                <div>
                                  <span className="font-mono font-semibold text-blue-600 dark:text-blue-400 mr-2">
                                    {pr.internalCode}
                                  </span>
                                  <span className="font-medium">{pr.title}</span>
                                </div>
                                <span className="text-slate-500">
                                  {pr.neighborhood}, {pr.city}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div>
                        <h4 className="font-semibold text-slate-900 dark:text-white mb-2">
                          Como Corretor Responsável ({detailData.relationships.brokeredProperties.length})
                        </h4>
                        {detailData.relationships.brokeredProperties.length === 0 ? (
                          <p className="text-slate-500">Nenhum imóvel sob responsabilidade.</p>
                        ) : (
                          <ul className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                            {detailData.relationships.brokeredProperties.map((pr) => (
                              <li key={pr.id} className="px-4 py-3 flex items-center justify-between">
                                <div>
                                  <span className="font-mono font-semibold text-blue-600 dark:text-blue-400 mr-2">
                                    {pr.internalCode}
                                  </span>
                                  <span className="font-medium">{pr.title}</span>
                                </div>
                                <span className="text-slate-500">{pr.city}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  )}

                  {detailTab === 'contracts' && (
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {detailData.relationships.contracts.length === 0
                        ? 'Nenhum contrato ou cobrança vinculada até o momento.'
                        : `${detailData.relationships.contracts.length} contrato(s) encontrado(s).`}
                    </div>
                  )}

                  {detailTab === 'history' && (
                    <div className="space-y-2 text-xs">
                      {detailData.relationships.history.length === 0 ? (
                        <p className="text-slate-500">Sem movimentações registradas.</p>
                      ) : (
                        detailData.relationships.history.map((h) => (
                          <div
                            key={h.id}
                            className="flex items-start justify-between gap-4 py-2 border-b border-slate-100 dark:border-slate-800"
                          >
                            <span>{h.summary}</span>
                            <span className="font-mono text-slate-400 shrink-0">
                              {formatDateTimeBR(h.createdAt)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function InfoField({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">{label}</div>
      <div className={`text-sm text-slate-900 dark:text-slate-100 ${mono ? 'font-mono tabular-nums' : ''}`}>
        {value}
      </div>
    </div>
  );
}

interface PersonFormModalProps {
  initial: PersonRecord | null;
  defaultRole: PersonRoleType;
  onClose: () => void;
  onSaved: () => void;
  onOpenExisting: (id: number) => void;
}

function PersonFormModal({
  initial,
  defaultRole,
  onClose,
  onSaved,
  onOpenExisting,
}: PersonFormModalProps) {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const [fullName, setFullName] = useState(initial?.fullName || '');
  const [personType, setPersonType] = useState<'PF' | 'PJ'>(initial?.personType || 'PF');
  const [documentNumber, setDocumentNumber] = useState(initial?.documentNumber || '');
  const [roles, setRoles] = useState<PersonRoleType[]>(
    initial?.roles?.length ? initial.roles : [defaultRole],
  );
  const [birthDate, setBirthDate] = useState(initial?.birthDate || '');
  const [phone, setPhone] = useState(initial?.phone || '');
  const [whatsapp, setWhatsapp] = useState(initial?.whatsapp || '');
  const [email, setEmail] = useState(initial?.email || '');
  const [zipCode, setZipCode] = useState(initial?.zipCode || '');
  const [street, setStreet] = useState(initial?.street || '');
  const [number, setNumber] = useState(initial?.number || '');
  const [complement, setComplement] = useState(initial?.complement || '');
  const [neighborhood, setNeighborhood] = useState(initial?.neighborhood || '');
  const [city, setCity] = useState(initial?.city || '');
  const [stateUf, setStateUf] = useState(initial?.state || '');
  const [maritalStatus, setMaritalStatus] = useState(initial?.maritalStatus || '');
  const [profession, setProfession] = useState(initial?.profession || '');
  const [internalNotes, setInternalNotes] = useState(initial?.internalNotes || '');
  const [saving, setSaving] = useState(false);
  const [duplicateMatch, setDuplicateMatch] = useState<{ id: number; name: string } | null>(null);

  const toggleRole = (role: PersonRoleType) => {
    setRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role],
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (roles.length === 0) {
      notify('Selecione pelo menos um papel para a pessoa.', 'error');
      return;
    }

    setSaving(true);
    setDuplicateMatch(null);
    try {
      const payload = {
        fullName,
        personType,
        documentNumber,
        roles,
        birthDate,
        phone,
        whatsapp,
        email,
        zipCode,
        street,
        number,
        complement,
        neighborhood,
        city,
        state: stateUf,
        maritalStatus,
        profession,
        internalNotes,
      };

      if (initial) {
        await apiFetch(`/api/people/${initial.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        notify('Cadastro atualizado com sucesso.', 'success');
      } else {
        await apiFetch('/api/people', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        notify('Pessoa cadastrada com sucesso.', 'success');
      }
      onSaved();
    } catch (err: any) {
      if (err.status === 409 && err.payload?.existingPersonId) {
        setDuplicateMatch({
          id: err.payload.existingPersonId,
          name: err.payload.existingPersonName || 'Cadastro existente',
        });
      }
      notify(err.message || 'Erro ao salvar cadastro.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            {initial ? `Editar: ${initial.fullName}` : 'Novo Cadastro de Pessoa'}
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
          {duplicateMatch && (
            <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 flex items-center justify-between gap-4 text-xs">
              <div className="text-amber-900 dark:text-amber-200">
                Documento já cadastrado para <strong>{duplicateMatch.name}</strong>. Para evitar
                duplicidades, abra a ficha existente e adicione novos papéis a ela.
              </div>
              <button
                type="button"
                onClick={() => onOpenExisting(duplicateMatch.id)}
                className="rounded-md bg-amber-700 text-white px-3 py-1.5 font-medium whitespace-nowrap"
              >
                Abrir Ficha Existente
              </button>
            </div>
          )}

          {/* Papéis */}
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
              Categorias / Papéis na Imobiliária * (múltipla seleção permitida)
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ALL_ROLES.map((role) => {
                const active = roles.includes(role);
                return (
                  <button
                    key={role}
                    type="button"
                    onClick={() => toggleRole(role)}
                    className={`rounded-lg border px-3 py-2 text-xs font-medium text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-slate-300'
                    }`}
                  >
                    {PERSON_ROLE_LABELS[role]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Dados básicos */}
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-4">
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nome Completo / Razão Social *
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tipo
              </label>
              <select
                value={personType}
                onChange={(e) => setPersonType(e.target.value as 'PF' | 'PJ')}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="PF">Pessoa Física (CPF)</option>
                <option value="PJ">Pessoa Jurídica (CNPJ)</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {personType === 'PJ' ? 'CNPJ' : 'CPF'}
              </label>
              <input
                type="text"
                value={documentNumber}
                onChange={(e) => setDocumentNumber(e.target.value)}
                placeholder={personType === 'PJ' ? '00.000.000/0001-00' : '000.000.000-00'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Data de Nascimento
              </label>
              <input
                type="date"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                E-mail
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Telefone
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(11) 3000-0000"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                WhatsApp
              </label>
              <input
                type="text"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                placeholder="(11) 99999-9999"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Profissão
              </label>
              <input
                type="text"
                value={profession}
                onChange={(e) => setProfession(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Estado Civil
              </label>
              <select
                value={maritalStatus}
                onChange={(e) => setMaritalStatus(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">Não informado</option>
                <option value="Solteiro(a)">Solteiro(a)</option>
                <option value="Casado(a)">Casado(a)</option>
                <option value="Divorciado(a)">Divorciado(a)</option>
                <option value="Viúvo(a)">Viúvo(a)</option>
                <option value="União Estável">União Estável</option>
              </select>
            </div>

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

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Cidade / UF
              </label>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Cidade"
                  className="col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <input
                  type="text"
                  maxLength={2}
                  value={stateUf}
                  onChange={(e) => setStateUf(e.target.value.toUpperCase())}
                  placeholder="UF"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2 text-sm uppercase focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Logradouro
              </label>
              <input
                type="text"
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
                Bairro / Compl.
              </label>
              <input
                type="text"
                value={neighborhood}
                onChange={(e) => setNeighborhood(e.target.value)}
                placeholder="Bairro"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-6">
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

            <div className="sm:col-span-6">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Observações Internas
              </label>
              <textarea
                rows={3}
                value={internalNotes}
                onChange={(e) => setInternalNotes(e.target.value)}
                placeholder="Anotações visíveis apenas para a equipe da imobiliária..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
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
              {saving ? 'Salvando...' : initial ? 'Salvar Alterações' : 'Cadastrar Pessoa'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
