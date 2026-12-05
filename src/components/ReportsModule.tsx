import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Download,
  FileDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { generateManagementReportPdf } from '../lib/financialPdf';
import { formatCurrencyBRL, formatDateBR } from '../lib/formatters';
import { ReportsOverviewPayload } from '../types/erp';

type ReportTab = 'dre' | 'owners' | 'delinquency' | 'brokers';

export function ReportsModule() {
  const { activeAgency, apiFetch } = useAuth();
  const { notify } = useToast();

  const currentYear = new Date().getFullYear();
  const [fromDate, setFromDate] = useState(`${currentYear}-01-01`);
  const [toDate, setToDate] = useState(`${currentYear}-12-31`);
  const [activeTab, setActiveTab] = useState<ReportTab>('dre');
  const [data, setData] = useState<ReportsOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const loadReports = useCallback(async () => {
    if (!activeAgency) return;
    setLoading(true);
    try {
      const res = await apiFetch<ReportsOverviewPayload>(
        `/api/reports/overview?fromDate=${encodeURIComponent(fromDate)}&toDate=${encodeURIComponent(toDate)}`,
      );
      setData(res);
    } catch (err: any) {
      notify(err.message || 'Falha ao carregar relatórios gerenciais.', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeAgency, apiFetch, fromDate, notify, toDate]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const applyPreset = (preset: 'month' | 'quarter' | 'year') => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    if (preset === 'month') {
      const first = new Date(y, m, 1).toISOString().slice(0, 10);
      const last = new Date(y, m + 1, 0).toISOString().slice(0, 10);
      setFromDate(first);
      setToDate(last);
    } else if (preset === 'quarter') {
      const qStart = Math.floor(m / 3) * 3;
      const first = new Date(y, qStart, 1).toISOString().slice(0, 10);
      const last = new Date(y, qStart + 3, 0).toISOString().slice(0, 10);
      setFromDate(first);
      setToDate(last);
    } else {
      setFromDate(`${y}-01-01`);
      setToDate(`${y}-12-31`);
    }
  };

  const handleExportCsv = () => {
    if (!data) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    let header: string[] = [];
    let rows: string[][] = [];

    if (activeTab === 'owners') {
      header = ['Proprietário', 'Imóveis', 'Recebido Bruto (R$)', 'Taxa Adm (R$)', 'Repasse Pago (R$)', 'Repasse Pendente (R$)'];
      rows = data.byOwner.map((o) => [
        o.ownerName,
        String(o.propertiesCount),
        (o.grossReceivedCents / 100).toFixed(2).replace('.', ','),
        (o.adminFeeCents / 100).toFixed(2).replace('.', ','),
        (o.payoutPaidCents / 100).toFixed(2).replace('.', ','),
        (o.payoutPendingCents / 100).toFixed(2).replace('.', ','),
      ]);
    } else if (activeTab === 'delinquency') {
      header = ['Inquilino / Cliente', 'Descrição', 'Contrato', 'Imóvel', 'Vencimento', 'Dias Atraso', 'Valor (R$)'];
      rows = data.delinquency.map((d) => [
        d.clientName,
        d.description,
        d.contractCode || 'Avulso',
        d.propertyCode || '—',
        d.dueDate,
        String(d.daysOverdue),
        (d.amountCents / 100).toFixed(2).replace('.', ','),
      ]);
    } else if (activeTab === 'brokers') {
      header = ['Corretor', 'Imóveis', 'Negociações', 'Contratos', 'Comissões (R$)'];
      rows = data.brokerPerformance.map((b) => [
        b.brokerName,
        String(b.propertiesCount),
        String(b.negotiationsCount),
        String(b.contractsCount),
        (b.commissionTotalCents / 100).toFixed(2).replace('.', ','),
      ]);
    } else {
      header = ['Indicador DRE', 'Valor (R$)'];
      rows = [
        ['Receitas Liquidadas', (data.dre.receivedCents / 100).toFixed(2).replace('.', ',')],
        ['A Receber Pendente', (data.dre.pendingReceivableCents / 100).toFixed(2).replace('.', ',')],
        ['A Receber Vencido', (data.dre.overdueReceivableCents / 100).toFixed(2).replace('.', ',')],
        ['Despesas e Repasses Pagos', (data.dre.paidExpensesCents / 100).toFixed(2).replace('.', ',')],
        ['A Pagar Pendente', (data.dre.pendingPayableCents / 100).toFixed(2).replace('.', ',')],
        ['Resultado Líquido Realizado', (data.dre.netResultCents / 100).toFixed(2).replace('.', ',')],
        ['Taxa de Inadimplência (%)', String(data.dre.delinquencyRate)],
      ];
    }

    const csv = `\uFEFF${header.map(esc).join(';')}\n${rows.map((r) => r.map(esc).join(';')).join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `relatorio-${activeTab}-${fromDate}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('Planilha CSV exportada.', 'success');
  };

  return (
    <div className="space-y-5">
      {/* Barra de Filtro e Exportação */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500 font-medium">Período:</span>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 font-mono"
          />
          <span className="text-slate-400">até</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 font-mono"
          />
          <div className="inline-flex items-center gap-1 ml-1">
            <button
              type="button"
              onClick={() => applyPreset('month')}
              className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Mês Atual
            </button>
            <button
              type="button"
              onClick={() => applyPreset('quarter')}
              className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Trimestre
            </button>
            <button
              type="button"
              onClick={() => applyPreset('year')}
              className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Ano {currentYear}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!data}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" /> Exportar CSV
          </button>
          <button
            type="button"
            disabled={!data || !activeAgency}
            onClick={() => {
              if (data && activeAgency) {
                generateManagementReportPdf(activeAgency.name, data);
                notify('Relatório Executivo PDF gerado.', 'success');
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white px-3.5 py-2 text-xs font-medium cursor-pointer disabled:opacity-40"
          >
            <FileDown className="h-3.5 w-3.5" /> Relatório PDF
          </button>
        </div>
      </div>

      {/* Abas */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'dre' as ReportTab, label: 'DRE Executivo', icon: TrendingUp },
          { key: 'owners' as ReportTab, label: 'Repasse por Proprietário', icon: Users },
          {
            key: 'delinquency' as ReportTab,
            label: `Inadimplência (${data?.delinquency.length ?? 0})`,
            icon: AlertTriangle,
          },
          { key: 'brokers' as ReportTab, label: 'Desempenho de Corretores', icon: Award },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium border transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0B1528] text-white border-[#0B1528] dark:bg-blue-600 dark:border-blue-600'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {loading || !data ? (
        <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      ) : (
        <>
          {activeTab === 'dre' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <div className="text-xs text-slate-500">Receitas Liquidadas</div>
                  <div className="font-mono text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                    {formatCurrencyBRL(data.dre.receivedCents)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <div className="text-xs text-slate-500">Despesas e Repasses Pagos</div>
                  <div className="font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1">
                    {formatCurrencyBRL(data.dre.paidExpensesCents)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <div className="text-xs text-slate-500">Resultado Líquido</div>
                  <div
                    className={`font-mono text-xl font-semibold tabular-nums mt-1 ${
                      data.dre.netResultCents >= 0
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatCurrencyBRL(data.dre.netResultCents)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <div className="text-xs text-slate-500">Taxa de Inadimplência</div>
                  <div className="font-mono text-xl font-semibold tabular-nums text-rose-700 dark:text-rose-400 mt-1">
                    {data.dre.delinquencyRate}%
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-blue-600" />
                  <h3 className="font-display text-sm font-semibold">
                    Demonstrativo Gerencial de Receitas e Despesas
                  </h3>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {[
                    { label: '(+) Receitas Efetivamente Liquidadas', val: data.dre.receivedCents, tone: 'text-emerald-700 dark:text-emerald-400' },
                    { label: '(+) Recebíveis em Aberto (A Vencer)', val: data.dre.pendingReceivableCents, tone: 'text-slate-700 dark:text-slate-300' },
                    { label: '(!) Recebíveis Vencidos (Inadimplência)', val: data.dre.overdueReceivableCents, tone: 'text-rose-700 dark:text-rose-400' },
                    { label: '(-) Despesas e Repasses Quitados', val: data.dre.paidExpensesCents, tone: 'text-slate-900 dark:text-white' },
                    { label: '(-) Contas a Pagar em Aberto', val: data.dre.pendingPayableCents + data.dre.overduePayableCents, tone: 'text-amber-700 dark:text-amber-400' },
                    { label: '(=) Saldo Líquido Realizado no Período', val: data.dre.netResultCents, tone: 'text-blue-600 dark:text-blue-400 font-bold' },
                  ].map((row) => (
                    <div key={row.label} className="px-5 py-3 flex items-center justify-between">
                      <span className="font-medium text-slate-700 dark:text-slate-200">{row.label}</span>
                      <span className={`font-mono tabular-nums font-semibold ${row.tone}`}>
                        {formatCurrencyBRL(row.val)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'owners' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {data.byOwner.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  Nenhum recebimento ou imóvel vinculado a proprietários no período.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-slate-500">
                        <th className="py-3 px-4 text-left font-medium">Proprietário</th>
                        <th className="py-3 px-4 text-right font-medium">Imóveis</th>
                        <th className="py-3 px-4 text-right font-medium">Recebido Bruto</th>
                        <th className="py-3 px-4 text-right font-medium">Taxa Adm Imob.</th>
                        <th className="py-3 px-4 text-right font-medium">Repasse Pago</th>
                        <th className="py-3 px-4 text-right font-medium">Repasse Pendente</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.byOwner.map((o, idx) => (
                        <tr key={o.ownerId ?? `none-${idx}`}>
                          <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">
                            {o.ownerName}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            {o.propertiesCount}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            {formatCurrencyBRL(o.grossReceivedCents)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-blue-600 dark:text-blue-400">
                            {formatCurrencyBRL(o.adminFeeCents)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                            {formatCurrencyBRL(o.payoutPaidCents)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400 font-semibold">
                            {formatCurrencyBRL(o.payoutPendingCents)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === 'delinquency' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {data.delinquency.length === 0 ? (
                <div className="py-12 text-center text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                  Excelente! Nenhum título vencido em aberto nesta data.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-slate-500">
                        <th className="py-3 px-4 text-left font-medium">Inquilino / Pagador</th>
                        <th className="py-3 px-4 text-left font-medium">Descrição / Contrato</th>
                        <th className="py-3 px-4 text-left font-medium">Vencimento</th>
                        <th className="py-3 px-4 text-right font-medium">Dias Atraso</th>
                        <th className="py-3 px-4 text-right font-medium">Valor em Aberto</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.delinquency.map((d) => (
                        <tr key={d.id}>
                          <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">
                            {d.clientName}
                          </td>
                          <td className="py-3 px-4">
                            <div>{d.description}</div>
                            <div className="text-[11px] font-mono text-slate-500">
                              {d.contractCode || 'Avulso'} {d.propertyCode ? `· ${d.propertyCode}` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono">{formatDateBR(d.dueDate)}</td>
                          <td className="py-3 px-4 text-right font-mono text-rose-700 dark:text-rose-400 font-semibold">
                            {d.daysOverdue} dia(s)
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                            {formatCurrencyBRL(d.amountCents)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === 'brokers' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {data.brokerPerformance.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  Nenhum corretor cadastrado para exibição de desempenho.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-slate-500">
                        <th className="py-3 px-4 text-left font-medium">Corretor</th>
                        <th className="py-3 px-4 text-right font-medium">Imóveis Sob Gestão</th>
                        <th className="py-3 px-4 text-right font-medium">Negociações</th>
                        <th className="py-3 px-4 text-right font-medium">Contratos</th>
                        <th className="py-3 px-4 text-right font-medium">Comissões Geradas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.brokerPerformance.map((b) => (
                        <tr key={b.brokerId}>
                          <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">
                            {b.brokerName}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            {b.propertiesCount}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            {b.negotiationsCount}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            {b.contractsCount}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                            {formatCurrencyBRL(b.commissionTotalCents)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
