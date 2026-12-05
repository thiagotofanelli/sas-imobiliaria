import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { formatDateTimeBR } from '../lib/formatters';
import { ChargeDispatchLogRecord, NotificationSettingsPayload } from '../types/erp';

const TRIGGER_LABELS: Record<ChargeDispatchLogRecord['triggerType'], string> = {
  auto_monthly: 'Mensal automático',
  reminder: 'Lembrete vencimento',
  overdue: 'Aviso de atraso',
  manual: 'Envio manual',
  receipt: 'Comprovante auto (baixa)',
  receipt_manual: 'Comprovante manual',
};

function normalizeBrPhone(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export function NotificationSettingsTab() {
  const { activeAgency, apiFetch, refreshSession } = useAuth();
  const { notify } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [senderPhone, setSenderPhone] = useState(activeAgency?.phone || '');
  const [autoSendWhatsapp, setAutoSendWhatsapp] = useState(false);
  const [sendOnGenerate, setSendOnGenerate] = useState(true);
  const [sendReminderDaysBefore, setSendReminderDaysBefore] = useState('3');
  const [sendOverdueReminder, setSendOverdueReminder] = useState(false);
  const [sendReceiptOnPaid, setSendReceiptOnPaid] = useState(true);

  const [whatsappProvider, setWhatsappProvider] = useState<
    'none' | 'webhook' | 'evolution' | 'zapi'
  >('none');
  const [whatsappApiUrl, setWhatsappApiUrl] = useState('');
  const [whatsappApiToken, setWhatsappApiToken] = useState('');
  const [whatsappApiTokenConfigured, setWhatsappApiTokenConfigured] = useState(false);
  const [whatsappInstanceName, setWhatsappInstanceName] = useState('');

  const [whatsappMessageTemplate, setWhatsappMessageTemplate] = useState('');
  const [receiptWhatsappMessageTemplate, setReceiptWhatsappMessageTemplate] = useState('');
  const [templateTab, setTemplateTab] = useState<'charge' | 'receipt'>('charge');

  // Teste rápido
  const [testWaPhone, setTestWaPhone] = useState(activeAgency?.phone || '');
  const [testingWa, setTestingWa] = useState(false);

  // Histórico de disparos
  const [logs, setLogs] = useState<ChargeDispatchLogRecord[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  useEffect(() => {
    if (activeAgency?.phone && !senderPhone) {
      setSenderPhone(activeAgency.phone);
    }
    if (activeAgency?.phone && !testWaPhone) {
      setTestWaPhone(activeAgency.phone);
    }
  }, [activeAgency?.phone, senderPhone, testWaPhone]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [cfgRes, logsRes] = await Promise.all([
        apiFetch<{ settings: NotificationSettingsPayload }>('/api/agency/notification-settings'),
        apiFetch<{ logs: ChargeDispatchLogRecord[] }>('/api/agency/dispatch-logs'),
      ]);
      const s = cfgRes.settings;
      setAutoSendWhatsapp(s.autoSendWhatsapp);
      setSendOnGenerate(s.sendOnGenerate);
      setSendReminderDaysBefore(String(s.sendReminderDaysBefore ?? 3));
      setSendOverdueReminder(s.sendOverdueReminder);
      setSendReceiptOnPaid(s.sendReceiptOnPaid);

      setWhatsappProvider(s.whatsappProvider || 'none');
      setWhatsappApiUrl(s.whatsappApiUrl || '');
      setWhatsappApiTokenConfigured(Boolean(s.whatsappApiTokenConfigured));
      setWhatsappInstanceName(s.whatsappInstanceName || '');

      setWhatsappMessageTemplate(s.whatsappMessageTemplate || '');
      setReceiptWhatsappMessageTemplate(s.receiptWhatsappMessageTemplate || '');
      setLogs(logsRes.logs || []);
    } catch (err: any) {
      notify(err.message || 'Falha ao carregar configurações do WhatsApp.', 'error');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, notify]);

  const reloadLogs = async () => {
    setLoadingLogs(true);
    try {
      const res = await apiFetch<{ logs: ChargeDispatchLogRecord[] }>('/api/agency/dispatch-logs');
      setLogs(res.logs || []);
    } catch {
      // ignore
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ settings: NotificationSettingsPayload }>(
        '/api/agency/notification-settings',
        {
          method: 'PUT',
          body: JSON.stringify({
            senderPhone: senderPhone.trim() || undefined,
            autoSendWhatsapp,
            sendOnGenerate,
            sendReminderDaysBefore: Number(sendReminderDaysBefore || 0),
            sendOverdueReminder,
            sendReceiptOnPaid,
            whatsappProvider,
            whatsappApiUrl,
            whatsappApiToken: whatsappApiToken.trim() ? whatsappApiToken.trim() : undefined,
            whatsappInstanceName,
            whatsappMessageTemplate,
            receiptWhatsappMessageTemplate,
          }),
        },
      );
      setWhatsappApiToken('');
      setWhatsappApiTokenConfigured(res.settings.whatsappApiTokenConfigured);
      await refreshSession();
      notify('Configurações de WhatsApp salvas com sucesso!', 'success');
    } catch (err: any) {
      notify(err.message || 'Falha ao salvar configurações.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestWhatsapp = async () => {
    if (!testWaPhone.trim()) {
      notify('Informe um número de WhatsApp com DDD para testar.', 'error');
      return;
    }
    setTestingWa(true);
    try {
      const res = await apiFetch<{ message: string }>(
        '/api/agency/notification-settings/test-whatsapp',
        {
          method: 'POST',
          body: JSON.stringify({ phone: testWaPhone.trim() }),
        },
      );
      notify(res.message || 'Mensagem de teste enviada pelo WhatsApp!', 'success');
    } catch (err: any) {
      notify(err.message || 'Falha no teste do WhatsApp.', 'error');
    } finally {
      setTestingWa(false);
    }
  };

  const normalizedTestDigits = normalizeBrPhone(testWaPhone || senderPhone);
  const directTestWaUrl =
    normalizedTestDigits.length >= 10
      ? `https://api.whatsapp.com/send?phone=${normalizedTestDigits}&text=${encodeURIComponent(
          `*TESTE DE ENVIO — WHATSAPP*\n${activeAgency?.name || 'Imobiliária'}\n────────────────────\n\nCobranças Pix e comprovantes prontos para envio pelo WhatsApp.`,
        )}`
      : null;

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-32 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        <div className="h-48 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleSave} className="space-y-6">
        {/* 1. Seu WhatsApp e Regras */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <MessageCircle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                WhatsApp da Imobiliária e Envio de Cobranças Pix
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Informe o seu número de WhatsApp e escolha quando enviar cobranças Pix e
                comprovantes de pagamento para os clientes.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-6 gap-3.5 text-xs">
            <div className="sm:col-span-3">
              <label className="block font-medium mb-1">Seu número de WhatsApp (com DDD)</label>
              <input
                type="text"
                value={senderPhone}
                onChange={(e) => setSenderPhone(e.target.value)}
                placeholder="(11) 99999-8888"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block font-medium mb-1">Modo de Envio</label>
              <select
                value={whatsappProvider}
                onChange={(e) =>
                  setWhatsappProvider(
                    e.target.value as 'none' | 'webhook' | 'evolution' | 'zapi',
                  )
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              >
                <option value="none">Manual em 1 clique pelo seu WhatsApp (gratuito)</option>
                <option value="zapi">Z-API (100% automático em segundo plano)</option>
                <option value="evolution">Evolution API (100% automático em segundo plano)</option>
                <option value="webhook">Webhook / Make / n8n (100% automático)</option>
              </select>
            </div>
          </div>

          {whatsappProvider !== 'none' && (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/15 p-4 grid grid-cols-1 sm:grid-cols-6 gap-3.5 text-xs">
              <div className="sm:col-span-6 text-[11px] text-slate-600 dark:text-slate-300">
                Conecte seu número escaneando o QR Code no painel da sua API e cole os dados abaixo
                para o sistema enviar sozinho todo mês e ao dar baixa:
              </div>

              <div className="sm:col-span-4">
                <label className="block font-medium mb-1">
                  {whatsappProvider === 'evolution'
                    ? 'URL base da Evolution API (HTTPS)'
                    : whatsappProvider === 'zapi'
                      ? 'URL da instância Z-API (HTTPS)'
                      : 'URL do Webhook (HTTPS)'}
                </label>
                <input
                  type="url"
                  value={whatsappApiUrl}
                  onChange={(e) => setWhatsappApiUrl(e.target.value)}
                  placeholder={
                    whatsappProvider === 'evolution'
                      ? 'https://api.seudominio.com'
                      : whatsappProvider === 'zapi'
                        ? 'https://api.z-api.io/instances/SEU_ID/token/SEU_TOKEN'
                        : 'https://hook.us1.make.com/...'
                  }
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                />
              </div>

              {whatsappProvider === 'evolution' && (
                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1">Nome da Instância</label>
                  <input
                    type="text"
                    value={whatsappInstanceName}
                    onChange={(e) => setWhatsappInstanceName(e.target.value)}
                    placeholder="Ex.: principal"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                  />
                </div>
              )}

              <div className={whatsappProvider === 'evolution' ? 'sm:col-span-6' : 'sm:col-span-2'}>
                <label className="block font-medium mb-1 flex items-center justify-between gap-2">
                  <span>
                    {whatsappProvider === 'evolution'
                      ? 'API Key'
                      : whatsappProvider === 'zapi'
                        ? 'Client-Token'
                        : 'Token Bearer (opc.)'}
                  </span>
                  {whatsappApiTokenConfigured && (
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-normal flex items-center gap-1">
                      <ShieldCheck className="h-3 w-3" /> Salvo
                    </span>
                  )}
                </label>
                <input
                  type="password"
                  value={whatsappApiToken}
                  onChange={(e) => setWhatsappApiToken(e.target.value)}
                  placeholder={whatsappApiTokenConfigured ? '•••••••• (manter)' : 'Cole a chave'}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>
          )}

          {/* Regras de disparo */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="flex items-start gap-3 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/25 p-3.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSendWhatsapp}
                onChange={(e) => setAutoSendWhatsapp(e.target.checked)}
                className="mt-0.5 rounded border-slate-300"
              />
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  Ativar envio automático por WhatsApp
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                  Dispara automaticamente cobranças Pix mensais e comprovantes quando uma API acima
                  estiver conectada. No modo gratuito, o botão <strong>Enviar por WhatsApp</strong>{' '}
                  fica disponível em 1 clique nas cobranças.
                </p>
              </div>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendOnGenerate}
                  onChange={(e) => setSendOnGenerate(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Enviar ao gerar cobrança mensal</span>
              </label>

              <label className="flex items-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/40 dark:bg-emerald-950/15 px-3 py-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendReceiptOnPaid}
                  onChange={(e) => setSendReceiptOnPaid(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span className="font-medium text-emerald-900 dark:text-emerald-200">
                  Enviar comprovante ao dar baixa
                </span>
              </label>

              <label className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendOverdueReminder}
                  onChange={(e) => setSendOverdueReminder(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Avisar após vencimento</span>
              </label>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 dark:text-slate-300">Lembrete (dias antes):</span>
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={sendReminderDaysBefore}
                  onChange={(e) => setSendReminderDaysBefore(e.target.value)}
                  className="w-14 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs font-mono text-center"
                />
              </div>
            </div>
          </div>

          {/* Teste direto aqui na tela */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              type="text"
              value={testWaPhone}
              onChange={(e) => setTestWaPhone(e.target.value)}
              placeholder="WhatsApp com DDD para testar (ex: 11999998888)"
              className="flex-1 max-w-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono"
            />
            {whatsappProvider !== 'none' ? (
              <button
                type="button"
                disabled={testingWa}
                onClick={handleTestWhatsapp}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                {testingWa ? 'Enviando...' : 'Testar envio por WhatsApp'}
              </button>
            ) : directTestWaUrl ? (
              <a
                href={directTestWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 text-xs font-medium"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                Enviar teste por WhatsApp
              </a>
            ) : (
              <span className="text-[11px] text-slate-400">
                Digite um número com DDD para testar.
              </span>
            )}
          </div>
        </div>

        {/* 2. Modelos de Mensagem WhatsApp */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Mensagens Padrão do WhatsApp
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Variáveis: <code className="text-[10px]">{'{{cliente}}'}</code>,{' '}
                <code className="text-[10px]">{'{{descricao}}'}</code>,{' '}
                <code className="text-[10px]">{'{{valor}}'}</code>,{' '}
                <code className="text-[10px]">{'{{vencimento}}'}</code>,{' '}
                <code className="text-[10px]">{'{{pix_copia_cola}}'}</code>,{' '}
                <code className="text-[10px]">{'{{chave_pix}}'}</code>,{' '}
                <code className="text-[10px]">{'{{valor_pago}}'}</code>,{' '}
                <code className="text-[10px]">{'{{data_pagamento}}'}</code>,{' '}
                <code className="text-[10px]">{'{{codigo_cobranca}}'}</code>,{' '}
                <code className="text-[10px]">{'{{imobiliaria}}'}</code>
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-950 text-xs shrink-0">
              <button
                type="button"
                onClick={() => setTemplateTab('charge')}
                className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                  templateTab === 'charge'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                Cobrança Pix
              </button>
              <button
                type="button"
                onClick={() => setTemplateTab('receipt')}
                className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                  templateTab === 'receipt'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                Comprovante (Baixa)
              </button>
            </div>
          </div>

          {templateTab === 'charge' ? (
            <div className="text-xs">
              <label className="block font-medium mb-1">Texto da cobrança Pix no WhatsApp</label>
              <textarea
                rows={9}
                value={whatsappMessageTemplate}
                onChange={(e) => setWhatsappMessageTemplate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </div>
          ) : (
            <div className="text-xs">
              <label className="block font-medium mb-1">
                Texto do comprovante de pagamento no WhatsApp
              </label>
              <textarea
                rows={9}
                value={receiptWhatsappMessageTemplate}
                onChange={(e) => setReceiptWhatsappMessageTemplate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </div>
          )}
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white px-6 py-2.5 text-sm font-medium cursor-pointer"
          >
            {saving ? 'Salvando...' : 'Salvar Configurações de WhatsApp'}
          </button>
        </div>
      </form>

      {/* 3. Histórico de Envios WhatsApp */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Clock className="h-4 w-4 text-slate-500" />
            Últimos Envios pelo WhatsApp
          </h3>
          <button
            type="button"
            disabled={loadingLogs}
            onClick={reloadLogs}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`h-3 w-3 ${loadingLogs ? 'animate-spin' : ''}`} /> Atualizar
          </button>
        </div>

        {logs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Nenhum envio automático pelo WhatsApp registrado ainda.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-slate-500">
                  <th className="py-2.5 px-4 text-left font-medium">Data</th>
                  <th className="py-2.5 px-4 text-left font-medium">Tipo</th>
                  <th className="py-2.5 px-4 text-left font-medium">WhatsApp Destino</th>
                  <th className="py-2.5 px-4 text-left font-medium">Cobrança</th>
                  <th className="py-2.5 px-4 text-left font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {formatDateTimeBR(log.sentAt)}
                    </td>
                    <td className="py-2.5 px-4 text-[11px] whitespace-nowrap">
                      {TRIGGER_LABELS[log.triggerType] || log.triggerType}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px]">{log.recipient}</td>
                    <td className="py-2.5 px-4 max-w-[220px] truncate text-slate-600 dark:text-slate-300">
                      {log.chargeDescription || `#${log.chargeId}`}
                    </td>
                    <td className="py-2.5 px-4">
                      {log.status === 'sent' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Enviado
                        </span>
                      ) : (
                        <span
                          title={log.errorMessage || 'Falha no envio'}
                          className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-medium"
                        >
                          <XCircle className="h-3.5 w-3.5" /> Falha
                          {log.errorMessage ? ` · ${log.errorMessage.slice(0, 40)}` : ''}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
