import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building,
  Clock,
  Info,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { formatCurrencyBRL, formatDateTimeBR } from '../lib/formatters';
import { DashboardPayload, ModuleKey } from '../types/erp';

interface DashboardViewProps {
  onNavigate: (mod: ModuleKey) => void;
}

export function DashboardView({ onNavigate }: DashboardViewProps) {
  const { activeAgency, apiFetch } = useAuth();
  const [period, setPeriod] = useState<'3m' | '6m' | '12m'>('6m');
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!activeAgency) return;
    setLoading(true);
    setError(null);
    try {
      const payload = await apiFetch<DashboardPayload>(`/api/dashboard?period=${period}`);
      setData(payload);
    } catch (err: any) {
      setError(err.message || 'Não foi possível carregar o painel.');
    } finally {
      setLoading(false);
    }
  }, [activeAgency, apiFetch, period]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 animate-pulse"
            >
              <div className="h-3 w-24 bg-slate-200 dark:bg-slate-800 rounded mb-4" />
              <div className="h-7 w-20 bg-slate-200 dark:bg-slate-800 rounded" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
          <div className="h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-900 p-8 text-center">
        <p className="text-sm text-rose-600 dark:text-rose-400 mb-4">{error}</p>
        <button
          type="button"
          onClick={loadDashboard}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium px-4 py-2"
        >
          <RefreshCw className="h-4 w-4" /> Tentar novamente
        </button>
      </div>
    );
  }

  if (!data) return null;

  const { kpis, monthlySeries, brokerPerformance, alerts, recentActivity, roleBreakdown } = data;
  const maxMoney = Math.max(
    100000,
    ...monthlySeries.flatMap((m) => [m.revenueCents, m.expenseCents]),
  );
  const maxContractsCount = Math.max(
    1,
    ...monthlySeries.flatMap((m) => [m.rentalsCount, m.salesCount]),
  );

  return (
    <div className="space-y-6">
      {/* Cabeçalho contextual + filtro de período */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white tracking-tight">
            {activeAgency?.name}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Indicadores consolidados em tempo real a partir do banco de dados
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-1">
            {[
              { id: '3m', label: '3 meses' },
              { id: '6m', label: '6 meses' },
              { id: '12m', label: '12 meses' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPeriod(item.id as '3m' | '6m' | '12m')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  period === item.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={loadDashboard}
            title="Atualizar indicadores"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Grupo 1: Portfólio Imobiliário & Operação */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total de Imóveis"
          value={String(kpis.totalProperties)}
          subtext={`${kpis.availableProperties} disponíveis · ${kpis.negotiatingProperties} em negociação`}
          onClick={() => onNavigate('properties')}
        />
        <KpiCard
          label="Imóveis Alugados / Vendidos"
          value={`${kpis.rentedProperties} / ${kpis.soldProperties}`}
          subtext="Alugados / Vendidos na carteira ativa"
          onClick={() => onNavigate('properties')}
        />
        <KpiCard
          label="Contratos Ativos"
          value={String(kpis.activeContracts)}
          subtext={
            kpis.expiringContracts > 0
              ? `${kpis.expiringContracts} próximo(s) do vencimento`
              : 'Nenhum vencimento nos próximos 60 dias'
          }
          tone={kpis.expiringContracts > 0 ? 'amber' : 'neutral'}
          onClick={() => onNavigate('contracts')}
        />
        <KpiCard
          label="Pessoas e Clientes"
          value={String(kpis.totalPeople)}
          subtext={`${roleBreakdown.owners} proprietários · ${roleBreakdown.tenants} inquilinos · ${kpis.ongoingNegotiations} negociações`}
          onClick={() => onNavigate('people')}
        />
      </div>

      {/* Grupo 2: Indicadores Financeiros */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <KpiCard
          label="Aluguéis Previstos (Mês)"
          value={formatCurrencyBRL(kpis.expectedRentThisMonthCents)}
          subtext="Base de contratos ativos"
          mono
        />
        <KpiCard
          label="Valores Recebidos"
          value={formatCurrencyBRL(kpis.receivedCents)}
          subtext="Baixas confirmadas"
          tone="green"
          mono
        />
        <KpiCard
          label="Valores Pendentes"
          value={formatCurrencyBRL(kpis.pendingCents)}
          subtext="A vencer no período"
          tone="amber"
          mono
        />
        <KpiCard
          label="Valores em Atraso"
          value={formatCurrencyBRL(kpis.overdueCents)}
          subtext="Inadimplência registrada"
          tone={kpis.overdueCents > 0 ? 'red' : 'neutral'}
          mono
        />
        <KpiCard
          label="Total de Despesas"
          value={formatCurrencyBRL(kpis.expensesCents)}
          subtext="Contas a pagar"
          mono
        />
        <KpiCard
          label="Resultado Financeiro"
          value={formatCurrencyBRL(kpis.financialResultCents)}
          subtext="Recebimentos menos despesas"
          tone={kpis.financialResultCents >= 0 ? 'green' : 'red'}
          mono
        />
      </div>

      {/* Chamada de ação quando o ambiente ainda está vazio */}
      {kpis.totalProperties === 0 && kpis.totalPeople === 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Building className="h-5 w-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Ambiente pronto para iniciar a operação
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Cadastre os primeiros proprietários, corretores e imóveis para começar a alimentar os
                indicadores em tempo real.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('people')}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              Cadastrar Pessoas
            </button>
            <button
              type="button"
              onClick={() => onNavigate('properties')}
              className="rounded-lg bg-blue-600 hover:bg-blue-500 text-white px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              Cadastrar Imóvel
            </button>
          </div>
        </div>
      )}

      {/* Gráficos Financeiros (Faturamento + Receitas vs Despesas) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Gráfico 1: Faturamento Mensal */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Faturamento Mensal
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Recebimentos liquidados por competência
              </p>
            </div>
            <TrendingUp className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          </div>

          <div className="h-52 flex items-end gap-2 pt-4">
            {monthlySeries.map((item, idx) => {
              const heightPct = Math.max(4, Math.round((item.revenueCents / maxMoney) * 100));
              const isHovered = hoveredMonth === idx;
              return (
                <div
                  key={item.month}
                  onMouseEnter={() => setHoveredMonth(idx)}
                  onMouseLeave={() => setHoveredMonth(null)}
                  className="flex-1 flex flex-col items-center gap-2 h-full justify-end group relative"
                >
                  {isHovered && (
                    <div className="absolute -top-2 z-10 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-900 dark:bg-slate-800 text-white px-2.5 py-1 text-[11px] font-mono tabular-nums whitespace-nowrap shadow-md">
                      {formatCurrencyBRL(item.revenueCents)}
                    </div>
                  )}
                  <div className="w-full max-w-[44px] h-full flex items-end">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className="w-full rounded-t-md bg-blue-600/90 dark:bg-blue-500/90 group-hover:bg-blue-500 dark:group-hover:bg-blue-400 transition-all duration-300"
                    />
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 uppercase">
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Gráfico 2: Receitas vs Despesas */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Receitas versus Despesas
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Comparativo mensal de entradas e saídas
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-600" /> Receitas
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-slate-400 dark:bg-slate-600" /> Despesas
              </span>
            </div>
          </div>

          <div className="h-52 flex items-end gap-3 pt-4">
            {monthlySeries.map((item) => {
              const revPct = Math.max(4, Math.round((item.revenueCents / maxMoney) * 100));
              const expPct = Math.max(4, Math.round((item.expenseCents / maxMoney) * 100));
              return (
                <div key={item.month} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                  <div className="w-full h-full flex items-end justify-center gap-1">
                    <div
                      title={`Receitas: ${formatCurrencyBRL(item.revenueCents)}`}
                      style={{ height: `${revPct}%` }}
                      className="w-4 sm:w-5 rounded-t-sm bg-emerald-600 dark:bg-emerald-500 transition-all duration-300"
                    />
                    <div
                      title={`Despesas: ${formatCurrencyBRL(item.expenseCents)}`}
                      style={{ height: `${expPct}%` }}
                      className="w-4 sm:w-5 rounded-t-sm bg-slate-300 dark:bg-slate-700 transition-all duration-300"
                    />
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 uppercase">
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Gráfico 3: Evolução de Locações e Vendas Realizadas */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Evolução de Locações e Vendas
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Novos contratos iniciados por mês
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-blue-600" /> Locações
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-indigo-500" /> Vendas
              </span>
            </div>
          </div>

          <div className="h-44 flex items-end gap-3 pt-2">
            {monthlySeries.map((item) => {
              const rentPct = Math.max(4, Math.round((item.rentalsCount / maxContractsCount) * 100));
              const salePct = Math.max(4, Math.round((item.salesCount / maxContractsCount) * 100));
              return (
                <div key={item.month} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                  <div className="w-full h-full flex items-end justify-center gap-1">
                    <div
                      title={`Locações: ${item.rentalsCount}`}
                      style={{ height: `${rentPct}%` }}
                      className="w-4 rounded-t-sm bg-blue-600 dark:bg-blue-500 transition-all duration-300"
                    />
                    <div
                      title={`Vendas: ${item.salesCount}`}
                      style={{ height: `${salePct}%` }}
                      className="w-4 rounded-t-sm bg-indigo-500 dark:bg-indigo-400 transition-all duration-300"
                    />
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 uppercase">
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Gráfico 4: Inadimplência Mensal */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Inadimplência Mensal (%)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Percentual de cobranças vencidas sobre o total faturado
              </p>
            </div>
            <TrendingDown className="h-4 w-4 text-rose-600 dark:text-rose-400" />
          </div>

          <div className="space-y-3 pt-1">
            {monthlySeries.map((item) => (
              <div key={item.month} className="flex items-center gap-3">
                <span className="w-16 text-xs font-mono text-slate-500 dark:text-slate-400 uppercase shrink-0">
                  {item.label}
                </span>
                <div className="flex-1 h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    style={{ width: `${Math.min(100, item.delinquencyRate)}%` }}
                    className="h-full bg-rose-600 dark:bg-rose-500 transition-all duration-300"
                  />
                </div>
                <span className="w-12 text-right text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {item.delinquencyRate.toFixed(1)}%
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Desempenho de Corretores + Alertas + Atividades Recentes */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Desempenho dos Corretores */}
        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Desempenho dos Corretores
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('brokers')}
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              Ver equipe <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          {brokerPerformance.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
              Nenhum corretor cadastrado ainda. Vincule pessoas ao papel &ldquo;Corretor&rdquo;.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 text-left font-medium">Corretor</th>
                    <th className="py-2 text-right font-medium">Imóveis</th>
                    <th className="py-2 text-right font-medium">Negoc.</th>
                    <th className="py-2 text-right font-medium">Contratos</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {brokerPerformance.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2.5 font-medium text-slate-900 dark:text-slate-100">
                        {b.name}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums">
                        {b.assignedProperties}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums">
                        {b.activeNegotiations}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                        {b.closedContracts}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Alertas e Atividades Recentes */}
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
              Alertas Operacionais
            </h3>
            {alerts.length === 0 ? (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                Nenhuma pendência crítica ou vencimento próximo identificado no momento.
              </div>
            ) : (
              <div className="space-y-2">
                {alerts.map((al) => (
                  <div
                    key={al.id}
                    className="flex items-start gap-3 rounded-lg border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 text-xs"
                  >
                    {al.level === 'danger' ? (
                      <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    ) : al.level === 'warning' ? (
                      <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    ) : (
                      <Info className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="font-medium text-slate-900 dark:text-slate-100">{al.title}</div>
                      <div className="text-slate-500 dark:text-slate-400">{al.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
              Atividades Recentes
            </h3>
            {recentActivity.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                As movimentações cadastrais e financeiras aparecerão aqui automaticamente.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/70 max-h-60 overflow-y-auto">
                {recentActivity.map((act) => (
                  <div key={act.id} className="py-2.5 flex items-start justify-between gap-4 text-xs">
                    <div className="min-w-0">
                      <p className="text-slate-800 dark:text-slate-200 leading-snug">{act.summary}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {act.actorName || 'Sistema'}
                      </p>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                      {formatDateTimeBR(act.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

interface KpiCardProps {
  label: string;
  value: string;
  subtext: string;
  tone?: 'neutral' | 'green' | 'amber' | 'red';
  mono?: boolean;
  onClick?: () => void;
}

function KpiCard({
  label,
  value,
  subtext,
  tone = 'neutral',
  mono = false,
  onClick,
}: KpiCardProps) {
  const toneColor =
    tone === 'green'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'amber'
        ? 'text-amber-700 dark:text-amber-400'
        : tone === 'red'
          ? 'text-rose-700 dark:text-rose-400'
          : 'text-slate-900 dark:text-white';

  const Wrapper = onClick ? 'button' : 'div';

  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 transition-colors ${
        onClick ? 'hover:border-slate-300 dark:hover:border-slate-700 cursor-pointer' : ''
      }`}
    >
      <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2 truncate">
        {label}
      </div>
      <div
        className={`text-xl sm:text-2xl font-semibold tracking-tight tabular-nums ${
          mono ? 'font-mono text-lg sm:text-xl' : 'font-display'
        } ${toneColor}`}
      >
        {value}
      </div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 truncate">
        {subtext}
      </div>
    </Wrapper>
  );
}
