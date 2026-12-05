import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Percent } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  COMMISSION_STATUS_META,
  COMMISSION_TYPE_LABELS,
  formatCurrencyBRL,
  formatDateTimeBR,
} from '../lib/formatters';
import { CommissionRecord } from '../types/erp';

interface CommissionsSummary {
  agencyFeeCents: number;
  brokerPendingCents: number;
  brokerPaidCents: number;
  ownerPendingCents: number;
  ownerPaidCents: number;
}

export function CommissionsModule() {
  const { activeAgency, apiFetch, can } = useAuth();
  const { notify } = useToast();

  const [items, setItems] = useState<CommissionRecord[]>([]);
  const [summary, setSummary] = useState<CommissionsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  const canPay = can('financial_settle');

  const loadCommissions = useCallback(async () => {
    if (!activeAgency) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (typeFilter) params.set('recipientType', typeFilter);
      if (statusFilter) params.set('status', statusFilter);
      if (monthFilter) params.set('referenceMonth', monthFilter);

      const data = await apiFetch<{
        summary: CommissionsSummary;
        items: CommissionRecord[];
      }>(`/api/financial/commissions?${params.toString()}`);

      setSummary(data.summary);
      setItems(data.items);
    } catch (err: any) {
      notify(err.message || 'Falha ao carregar comissões e repasses.', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeAgency, apiFetch, monthFilter, notify, statusFilter, typeFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => loadCommissions(), 180);
    return () => window.clearTimeout(timer);
  }, [loadCommissions]);

  const handlePay = async (item: CommissionRecord) => {
    setBusyId(item.id);
    try {
      await apiFetch(`/api/financial/commissions/${item.id}/pay`, { method: 'POST' });
      notify('Repasse/comissão marcado como quitado.', 'success');
      loadCommissions();
    } catch (err: any) {
      notify(err.message || 'Falha ao quitar repasse.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="text-xs text-slate-500">Receita de Taxa Administrativa</div>
            <div className="font-mono text-xl font-semibold tabular-nums text-blue-600 dark:text-blue-400 mt-1">
              {formatCurrencyBRL(summary.agencyFeeCents)}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">Retenção da imobiliária sobre recebimentos</div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="text-xs text-slate-500">Repasses a Proprietários</div>
            <div className="font-mono text-xl font-semibold tabular-nums text-amber-700 dark:text-amber-400 mt-1">
              {formatCurrencyBRL(summary.ownerPendingCents)}
            </div>
            <div className="text-[11px] text-slate-400 mt-1 font-mono">
              Já repassado: {formatCurrencyBRL(summary.ownerPaidCents)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="text-xs text-slate-500">Comissões de Corretores</div>
            <div className="font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1">
              {formatCurrencyBRL(summary.brokerPendingCents)}
            </div>
            <div className="text-[11px] text-slate-400 mt-1 font-mono">
              Já pago: {formatCurrencyBRL(summary.brokerPaidCents)}
            </div>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center gap-3">
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium"
        >
          <option value="">Todos os beneficiários</option>
          <option value="owner_payout">Repasse a Proprietários</option>
          <option value="broker">Comissões de Corretores</option>
          <option value="agency">Taxa Administrativa (Imobiliária)</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium"
        >
          <option value="">Todos os status</option>
          <option value="pending">Pendente / A Pagar</option>
          <option value="paid">Quitado</option>
        </select>

        <input
          type="month"
          value={monthFilter}
          onChange={(e) => setMonthFilter(e.target.value)}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
        />
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-11 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="py-14 px-6 text-center">
            <Percent className="h-9 w-9 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
              Nenhuma comissão ou repasse registrado
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              As divisões de taxa administrativa, comissões de corretores e repasses líquidos a
              proprietários são geradas automaticamente na liquidação das cobranças.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-slate-500">
                  <th className="py-3 px-4 text-left font-medium">Beneficiário e Tipo</th>
                  <th className="py-3 px-4 text-left font-medium">Descrição / Contrato</th>
                  <th className="py-3 px-4 text-right font-medium">Bruto</th>
                  <th className="py-3 px-4 text-right font-medium">Retenção / %</th>
                  <th className="py-3 px-4 text-right font-medium">Valor Líquido</th>
                  <th className="py-3 px-4 text-left font-medium">Status</th>
                  <th className="py-3 px-4 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((item) => {
                  const stMeta = COMMISSION_STATUS_META[item.status] || COMMISSION_STATUS_META.pending;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {item.personName ||
                            (item.recipientType === 'agency' ? activeAgency?.name : 'Não definido')}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {COMMISSION_TYPE_LABELS[item.recipientType] || item.recipientType}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div>{item.description}</div>
                        <div className="text-[11px] font-mono text-slate-400">
                          {item.contractCode ? `Contrato ${item.contractCode}` : '—'}
                          {item.referenceMonth && ` · ${item.referenceMonth}`}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500">
                        {formatCurrencyBRL(item.grossAmountCents)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500">
                        {formatCurrencyBRL(item.adminFeeCents)} ({item.percentage}%)
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                        {formatCurrencyBRL(item.netAmountCents)}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium ${stMeta.className}`}
                        >
                          {stMeta.label}
                        </span>
                        {item.paidAt && (
                          <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                            {formatDateTimeBR(item.paidAt)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {canPay && item.status === 'pending' && (
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => handlePay(item)}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3 w-3" /> Quitar
                          </button>
                        )}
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
  );
}
