import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  Building2,
  CheckCircle2,
  Crown,
  Edit3,
  Gift,
  Infinity as InfinityIcon,
  Layers,
  Plus,
  Search,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  formatCentsForInput,
  formatCurrencyBRL,
  formatDateBR,
  formatDocument,
  parseCurrencyToCents,
} from '../lib/formatters';

interface OverviewPayload {
  agencies: { total: number; active: number; suspended: number; cancelled: number };
  users: { total: number; superAdmins: number };
  propertiesTotal: number;
  plans: { total: number; active: number };
  mrrCents: number;
  paidAgencies: number;
  freeAgencies: number;
  trialAgencies: number;
}

interface AdminPlanRow {
  id: number;
  code: string;
  name: string;
  description: string;
  monthlyPriceCents: number;
  maxUsers: number;
  maxProperties: number;
  featuresJson: string[];
  isActive: boolean;
  agenciesCount: number;
}

interface AdminAgencyRow {
  id: number;
  name: string;
  legalName: string | null;
  cnpj: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
  status: 'active' | 'suspended' | 'cancelled' | string;
  createdAt: string;
  ownerName: string | null;
  ownerEmail: string | null;
  membersCount: number;
  propertiesCount: number;
  subscription: {
    id: number;
    planId: number;
    planCode: string | null;
    planName: string;
    planListPriceCents: number;
    status: string;
    amountCents: number;
    isFree: boolean;
    isLifetime: boolean;
    currentPeriodStart: string;
    currentPeriodEnd: string;
  } | null;
}

interface AdminUserRow {
  id: number;
  email: string;
  fullName: string;
  isSaasAdmin: boolean;
  createdAt: string;
  agencies: string[];
}

type AdminTab = 'agencies' | 'plans' | 'users';

const AGENCY_STATUS_META: Record<string, { label: string; className: string }> = {
  active: {
    label: 'Ativa',
    className:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  },
  suspended: {
    label: 'Suspensa',
    className:
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  },
  cancelled: {
    label: 'Cancelada',
    className:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
  },
};

const SUB_STATUS_LABELS: Record<string, string> = {
  active: 'Ativa',
  trial: 'Teste (Trial)',
  past_due: 'Inadimplente',
  cancelled: 'Cancelada',
};

function addDaysIso(days: number): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export function SuperAdminView() {
  const { apiFetch, erpUser, refreshSession } = useAuth();
  const { notify } = useToast();

  const [tab, setTab] = useState<AdminTab>('agencies');
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [plansList, setPlansList] = useState<AdminPlanRow[]>([]);
  const [agenciesList, setAgenciesList] = useState<AdminAgencyRow[]>([]);
  const [usersList, setUsersList] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [agencySearch, setAgencySearch] = useState('');
  const [agencyStatusFilter, setAgencyStatusFilter] = useState('');
  const [userSearch, setUserSearch] = useState('');

  const [editingPlan, setEditingPlan] = useState<AdminPlanRow | null>(null);
  const [creatingPlan, setCreatingPlan] = useState(false);
  const [subModalAgency, setSubModalAgency] = useState<{
    agency: AdminAgencyRow;
    presetFree: boolean;
  } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const agParams = new URLSearchParams();
      if (agencySearch.trim()) agParams.set('search', agencySearch.trim());
      if (agencyStatusFilter) agParams.set('status', agencyStatusFilter);
      const usrParams = new URLSearchParams();
      if (userSearch.trim()) usrParams.set('search', userSearch.trim());

      const [ov, pl, ag, us] = await Promise.all([
        apiFetch<OverviewPayload>('/api/superadmin/overview'),
        apiFetch<{ items: AdminPlanRow[] }>('/api/superadmin/plans'),
        apiFetch<{ items: AdminAgencyRow[] }>(`/api/superadmin/agencies?${agParams.toString()}`),
        apiFetch<{ items: AdminUserRow[] }>(`/api/superadmin/users?${usrParams.toString()}`),
      ]);
      setOverview(ov);
      setPlansList(pl.items);
      setAgenciesList(ag.items);
      setUsersList(us.items);
    } catch (err: any) {
      notify(err.message || 'Falha ao carregar painel Super Admin.', 'error');
    } finally {
      setLoading(false);
    }
  }, [agencySearch, agencyStatusFilter, apiFetch, notify, userSearch]);

  useEffect(() => {
    const t = window.setTimeout(() => loadAll(), 160);
    return () => window.clearTimeout(t);
  }, [loadAll]);

  const handleToggleAgencyStatus = async (agency: AdminAgencyRow, nextStatus: 'active' | 'suspended') => {
    setBusyKey(`ag-${agency.id}`);
    try {
      await apiFetch(`/api/superadmin/agencies/${agency.id}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status: nextStatus }),
      });
      notify(
        nextStatus === 'active'
          ? `${agency.name} reativada com sucesso.`
          : `${agency.name} suspensa. O acesso dos usuários desta conta foi bloqueado.`,
        'success',
      );
      await loadAll();
    } catch (err: any) {
      notify(err.message || 'Falha ao alterar status da imobiliária.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleSuperAdmin = async (u: AdminUserRow) => {
    setBusyKey(`usr-${u.id}`);
    try {
      await apiFetch(`/api/superadmin/users/${u.id}/superadmin`, {
        method: 'PUT',
        body: JSON.stringify({ isSaasAdmin: !u.isSaasAdmin }),
      });
      notify(
        !u.isSaasAdmin
          ? `${u.fullName} agora é Super Admin da plataforma.`
          : `Acesso Super Admin removido de ${u.fullName}.`,
        'success',
      );
      await loadAll();
    } catch (err: any) {
      notify(err.message || 'Falha ao atualizar permissão.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho Master */}
      <div className="rounded-xl bg-[#0B1528] text-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-slate-800">
        <div className="flex items-start gap-3.5">
          <div className="h-11 w-11 rounded-xl bg-amber-500/20 border border-amber-400/30 text-amber-300 flex items-center justify-center shrink-0">
            <Crown className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-amber-300">
              Acesso Exclusivo do Dono · Super Admin
            </div>
            <h2 className="font-display text-lg font-semibold mt-0.5">
              Painel Master da Plataforma
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Configure preços e limites dos planos, gerencie mensalidades das imobiliárias e
              libere acesso grátis / cortesia para quem você quiser.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingPlan(null);
            setCreatingPlan(true);
            setTab('plans');
          }}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs px-4 py-2.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <Plus className="h-4 w-4" /> Novo Plano
        </button>
      </div>

      {/* KPIs */}
      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>MRR Mensal</span>
              <Wallet className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="font-mono text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 mt-1.5">
              {formatCurrencyBRL(overview.mrrCents)}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              {overview.paidAgencies} conta{overview.paidAgencies === 1 ? '' : 's'} pagante
              {overview.paidAgencies === 1 ? '' : 's'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Imobiliárias</span>
              <Building2 className="h-4 w-4 text-blue-600" />
            </div>
            <div className="font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1.5">
              {overview.agencies.active}{' '}
              <span className="text-xs font-normal text-slate-400">
                / {overview.agencies.total}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              {overview.freeAgencies} grátis · {overview.trialAgencies} trial ·{' '}
              {overview.agencies.suspended} suspensa{overview.agencies.suspended === 1 ? '' : 's'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Usuários Totais</span>
              <Users className="h-4 w-4 text-indigo-600" />
            </div>
            <div className="font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1.5">
              {overview.users.total}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              {overview.users.superAdmins} Super Admin{overview.users.superAdmins === 1 ? '' : 's'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Planos Ativos</span>
              <Layers className="h-4 w-4 text-amber-600" />
            </div>
            <div className="font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1.5">
              {overview.plans.active}{' '}
              <span className="text-xs font-normal text-slate-400">/ {overview.plans.total}</span>
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              {overview.propertiesTotal} imóve{overview.propertiesTotal === 1 ? 'l' : 'is'} na base
            </div>
          </div>
        </div>
      )}

      {/* Abas */}
      <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900 p-1">
        {[
          { key: 'agencies' as AdminTab, label: 'Imobiliárias & Acessos', count: agenciesList.length },
          { key: 'plans' as AdminTab, label: 'Planos & Preços', count: plansList.length },
          { key: 'users' as AdminTab, label: 'Usuários & Admins', count: usersList.length },
        ].map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <span>{t.label}</span>
              <span className="rounded-md bg-slate-200/70 dark:bg-slate-700 px-1.5 py-0.5 text-[10px] font-mono tabular-nums">
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* ABA 1: Imobiliárias & Acessos */}
      {tab === 'agencies' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={agencySearch}
                onChange={(e) => setAgencySearch(e.target.value)}
                placeholder="Buscar imobiliária, CNPJ ou e-mail..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <select
              value={agencyStatusFilter}
              onChange={(e) => setAgencyStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium"
            >
              <option value="">Todos os status</option>
              <option value="active">Ativas</option>
              <option value="suspended">Suspensas</option>
              <option value="cancelled">Canceladas</option>
            </select>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            {loading ? (
              <div className="p-6 space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-12 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                ))}
              </div>
            ) : agenciesList.length === 0 ? (
              <div className="py-12 px-6 text-center text-xs text-slate-500">
                Nenhuma imobiliária encontrada com os filtros atuais.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-3 px-4 text-left font-medium">Imobiliária / Responsável</th>
                      <th className="py-3 px-4 text-left font-medium">Plano Atual</th>
                      <th className="py-3 px-4 text-right font-medium">Mensalidade</th>
                      <th className="py-3 px-4 text-left font-medium">Validade</th>
                      <th className="py-3 px-4 text-center font-medium">Uso</th>
                      <th className="py-3 px-4 text-center font-medium">Status</th>
                      <th className="py-3 px-4 text-right font-medium">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {agenciesList.map((ag) => {
                      const stMeta = AGENCY_STATUS_META[ag.status] || AGENCY_STATUS_META.active;
                      const sub = ag.subscription;
                      const isBusy = busyKey === `ag-${ag.id}`;
                      return (
                        <tr
                          key={ag.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                        >
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {ag.name}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {ag.ownerEmail || 'Sem e-mail'}
                              {ag.cnpj ? ` · ${formatDocument(ag.cnpj)}` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            {sub ? (
                              <div>
                                <span className="font-medium text-slate-900 dark:text-white">
                                  {sub.planName}
                                </span>
                                <span className="block text-[10px] text-slate-500">
                                  {SUB_STATUS_LABELS[sub.status] || sub.status}
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-400">Sem plano</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            {sub ? (
                              sub.isFree ? (
                                <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-sans font-semibold">
                                  <Gift className="h-3 w-3" /> Grátis / Cortesia
                                </span>
                              ) : (
                                <div>
                                  <span className="font-semibold text-slate-900 dark:text-white">
                                    {formatCurrencyBRL(sub.amountCents)}
                                  </span>
                                  {sub.amountCents !== sub.planListPriceCents && (
                                    <span className="block text-[10px] text-amber-600 dark:text-amber-400">
                                      Valor personalizado
                                    </span>
                                  )}
                                </div>
                              )
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300">
                            {sub ? (
                              sub.isLifetime ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-sans font-medium">
                                  <InfinityIcon className="h-3.5 w-3.5" /> Vitalício
                                </span>
                              ) : (
                                formatDateBR(sub.currentPeriodEnd.slice(0, 10))
                              )
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-3 px-4 text-center font-mono text-[11px] text-slate-500">
                            {ag.membersCount} usr · {ag.propertiesCount} imv
                          </td>
                          <td className="py-3 px-4 text-center">
                            <span
                              className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-semibold ${stMeta.className}`}
                            >
                              {stMeta.label}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center justify-end gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => setSubModalAgency({ agency: ag, presetFree: true })}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 py-1.5 text-[11px] font-medium cursor-pointer transition-colors"
                                title="Liberar acesso grátis / cortesia"
                              >
                                <Gift className="h-3 w-3" /> Grátis
                              </button>
                              <button
                                type="button"
                                onClick={() => setSubModalAgency({ agency: ag, presetFree: false })}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium cursor-pointer"
                              >
                                <Edit3 className="h-3 w-3" /> Plano / Preço
                              </button>
                              {ag.status === 'active' ? (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleToggleAgencyStatus(ag, 'suspended')}
                                  className="inline-flex items-center gap-1 rounded-lg border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 px-2.5 py-1.5 text-[11px] font-medium cursor-pointer disabled:opacity-50"
                                >
                                  <Ban className="h-3 w-3" /> Suspender
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleToggleAgencyStatus(ag, 'active')}
                                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 px-2.5 py-1.5 text-[11px] font-medium cursor-pointer disabled:opacity-50"
                                >
                                  <CheckCircle2 className="h-3 w-3" /> Reativar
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
          </div>
        </div>
      )}

      {/* ABA 2: Planos & Preços */}
      {tab === 'plans' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {plansList.map((plan) => (
              <div
                key={plan.id}
                className={`rounded-xl border p-5 flex flex-col justify-between gap-4 bg-white dark:bg-slate-900 ${
                  plan.isActive
                    ? 'border-slate-200 dark:border-slate-800'
                    : 'border-dashed border-slate-300 dark:border-slate-700 opacity-70'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                          {plan.name}
                        </h3>
                        {!plan.isActive && (
                          <span className="rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-1.5 py-0.5 text-[10px] font-medium">
                            Inativo
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-mono text-slate-400">#{plan.code}</span>
                    </div>
                    <span className="rounded-md bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 px-2 py-0.5 text-[10px] font-mono font-semibold">
                      {plan.agenciesCount} conta{plan.agenciesCount === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {plan.monthlyPriceCents === 0 ? (
                      <span className="text-emerald-600 dark:text-emerald-400">Grátis</span>
                    ) : (
                      <>
                        {formatCurrencyBRL(plan.monthlyPriceCents)}
                        <span className="text-xs font-sans font-normal text-slate-400">/mês</span>
                      </>
                    )}
                  </div>

                  <p className="text-xs text-slate-500 dark:text-slate-400">{plan.description}</p>

                  <div className="grid grid-cols-2 gap-2 text-[11px] border-t border-slate-100 dark:border-slate-800 pt-3">
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 px-2.5 py-2">
                      <span className="text-slate-400 block">Usuários</span>
                      <strong className="font-mono text-slate-800 dark:text-slate-200">
                        Até {plan.maxUsers}
                      </strong>
                    </div>
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 px-2.5 py-2">
                      <span className="text-slate-400 block">Imóveis</span>
                      <strong className="font-mono text-slate-800 dark:text-slate-200">
                        Até {plan.maxProperties.toLocaleString('pt-BR')}
                      </strong>
                    </div>
                  </div>

                  {plan.featuresJson && plan.featuresJson.length > 0 && (
                    <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300 pt-1">
                      {plan.featuresJson.map((feat, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setCreatingPlan(false);
                    setEditingPlan(plan);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium cursor-pointer transition-colors"
                >
                  <Edit3 className="h-3.5 w-3.5" /> Editar Preço e Limites
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ABA 3: Usuários & Super Admins */}
      {tab === 'users' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="relative max-w-sm">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Buscar usuário por nome ou e-mail..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-3 px-4 text-left font-medium">Usuário</th>
                    <th className="py-3 px-4 text-left font-medium">Imobiliárias Vinculadas</th>
                    <th className="py-3 px-4 text-left font-medium">Cadastro</th>
                    <th className="py-3 px-4 text-center font-medium">Nível Master</th>
                    <th className="py-3 px-4 text-right font-medium">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {usersList.map((u) => {
                    const isSelf = erpUser?.id === u.id;
                    const isBusy = busyKey === `usr-${u.id}`;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <span>{u.fullName}</span>
                            {isSelf && (
                              <span className="rounded bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 px-1.5 py-0.5 text-[10px]">
                                Você
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">{u.email}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                          {u.agencies.length > 0 ? u.agencies.join(', ') : 'Sem vínculo'}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-500">
                          {formatDateBR(u.createdAt.slice(0, 10))}
                        </td>
                        <td className="py-3 px-4 text-center">
                          {u.isSaasAdmin ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 px-2 py-0.5 text-[10px] font-semibold">
                              <Crown className="h-3 w-3" /> Super Admin
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[11px]">Usuário comum</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            disabled={isSelf || isBusy}
                            onClick={() => handleToggleSuperAdmin(u)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-[11px] font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            {u.isSaasAdmin ? 'Remover Admin' : 'Tornar Super Admin'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal Criar / Editar Plano */}
      {(creatingPlan || editingPlan) && (
        <PlanEditorModal
          initial={editingPlan}
          onClose={() => {
            setCreatingPlan(false);
            setEditingPlan(null);
          }}
          onSaved={async () => {
            setCreatingPlan(false);
            setEditingPlan(null);
            await Promise.all([loadAll(), refreshSession()]);
          }}
        />
      )}

      {/* Modal Gerenciar Assinatura / Acesso Grátis */}
      {subModalAgency && (
        <SubscriptionEditorModal
          agency={subModalAgency.agency}
          presetFree={subModalAgency.presetFree}
          plans={plansList}
          onClose={() => setSubModalAgency(null)}
          onSaved={async () => {
            setSubModalAgency(null);
            await Promise.all([loadAll(), refreshSession()]);
          }}
        />
      )}
    </div>
  );
}

function PlanEditorModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: AdminPlanRow | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const [name, setName] = useState(initial?.name || '');
  const [code, setCode] = useState(initial?.code || '');
  const [description, setDescription] = useState(initial?.description || '');
  const [priceInput, setPriceInput] = useState(
    initial ? formatCentsForInput(initial.monthlyPriceCents) : '199,00',
  );
  const [maxUsers, setMaxUsers] = useState(String(initial?.maxUsers ?? 10));
  const [maxProperties, setMaxProperties] = useState(String(initial?.maxProperties ?? 300));
  const [featuresText, setFeaturesText] = useState((initial?.featuresJson || []).join('\n'));
  const [isActive, setIsActive] = useState(initial ? initial.isActive : true);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        code: code.trim() || undefined,
        description: description.trim(),
        monthlyPriceCents: parseCurrencyToCents(priceInput),
        maxUsers: Math.max(1, Number(maxUsers) || 1),
        maxProperties: Math.max(1, Number(maxProperties) || 1),
        featuresJson: featuresText
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean),
        isActive,
      };
      if (initial) {
        await apiFetch(`/api/superadmin/plans/${initial.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        notify(`Plano "${payload.name}" atualizado!`, 'success');
      } else {
        await apiFetch('/api/superadmin/plans', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        notify(`Plano "${payload.name}" criado!`, 'success');
      }
      onSaved();
    } catch (err: any) {
      notify(err.message || 'Falha ao salvar plano.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            {initial ? `Editar Plano: ${initial.name}` : 'Criar Novo Plano'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                Nome do Plano *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Profissional"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                Mensalidade (R$) *
              </label>
              <input
                type="text"
                required
                value={priceInput}
                onChange={(e) => setPriceInput(e.target.value)}
                placeholder="0,00 para grátis"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
              />
            </div>
          </div>

          {!initial && (
            <div>
              <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                Código interno (opcional)
              </label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="ex.: vip, cortesia, starter"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
              />
            </div>
          )}

          <div>
            <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
              Descrição
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ideal para imobiliárias em crescimento..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                Limite de Usuários *
              </label>
              <input
                type="number"
                min={1}
                required
                value={maxUsers}
                onChange={(e) => setMaxUsers(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                Limite de Imóveis *
              </label>
              <input
                type="number"
                min={1}
                required
                value={maxProperties}
                onChange={(e) => setMaxProperties(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
              Recursos inclusos (1 por linha)
            </label>
            <textarea
              rows={4}
              value={featuresText}
              onChange={(e) => setFeaturesText(e.target.value)}
              placeholder={'Cobranças Pix ilimitadas\nEnvio automático por WhatsApp\nRelatórios gerenciais'}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>

          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <span className="text-slate-700 dark:text-slate-300">
              Plano ativo e visível para os clientes
            </span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 font-medium cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white px-4 py-2 font-medium cursor-pointer"
            >
              {saving ? 'Salvando...' : 'Salvar Plano'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function SubscriptionEditorModal({
  agency,
  presetFree,
  plans,
  onClose,
  onSaved,
}: {
  agency: AdminAgencyRow;
  presetFree: boolean;
  plans: AdminPlanRow[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const defaultPlanId = agency.subscription?.planId || plans[plans.length - 1]?.id || plans[0]?.id || 1;
  const [planId, setPlanId] = useState<number>(defaultPlanId);
  const [grantFree, setGrantFree] = useState<boolean>(
    presetFree || Boolean(agency.subscription?.isFree),
  );
  const [amountInput, setAmountInput] = useState<string>(
    presetFree
      ? '0,00'
      : agency.subscription
        ? formatCentsForInput(agency.subscription.amountCents)
        : formatCentsForInput(plans.find((p) => p.id === defaultPlanId)?.monthlyPriceCents || 0),
  );
  const [status, setStatus] = useState<string>(
    presetFree ? 'active' : agency.subscription?.status || 'active',
  );
  const [validUntil, setValidUntil] = useState<string>(
    presetFree
      ? '2099-12-31'
      : agency.subscription?.currentPeriodEnd
        ? agency.subscription.currentPeriodEnd.slice(0, 10)
        : addDaysIso(30),
  );
  const [saving, setSaving] = useState(false);

  const handlePlanChange = (nextId: number) => {
    setPlanId(nextId);
    if (!grantFree) {
      const found = plans.find((p) => p.id === nextId);
      if (found) setAmountInput(formatCentsForInput(found.monthlyPriceCents));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch(`/api/superadmin/agencies/${agency.id}/subscription`, {
        method: 'PUT',
        body: JSON.stringify({
          planId,
          status,
          grantFree,
          amountCents: grantFree ? 0 : parseCurrencyToCents(amountInput),
          currentPeriodEnd: validUntil,
        }),
      });
      notify(
        grantFree
          ? `Acesso grátis / cortesia liberado para ${agency.name}!`
          : `Assinatura de ${agency.name} atualizada!`,
        'success',
      );
      onSaved();
    } catch (err: any) {
      notify(err.message || 'Falha ao atualizar assinatura.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              {grantFree ? 'Conceder Acesso Grátis' : 'Gerenciar Plano e Mensalidade'}
            </h3>
            <p className="text-[11px] text-slate-500">{agency.name}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <label className="flex items-start gap-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={grantFree}
              onChange={(e) => {
                const checked = e.target.checked;
                setGrantFree(checked);
                if (checked) {
                  setAmountInput('0,00');
                  setStatus('active');
                } else {
                  const found = plans.find((p) => p.id === planId);
                  if (found) setAmountInput(formatCentsForInput(found.monthlyPriceCents));
                }
              }}
              className="mt-0.5 rounded border-emerald-400 text-emerald-600 focus:ring-emerald-600"
            />
            <div>
              <span className="font-semibold text-emerald-900 dark:text-emerald-200 block">
                Acesso Grátis / Cortesia (R$ 0,00)
              </span>
              <span className="text-[11px] text-emerald-700 dark:text-emerald-300/90">
                Libera o plano escolhido sem cobrar mensalidade desta imobiliária.
              </span>
            </div>
          </label>

          <div>
            <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
              Plano (define limites de usuários e imóveis)
            </label>
            <select
              value={planId}
              onChange={(e) => handlePlanChange(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            >
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {formatCurrencyBRL(p.monthlyPriceCents)}/mês ({p.maxUsers} usr ·{' '}
                  {p.maxProperties} imv)
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                Valor Cobrado (R$/mês)
              </label>
              <input
                type="text"
                disabled={grantFree}
                value={grantFree ? '0,00' : amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:bg-slate-100 dark:disabled:bg-slate-800 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                Status da Assinatura
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="active">Ativa</option>
                <option value="trial">Teste (Trial)</option>
                <option value="past_due">Inadimplente</option>
                <option value="cancelled">Cancelada</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
              Válido até
            </label>
            <input
              type="date"
              required
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {[
                { label: '+30 dias', val: addDaysIso(30) },
                { label: '+90 dias', val: addDaysIso(90) },
                { label: '+1 ano', val: addDaysIso(365) },
                { label: 'Vitalício', val: '2099-12-31' },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setValidUntil(preset.val)}
                  className="rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 px-2 py-1 text-[10px] font-medium cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 font-medium cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className={`rounded-lg disabled:opacity-50 text-white px-4 py-2 font-medium cursor-pointer ${
                grantFree ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-blue-600 hover:bg-blue-500'
              }`}
            >
              {saving
                ? 'Salvando...'
                : grantFree
                  ? 'Liberar Acesso Grátis'
                  : 'Salvar Assinatura'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
