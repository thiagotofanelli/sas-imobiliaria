import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Edit3,
  Landmark,
  Plus,
  QrCode,
  ShieldCheck,
  Trash2,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { formatCurrencyBRL, formatDateTimeBR, MEMBER_ROLE_LABELS } from '../lib/formatters';
import {
  ALL_PERMISSION_KEYS,
  getEffectivePermissions,
  MemberRole,
  PERMISSION_GROUPS,
  ROLE_DEFAULT_PERMISSIONS,
} from '../lib/permissions';
import { TeamMemberRecord } from '../types/erp';
import { NotificationSettingsTab } from './NotificationSettingsTab';

interface AuditRow {
  id: number;
  action: string;
  entityType: string;
  summary: string;
  createdAt: string;
  actorName: string | null;
  actorEmail: string | null;
}

type SettingsTab = 'agency' | 'receiving' | 'dispatch' | 'team' | 'account' | 'plan' | 'audit';

export function SettingsView() {
  const { activeAgency, erpUser, plans, apiFetch, refreshSession, can } = useAuth();
  const { notify } = useToast();

  const canManageTeam = can('team_manage');
  const canManageIntegrations = can('integrations_manage');
  const canManageReceiving = canManageIntegrations || canManageTeam;

  const defaultTab: SettingsTab = canManageIntegrations
    ? 'agency'
    : canManageTeam
      ? 'receiving'
      : 'account';

  const [tab, setTab] = useState<SettingsTab>(defaultTab);

  // Dados da imobiliária
  const [name, setName] = useState(activeAgency?.name || '');
  const [legalName, setLegalName] = useState(activeAgency?.legalName || '');
  const [cnpj, setCnpj] = useState(activeAgency?.cnpj || '');
  const [creci, setCreci] = useState(activeAgency?.creci || '');
  const [phone, setPhone] = useState(activeAgency?.phone || '');
  const [email, setEmail] = useState(activeAgency?.email || '');
  const [city, setCity] = useState(activeAgency?.city || '');
  const [stateUf, setStateUf] = useState(activeAgency?.state || '');
  const [primaryColor, setPrimaryColor] = useState(activeAgency?.primaryColor || '#2563EB');
  const [savingAgency, setSavingAgency] = useState(false);

  // Equipe e Permissões
  const [teamMembers, setTeamMembers] = useState<TeamMemberRecord[]>([]);
  const [loadingTeam, setLoadingTeam] = useState(false);
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<TeamMemberRecord | null>(null);

  // Minha Senha / Credenciais de E-mail
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  // Conta Bancária e Chave Pix de Recebimento
  const [pixKeyType, setPixKeyType] = useState(activeAgency?.receivingAccount?.pixKeyType || 'CNPJ');
  const [pixKey, setPixKey] = useState(activeAgency?.receivingAccount?.pixKey || '');
  const [bankName, setBankName] = useState(activeAgency?.receivingAccount?.bankName || '');
  const [bankBranch, setBankBranch] = useState(activeAgency?.receivingAccount?.bankBranch || '');
  const [bankAccount, setBankAccount] = useState(activeAgency?.receivingAccount?.bankAccount || '');
  const [bankAccountType, setBankAccountType] = useState(
    activeAgency?.receivingAccount?.bankAccountType || 'checking',
  );
  const [accountHolder, setAccountHolder] = useState(
    activeAgency?.receivingAccount?.accountHolder || '',
  );
  const [accountDocument, setAccountDocument] = useState(
    activeAgency?.receivingAccount?.accountDocument || '',
  );
  const [savingReceiving, setSavingReceiving] = useState(false);

  // Assinatura e Auditoria
  const [subscription, setSubscription] = useState<any>(null);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [loadingSubTab, setLoadingSubTab] = useState(false);

  useEffect(() => {
    if (!activeAgency) return;
    setName(activeAgency.name || '');
    setLegalName(activeAgency.legalName || '');
    setCnpj(activeAgency.cnpj || '');
    setCreci(activeAgency.creci || '');
    setPhone(activeAgency.phone || '');
    setEmail(activeAgency.email || '');
    setCity(activeAgency.city || '');
    setStateUf(activeAgency.state || '');
    setPrimaryColor(activeAgency.primaryColor || '#2563EB');
    setPixKeyType(activeAgency.receivingAccount?.pixKeyType || 'CNPJ');
    setPixKey(activeAgency.receivingAccount?.pixKey || '');
    setBankName(activeAgency.receivingAccount?.bankName || '');
    setBankBranch(activeAgency.receivingAccount?.bankBranch || '');
    setBankAccount(activeAgency.receivingAccount?.bankAccount || '');
    setBankAccountType(activeAgency.receivingAccount?.bankAccountType || 'checking');
    setAccountHolder(activeAgency.receivingAccount?.accountHolder || '');
    setAccountDocument(activeAgency.receivingAccount?.accountDocument || '');
  }, [activeAgency]);

  const loadTeam = useCallback(async () => {
    if (!canManageTeam) return;
    setLoadingTeam(true);
    try {
      const data = await apiFetch<{ items: TeamMemberRecord[] }>('/api/team/members');
      setTeamMembers(data.items);
    } catch (err: any) {
      notify(err.message || 'Falha ao carregar equipe.', 'error');
    } finally {
      setLoadingTeam(false);
    }
  }, [apiFetch, canManageTeam, notify]);

  const loadSubscription = useCallback(async () => {
    setLoadingSubTab(true);
    try {
      const data = await apiFetch<{ subscription: any }>('/api/agency/subscription');
      setSubscription(data.subscription);
    } catch {
      // ignore
    } finally {
      setLoadingSubTab(false);
    }
  }, [apiFetch]);

  const loadAudit = useCallback(async () => {
    setLoadingSubTab(true);
    try {
      const data = await apiFetch<{ logs: AuditRow[] }>('/api/agency/audit-logs');
      setAuditLogs(data.logs);
    } catch {
      // ignore
    } finally {
      setLoadingSubTab(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (tab === 'team') loadTeam();
    if (tab === 'plan') loadSubscription();
    if (tab === 'audit') loadAudit();
  }, [tab, loadTeam, loadSubscription, loadAudit]);

  const handleSaveAgency = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAgency(true);
    try {
      await apiFetch('/api/agency', {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          legalName,
          cnpj,
          creci,
          phone,
          email,
          city,
          state: stateUf,
          primaryColor,
        }),
      });
      await refreshSession();
      notify('Dados da imobiliária atualizados.', 'success');
    } catch (err: any) {
      notify(err.message || 'Falha ao salvar alterações.', 'error');
    } finally {
      setSavingAgency(false);
    }
  };

  const handleSaveReceivingAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingReceiving(true);
    try {
      await apiFetch('/api/agency/receiving-account', {
        method: 'PUT',
        body: JSON.stringify({
          pixKeyType: pixKey.trim() ? pixKeyType : null,
          pixKey: pixKey.trim() || null,
          bankName: bankName.trim() || null,
          bankBranch: bankBranch.trim() || null,
          bankAccount: bankAccount.trim() || null,
          bankAccountType,
          accountHolder: accountHolder.trim() || null,
          accountDocument: accountDocument.trim() || null,
        }),
      });
      await refreshSession();
      notify('Chave Pix e conta bancária de recebimento salvas com sucesso.', 'success');
    } catch (err: any) {
      notify(err.message || 'Falha ao salvar dados de recebimento.', 'error');
    } finally {
      setSavingReceiving(false);
    }
  };

  const handleSetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      notify('A nova senha deve ter no mínimo 6 caracteres.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      notify('A confirmação da senha não confere.', 'error');
      return;
    }
    setSavingPassword(true);
    try {
      await apiFetch('/api/auth/set-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: erpUser?.hasPassword ? currentPassword : '',
          newPassword,
        }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await refreshSession();
      notify('Senha de acesso por e-mail salva com sucesso.', 'success');
    } catch (err: any) {
      notify(err.message || 'Falha ao salvar senha.', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleToggleMemberActive = async (member: TeamMemberRecord) => {
    try {
      await apiFetch(`/api/team/members/${member.memberId}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !member.isActive }),
      });
      notify(
        member.isActive ? 'Acesso do funcionário desativado.' : 'Acesso do funcionário reativado.',
        'success',
      );
      loadTeam();
    } catch (err: any) {
      notify(err.message || 'Não foi possível alterar status do funcionário.', 'error');
    }
  };

  const handleDeleteMember = async (member: TeamMemberRecord) => {
    try {
      await apiFetch(`/api/team/members/${member.memberId}`, { method: 'DELETE' });
      notify(`Acesso de "${member.fullName}" removido.`, 'success');
      loadTeam();
    } catch (err: any) {
      notify(err.message || 'Falha ao remover acesso.', 'error');
    }
  };

  const availableTabs: { id: SettingsTab; label: string; show: boolean }[] = [
    { id: 'agency', label: 'Dados da Imobiliária', show: canManageIntegrations },
    { id: 'receiving', label: 'Pix e Conta Recebedora', show: canManageReceiving },
    { id: 'dispatch', label: 'WhatsApp Automático', show: canManageReceiving },
    { id: 'team', label: 'Equipe e Permissões', show: canManageTeam },
    { id: 'account', label: 'Minha Conta e Senha', show: true },
    { id: 'plan', label: 'Plano e Assinatura', show: canManageTeam || canManageIntegrations },
    { id: 'audit', label: 'Auditoria e LGPD', show: canManageTeam || canManageIntegrations },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-fit overflow-x-auto max-w-full">
        {availableTabs
          .filter((item) => item.show)
          .map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                tab === item.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
      </div>

      {tab === 'dispatch' && canManageReceiving && <NotificationSettingsTab />}

      {tab === 'agency' && canManageIntegrations && (
        <form
          onSubmit={handleSaveAgency}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 max-w-3xl"
        >
          <div>
            <h2 className="font-display text-base font-semibold">
              Identidade e Cadastro da Imobiliária
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Informações exclusivas do ambiente privado desta imobiliária.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nome Comercial *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Razão Social
              </label>
              <input
                type="text"
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                CNPJ
              </label>
              <input
                type="text"
                value={cnpj}
                onChange={(e) => setCnpj(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                CRECI Jurídico
              </label>
              <input
                type="text"
                value={creci}
                onChange={(e) => setCreci(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Telefone
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                E-mail Institucional
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Cidade
                </label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  UF
                </label>
                <input
                  type="text"
                  maxLength={2}
                  value={stateUf}
                  onChange={(e) => setStateUf(e.target.value.toUpperCase())}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2 text-sm uppercase focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="submit"
              disabled={savingAgency}
              className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 px-5 py-2 text-xs font-medium text-white cursor-pointer"
            >
              {savingAgency ? 'Salvando...' : 'Salvar Alterações'}
            </button>
          </div>
        </form>
      )}

      {tab === 'receiving' && canManageReceiving && (
        <form
          onSubmit={handleSaveReceivingAccount}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6 max-w-3xl"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold flex items-center gap-2">
                <Landmark className="h-4 w-4 text-blue-600" />
                Chave Pix e Conta Bancária para Recebimento
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Configure a chave Pix ou a conta bancária onde a imobiliária receberá aluguéis,
                taxas e vendas. Esses dados aparecem automaticamente nos demonstrativos financeiros,
                nos PDFs gerados e nos detalhes de cobrança.
              </p>
            </div>
          </div>

          {(activeAgency?.receivingAccount?.pixKey || activeAgency?.receivingAccount?.bankAccount) && (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 text-xs space-y-1">
              <div className="font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5" /> Dados de recebimento ativos
              </div>
              {activeAgency.receivingAccount.pixKey && (
                <div className="text-emerald-900 dark:text-emerald-200 font-mono">
                  Pix ({activeAgency.receivingAccount.pixKeyType}):{' '}
                  {activeAgency.receivingAccount.pixKey}
                </div>
              )}
              {activeAgency.receivingAccount.bankName && (
                <div className="text-emerald-900 dark:text-emerald-200">
                  {activeAgency.receivingAccount.bankName}
                  {activeAgency.receivingAccount.bankBranch
                    ? ` · Ag. ${activeAgency.receivingAccount.bankBranch}`
                    : ''}
                  {activeAgency.receivingAccount.bankAccount
                    ? ` · Conta ${activeAgency.receivingAccount.bankAccount}`
                    : ''}
                </div>
              )}
            </div>
          )}

          {/* Bloco Pix */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
              <QrCode className="h-4 w-4 text-blue-600" />
              Chave Pix Recebedora
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Tipo de Chave Pix
                </label>
                <select
                  value={pixKeyType}
                  onChange={(e) => setPixKeyType(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="CNPJ">CNPJ</option>
                  <option value="CPF">CPF</option>
                  <option value="EMAIL">E-mail</option>
                  <option value="PHONE">Telefone / Celular</option>
                  <option value="EVP">Chave Aleatória (EVP)</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Chave Pix
                </label>
                <input
                  type="text"
                  value={pixKey}
                  onChange={(e) => setPixKey(e.target.value)}
                  placeholder="Ex.: financeiro@imobiliaria.com.br ou 00.000.000/0001-00"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>

          {/* Bloco Conta Bancária */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
              <Building2 className="h-4 w-4 text-blue-600" />
              Dados da Conta Bancária (TED / Depósito / Identificação)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-6 gap-4">
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Banco (Código e Nome)
                </label>
                <input
                  type="text"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="Ex.: 341 - Itaú Unibanco ou 260 - Nubank"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="sm:col-span-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Agência
                </label>
                <input
                  type="text"
                  value={bankBranch}
                  onChange={(e) => setBankBranch(e.target.value)}
                  placeholder="0001"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Conta com Dígito
                </label>
                <input
                  type="text"
                  value={bankAccount}
                  onChange={(e) => setBankAccount(e.target.value)}
                  placeholder="12345-6"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Tipo de Conta
                </label>
                <select
                  value={bankAccountType}
                  onChange={(e) => setBankAccountType(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="checking">Conta Corrente</option>
                  <option value="payment">Conta de Pagamento</option>
                  <option value="savings">Conta Poupança</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Titular / Favorecido
                </label>
                <input
                  type="text"
                  value={accountHolder}
                  onChange={(e) => setAccountHolder(e.target.value)}
                  placeholder="Nome ou Razão Social"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  CPF / CNPJ do Titular
                </label>
                <input
                  type="text"
                  value={accountDocument}
                  onChange={(e) => setAccountDocument(e.target.value)}
                  placeholder="00.000.000/0001-00"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="submit"
              disabled={savingReceiving}
              className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 px-5 py-2 text-xs font-medium text-white cursor-pointer"
            >
              {savingReceiving ? 'Salvando...' : 'Salvar Pix e Conta Recebedora'}
            </button>
          </div>
        </form>
      )}

      {tab === 'team' && canManageTeam && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold flex items-center gap-2">
                <UserCog className="h-4 w-4 text-blue-600" />
                Controle de Equipe e Poderes de Acesso
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Cadastre funcionários com login por e-mail e senha e defina exatamente quais
                módulos e ações cada pessoa pode executar no sistema.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingMember(null);
                setMemberModalOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-4 py-2 transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Novo Funcionário
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            {loadingTeam ? (
              <div className="p-6 space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-12 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                ))}
              </div>
            ) : teamMembers.length === 0 ? (
              <div className="py-12 px-6 text-center">
                <Users className="h-8 w-8 text-slate-300 dark:text-slate-700 mx-auto mb-2" />
                <p className="text-xs text-slate-500">Nenhum membro listado.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-slate-500">
                      <th className="py-3 px-4 text-left font-medium">Usuário</th>
                      <th className="py-3 px-4 text-left font-medium">Cargo / Perfil</th>
                      <th className="py-3 px-4 text-left font-medium">Poderes Ativos</th>
                      <th className="py-3 px-4 text-left font-medium">Credencial</th>
                      <th className="py-3 px-4 text-left font-medium">Status</th>
                      <th className="py-3 px-4 text-right font-medium">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {teamMembers.map((member) => {
                      const eff = getEffectivePermissions(member.role, member.permissionsJson);
                      const enabledCount = ALL_PERMISSION_KEYS.filter((k) => eff[k]).length;
                      const isSelf = member.userId === erpUser?.id;

                      return (
                        <tr
                          key={member.memberId}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        >
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900 dark:text-white">
                              {member.fullName}
                              {isSelf && (
                                <span className="ml-2 text-[11px] text-blue-600 dark:text-blue-400">
                                  (Você)
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono">{member.email}</div>
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-700 dark:text-slate-300">
                            {MEMBER_ROLE_LABELS[member.role] || member.role}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {enabledCount} / {ALL_PERMISSION_KEYS.length} poderes
                          </td>
                          <td className="py-3 px-4">
                            {member.hasPassword ? (
                              <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                E-mail e Senha ativos
                              </span>
                            ) : (
                              <span className="text-slate-500">Somente Google</span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                                member.isActive
                                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                                  : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-500'
                              }`}
                            >
                              {member.isActive ? 'Ativo' : 'Suspenso'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMember(member);
                                  setMemberModalOpen(true);
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium hover:border-blue-500 hover:text-blue-600 cursor-pointer"
                              >
                                <Edit3 className="h-3 w-3" /> Configurar Poderes
                              </button>
                              {!isSelf && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleMemberActive(member)}
                                    className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    {member.isActive ? 'Suspender' : 'Ativar'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteMember(member)}
                                    title="Remover da equipe"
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
            )}
          </div>
        </div>
      )}

      {tab === 'account' && (
        <form
          onSubmit={handleSetPassword}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 max-w-xl"
        >
          <div>
            <h2 className="font-display text-base font-semibold">
              Minha Conta e Senha de Acesso
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Defina ou altere sua senha para acessar o sistema (ou o Portal do Gestor) utilizando{' '}
              <span className="font-mono font-medium text-slate-700 dark:text-slate-200">
                {erpUser?.email}
              </span>
              .
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 text-xs flex items-center justify-between">
            <div>
              <div className="font-medium text-slate-800 dark:text-slate-200">
                {erpUser?.fullName}
              </div>
              <div className="text-slate-500 font-mono mt-0.5">
                Perfil nesta empresa: {activeAgency ? MEMBER_ROLE_LABELS[activeAgency.role] : '—'}
              </div>
            </div>
            <span
              className={`font-medium ${
                erpUser?.hasPassword ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600'
              }`}
            >
              {erpUser?.hasPassword ? 'Senha configurada' : 'Sem senha local'}
            </span>
          </div>

          {erpUser?.hasPassword && (
            <div>
              <label className="block text-xs font-medium mb-1">Senha Atual *</label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Nova Senha *</label>
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Confirmar Nova Senha *</label>
              <input
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repita a senha"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="submit"
              disabled={savingPassword}
              className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 px-5 py-2 text-xs font-medium text-white cursor-pointer"
            >
              {savingPassword
                ? 'Salvando senha...'
                : erpUser?.hasPassword
                  ? 'Atualizar Senha'
                  : 'Definir Senha de Acesso'}
            </button>
          </div>
        </form>
      )}

      {tab === 'plan' && (canManageTeam || canManageIntegrations) && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h2 className="font-display text-base font-semibold mb-1">Assinatura Atual</h2>
            {loadingSubTab ? (
              <div className="h-16 rounded bg-slate-100 dark:bg-slate-800 animate-pulse mt-3" />
            ) : subscription ? (
              <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                <div>
                  <span className="text-slate-500 block">Plano Ativo</span>
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    {subscription.planName}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Mensalidade</span>
                  <span className="text-sm font-mono font-semibold tabular-nums">
                    {formatCurrencyBRL(subscription.amountCents)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Limites</span>
                  <span className="text-sm font-mono">
                    {subscription.maxUsers} usuários · {subscription.maxProperties} imóveis
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Status</span>
                  <span className="text-sm font-medium text-emerald-600 dark:text-emerald-400 uppercase">
                    {subscription.status}
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 mt-2">Nenhuma assinatura encontrada.</p>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {plans.map((p) => (
              <div
                key={p.id}
                className={`rounded-xl border p-5 bg-white dark:bg-slate-900 ${
                  subscription?.planCode === p.code
                    ? 'border-blue-600'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="font-display font-semibold text-sm">{p.name}</div>
                <div className="font-mono text-xl font-semibold tabular-nums my-2">
                  {formatCurrencyBRL(p.monthlyPriceCents)}
                  <span className="text-xs font-sans font-normal text-slate-500">/mês</span>
                </div>
                <p className="text-xs text-slate-500 mb-3">{p.description}</p>
                <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                  {p.featuresJson.map((f, i) => (
                    <li key={i}>· {f}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'audit' && (canManageTeam || canManageIntegrations) && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold">
                Registro de Auditoria e Conformidade LGPD
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Rastreamento das criações, edições, exclusões e alterações de configuração.
              </p>
            </div>
            <ShieldCheck className="h-5 w-5 text-blue-600 dark:text-blue-400" />
          </div>

          {loadingSubTab ? (
            <div className="p-6 space-y-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-9 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
              ))}
            </div>
          ) : auditLogs.length === 0 ? (
            <p className="p-6 text-xs text-slate-500">Nenhum evento registrado ainda.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-slate-500">
                    <th className="py-2.5 px-4 text-left font-medium">Data / Hora</th>
                    <th className="py-2.5 px-4 text-left font-medium">Usuário</th>
                    <th className="py-2.5 px-4 text-left font-medium">Ação</th>
                    <th className="py-2.5 px-4 text-left font-medium">Descrição</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {formatDateTimeBR(log.createdAt)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {log.actorName || log.actorEmail || 'Sistema'}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {log.entityType}:{log.action}
                      </td>
                      <td className="py-2.5 px-4 text-slate-800 dark:text-slate-200">
                        {log.summary}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {memberModalOpen && (
        <TeamMemberModal
          initial={editingMember}
          canAssignAdmin={activeAgency?.role === 'admin'}
          onClose={() => setMemberModalOpen(false)}
          onSaved={() => {
            setMemberModalOpen(false);
            loadTeam();
          }}
        />
      )}
    </div>
  );
}

function TeamMemberModal({
  initial,
  canAssignAdmin,
  onClose,
  onSaved,
}: {
  initial: TeamMemberRecord | null;
  canAssignAdmin: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const [fullName, setFullName] = useState(initial?.fullName || '');
  const [email, setEmail] = useState(initial?.email || '');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<MemberRole>(initial?.role || 'broker');
  const [permissions, setPermissions] = useState<Record<string, boolean>>(() =>
    initial
      ? getEffectivePermissions(initial.role, initial.permissionsJson)
      : { ...ROLE_DEFAULT_PERMISSIONS.broker },
  );
  const [saving, setSaving] = useState(false);

  const handleRoleChange = (nextRole: MemberRole) => {
    setRole(nextRole);
    setPermissions({ ...ROLE_DEFAULT_PERMISSIONS[nextRole] });
  };

  const togglePermission = (key: string) => {
    if (role === 'admin') return;
    setPermissions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const applyAll = (value: boolean) => {
    if (role === 'admin') return;
    const next: Record<string, boolean> = {};
    for (const k of ALL_PERMISSION_KEYS) {
      next[k] = value;
    }
    setPermissions(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (initial) {
        await apiFetch(`/api/team/members/${initial.memberId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            fullName: fullName.trim(),
            role,
            permissionsJson: permissions,
            newPassword: password || undefined,
          }),
        });
        notify('Permissões e dados do funcionário atualizados.', 'success');
      } else {
        await apiFetch('/api/team/members', {
          method: 'POST',
          body: JSON.stringify({
            fullName: fullName.trim(),
            email: email.trim(),
            password,
            role,
            permissionsJson: permissions,
          }),
        });
        notify('Funcionário cadastrado e permissões aplicadas.', 'success');
      }
      onSaved();
    } catch (err: any) {
      notify(err.message || 'Falha ao salvar funcionário.', 'error');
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
        className="w-full max-w-3xl max-h-[92vh] overflow-hidden flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div>
            <h3 className="font-display text-base font-semibold">
              {initial ? `Poderes e Acesso: ${initial.fullName}` : 'Cadastrar Funcionário na Equipe'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Defina o cargo, as credenciais de login e marque exatamente o que este colaborador pode
              acessar.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium mb-1">Nome Completo *</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ex.: Carlos Eduardo Silva"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block font-medium mb-1">E-mail de Login *</label>
              <input
                type="email"
                required
                disabled={Boolean(initial)}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="carlos@imobiliaria.com.br"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
              />
            </div>

            <div>
              <label className="block font-medium mb-1">Cargo / Perfil Base *</label>
              <select
                value={role}
                onChange={(e) => handleRoleChange(e.target.value as MemberRole)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="broker">Corretor de Imóveis</option>
                <option value="financial">Financeiro / Cobrança</option>
                <option value="assistant">Assistente Administrativo</option>
                <option value="manager">Gerente / Gestor</option>
                <option value="viewer">Consulta / Somente Leitura</option>
                {canAssignAdmin && <option value="admin">Administrador Geral (Acesso Total)</option>}
              </select>
            </div>

            <div>
              <label className="block font-medium mb-1">
                {initial ? 'Redefinir Senha (opcional)' : 'Senha Inicial de Acesso *'}
              </label>
              <input
                type="password"
                required={!initial}
                minLength={initial && !password ? undefined : 6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={initial ? 'Deixe em branco para manter' : 'Mínimo 6 caracteres'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-display text-sm font-semibold">
                  Matriz de Poderes do Funcionário
                </h4>
                <p className="text-[11px] text-slate-500">
                  {role === 'admin'
                    ? 'O perfil Administrador Geral possui todos os poderes liberados automaticamente.'
                    : 'Personalize livremente quais módulos aparecem no menu e quais ações este usuário pode executar.'}
                </p>
              </div>
              {role !== 'admin' && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPermissions({ ...ROLE_DEFAULT_PERMISSIONS[role] })}
                    className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Padrão do cargo
                  </button>
                  <button
                    type="button"
                    onClick={() => applyAll(true)}
                    className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Liberar tudo
                  </button>
                  <button
                    type="button"
                    onClick={() => applyAll(false)}
                    className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Limpar tudo
                  </button>
                </div>
              )}
            </div>

            {PERMISSION_GROUPS.map((group) => (
              <div key={group.title} className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {group.title}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {group.items.map((perm) => {
                    const checked = role === 'admin' ? true : Boolean(permissions[perm.key]);
                    return (
                      <label
                        key={perm.key}
                        className={`flex items-start gap-2.5 rounded-lg border p-3 transition-colors ${
                          role === 'admin' ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'
                        } ${
                          checked
                            ? 'border-blue-500/60 bg-blue-50/50 dark:bg-blue-950/20'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={role === 'admin'}
                          checked={checked}
                          onChange={() => togglePermission(perm.key)}
                          className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                        />
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-white">
                            {perm.label}
                          </div>
                          <div className="text-[11px] text-slate-500 leading-snug mt-0.5">
                            {perm.description}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 px-5 py-2 text-xs font-medium text-white cursor-pointer"
            >
              {saving ? 'Salvando...' : initial ? 'Salvar Poderes do Funcionário' : 'Cadastrar Funcionário'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
