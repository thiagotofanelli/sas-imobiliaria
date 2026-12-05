import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  BarChart3,
  Bell,
  Briefcase,
  Building2,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  CreditCard,
  Crown,
  FileSignature,
  FolderOpen,
  Handshake,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Percent,
  Plus,
  Settings,
  Sun,
  UserCheck,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { formatDateTimeBR, MEMBER_ROLE_LABELS } from '../lib/formatters';
import { PermissionKey } from '../lib/permissions';
import { ModuleKey, NotificationRecord } from '../types/erp';
import { NewAgencyModal } from './NewAgencyModal';

interface NavItem {
  key: ModuleKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  phase?: number;
  permission?: PermissionKey;
  saasAdminOnly?: boolean;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Visão Geral',
    items: [{ key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, permission: 'dashboard' }],
  },
  {
    title: 'Carteira & Pessoas',
    items: [
      { key: 'properties', label: 'Imóveis', icon: Home, permission: 'properties' },
      { key: 'people', label: 'Pessoas', icon: Users, permission: 'people' },
      { key: 'owners', label: 'Proprietários', icon: UserCheck, permission: 'people' },
      { key: 'tenants', label: 'Inquilinos', icon: Users, permission: 'people' },
      { key: 'buyers', label: 'Compradores', icon: Briefcase, permission: 'people' },
      { key: 'brokers', label: 'Corretores', icon: Handshake, permission: 'people' },
      { key: 'employees', label: 'Funcionários', icon: UserCog, permission: 'people' },
    ],
  },
  {
    title: 'Comercial & Operação',
    items: [
      { key: 'negotiations', label: 'Negociações', icon: Handshake, permission: 'negotiations' },
      { key: 'contracts', label: 'Contratos', icon: FileSignature, permission: 'contracts' },
      { key: 'processes', label: 'Processos', icon: ClipboardList, permission: 'processes' },
      { key: 'documents', label: 'Documentos', icon: FolderOpen, permission: 'documents' },
    ],
  },
  {
    title: 'Financeiro & Cobranças',
    items: [
      { key: 'financial', label: 'Financeiro', icon: Wallet, permission: 'financial' },
      { key: 'charges', label: 'Cobranças e Pix', icon: CreditCard, permission: 'charges' },
      { key: 'receivables', label: 'Contas a Receber', icon: ArrowDownLeft, permission: 'financial' },
      { key: 'commissions', label: 'Comissões', icon: Percent, permission: 'commissions' },
    ],
  },
  {
    title: 'Gestão & Sistema',
    items: [
      { key: 'reports', label: 'Relatórios', icon: BarChart3, permission: 'dashboard' },
      { key: 'settings', label: 'Configurações', icon: Settings, permission: 'settings' },
      { key: 'superadmin', label: 'Painel Super Admin', icon: Crown, saasAdminOnly: true },
    ],
  },
];

export const MODULE_META: Record<ModuleKey, { title: string; section: string }> = {
  dashboard: { title: 'Dashboard Executivo', section: 'Visão Geral' },
  properties: { title: 'Carteira de Imóveis', section: 'Carteira & Pessoas' },
  people: { title: 'Cadastro Unificado de Pessoas', section: 'Carteira & Pessoas' },
  owners: { title: 'Proprietários', section: 'Carteira & Pessoas' },
  tenants: { title: 'Inquilinos', section: 'Carteira & Pessoas' },
  buyers: { title: 'Compradores e Interessados', section: 'Carteira & Pessoas' },
  brokers: { title: 'Corretores', section: 'Carteira & Pessoas' },
  employees: { title: 'Funcionários', section: 'Carteira & Pessoas' },
  negotiations: { title: 'Negociações', section: 'Comercial & Operação' },
  contracts: { title: 'Contratos', section: 'Comercial & Operação' },
  processes: { title: 'Processos Administrativos', section: 'Comercial & Operação' },
  documents: { title: 'Repositório de Documentos', section: 'Comercial & Operação' },
  financial: { title: 'Gestão Financeira', section: 'Financeiro & Cobranças' },
  charges: { title: 'Cobranças Pix', section: 'Financeiro & Cobranças' },
  receivables: { title: 'Contas a Receber', section: 'Financeiro & Cobranças' },
  commissions: { title: 'Comissões e Repasses', section: 'Financeiro & Cobranças' },
  reports: { title: 'Relatórios Gerenciais', section: 'Gestão & Sistema' },
  settings: { title: 'Configurações da Imobiliária', section: 'Gestão & Sistema' },
  superadmin: { title: 'Painel Master (Super Admin)', section: 'Administração da Plataforma' },
};

interface AppShellProps {
  activeModule: ModuleKey;
  onSelectModule: (mod: ModuleKey) => void;
  primaryAction?: React.ReactNode;
  children: React.ReactNode;
}

export function AppShell({
  activeModule,
  onSelectModule,
  primaryAction,
  children,
}: AppShellProps) {
  const { erpUser, agencies, activeAgency, selectAgency, logout, can, apiFetch } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { notify } = useToast();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [agencyMenuOpen, setAgencyMenuOpen] = useState(false);
  const [newAgencyOpen, setNewAgencyOpen] = useState(false);

  // Central de Notificações In-App
  const [notifOpen, setNotifOpen] = useState(false);
  const [notificationsList, setNotificationsList] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const loadNotifications = useCallback(async () => {
    if (!activeAgency) return;
    try {
      const data = await apiFetch<{ items: NotificationRecord[]; unreadCount: number }>(
        '/api/notifications',
      );
      setNotificationsList(data.items || []);
      setUnreadCount(data.unreadCount || 0);
    } catch {
      // ignore silent polling errors
    }
  }, [activeAgency, apiFetch]);

  useEffect(() => {
    loadNotifications();
    const timer = window.setInterval(loadNotifications, 60_000);
    return () => window.clearInterval(timer);
  }, [loadNotifications]);

  const handleMarkNotifRead = async (notif: NotificationRecord) => {
    if (!notif.readAt) {
      try {
        await apiFetch(`/api/notifications/${notif.id}/read`, { method: 'POST' });
        setNotificationsList((prev) =>
          prev.map((n) => (n.id === notif.id ? { ...n, readAt: new Date().toISOString() } : n)),
        );
        setUnreadCount((c) => Math.max(0, c - 1));
      } catch {
        // ignore
      }
    }
    setNotifOpen(false);
    if (notif.entityType === 'contract' && can('contracts')) {
      onSelectModule('contracts');
    } else if (notif.entityType === 'charge' && can('charges')) {
      onSelectModule('charges');
    } else if (notif.entityType === 'financial' && can('financial')) {
      onSelectModule('financial');
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST' });
      const nowIso = new Date().toISOString();
      setNotificationsList((prev) => prev.map((n) => ({ ...n, readAt: n.readAt || nowIso })));
      setUnreadCount(0);
      notify('Todas as notificações marcadas como lidas.', 'success');
    } catch {
      // ignore
    }
  };

  const visibleGroups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((item) => {
      if (item.saasAdminOnly) return Boolean(erpUser?.isSaasAdmin);
      return !item.permission || can(item.permission);
    }),
  })).filter((g) => g.items.length > 0);

  const meta = MODULE_META[activeModule];

  const handleNavClick = (mod: ModuleKey) => {
    onSelectModule(mod);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0B1528] text-slate-300 select-none">
      {/* Brand + Collapse */}
      <div className="flex h-16 items-center justify-between px-4 border-b border-slate-800/80 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-blue-600 flex items-center justify-center shrink-0">
            <Building2 className="h-4 w-4 text-white" />
          </div>
          {!collapsed && (
            <span className="font-display font-semibold text-base text-white tracking-tight truncate">
              ImobCore ERP
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
          className="hidden lg:inline-flex p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800/70 transition-colors"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Fechar menu"
          className="lg:hidden p-1.5 rounded-md text-slate-400 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Seletor Multiempresa */}
      {!collapsed && (
        <div className="px-3 py-3 border-b border-slate-800/80 relative">
          <button
            type="button"
            onClick={() => setAgencyMenuOpen((v) => !v)}
            className="w-full flex items-center justify-between gap-2 rounded-lg bg-slate-900/80 border border-slate-800 px-3 py-2 text-left hover:border-slate-700 transition-colors cursor-pointer"
          >
            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 leading-none mb-1">Imobiliária Ativa</div>
              <div className="text-xs font-medium text-white truncate">
                {activeAgency?.name || 'Selecionar'}
              </div>
            </div>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          </button>

          {agencyMenuOpen && (
            <div className="absolute left-3 right-3 top-full mt-1 z-30 rounded-lg border border-slate-700 bg-slate-900 shadow-xl py-1">
              {agencies.map((ag) => (
                <button
                  key={ag.id}
                  type="button"
                  onClick={() => {
                    selectAgency(ag.id);
                    setAgencyMenuOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-slate-800 ${
                    ag.id === activeAgency?.id ? 'text-blue-400 font-medium' : 'text-slate-200'
                  }`}
                >
                  <span className="truncate">{ag.name}</span>
                  <span className="text-[10px] text-slate-400 ml-2 shrink-0">
                    {MEMBER_ROLE_LABELS[ag.role]}
                  </span>
                </button>
              ))}
              <div className="border-t border-slate-800 mt-1 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setAgencyMenuOpen(false);
                    setNewAgencyOpen(true);
                  }}
                  className="w-full text-left px-3 py-2 text-xs text-blue-400 hover:bg-slate-800 flex items-center gap-1.5"
                >
                  <Plus className="h-3.5 w-3.5" /> Nova Imobiliária
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Navegação filtrada por permissão */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
        {visibleGroups.map((group) => (
          <div key={group.title}>
            {!collapsed && (
              <div className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-500">
                {group.title}
              </div>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeModule === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleNavClick(item.key)}
                    title={collapsed ? item.label : undefined}
                    className={`w-full flex items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!collapsed && item.phase && (
                      <span
                        className={`text-[10px] font-mono shrink-0 ${
                          isActive ? 'text-blue-100' : 'text-slate-500'
                        }`}
                      >
                        F{item.phase}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Perfil do Usuário */}
      <div className="p-3 border-t border-slate-800/80 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {erpUser?.avatarUrl ? (
              <img
                src={erpUser.avatarUrl}
                alt={erpUser.fullName}
                referrerPolicy="no-referrer"
                className="h-8 w-8 rounded-lg object-cover shrink-0 bg-slate-800"
              />
            ) : (
              <div className="h-8 w-8 rounded-lg bg-slate-800 flex items-center justify-center text-xs font-medium text-white shrink-0">
                {erpUser?.fullName?.slice(0, 2).toUpperCase() || 'US'}
              </div>
            )}
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-xs font-medium text-white truncate">{erpUser?.fullName}</div>
                <div className="text-[11px] text-slate-400 truncate">
                  {activeAgency ? MEMBER_ROLE_LABELS[activeAgency.role] : erpUser?.email}
                </div>
              </div>
            )}
          </div>
          {!collapsed && (
            <button
              type="button"
              onClick={logout}
              title="Sair da conta"
              className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Sidebar Desktop */}
      <aside
        className={`hidden lg:block shrink-0 transition-[width] duration-200 ${
          collapsed ? 'w-[72px]' : 'w-[260px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Drawer Mobile */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 w-[264px] max-w-[85vw] h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Área Principal */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-16 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Abrir navegação"
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {meta.section}
              </span>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">/</span>
              <h1 className="font-display font-semibold text-slate-900 dark:text-white truncate">
                {meta.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 relative">
            <button
              type="button"
              onClick={() => {
                setNotifOpen((v) => !v);
                if (!notifOpen) loadNotifications();
              }}
              aria-label="Central de notificações"
              className="relative inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setNotifOpen(false)}
                />
                <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 z-40 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        Central de Notificações
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {unreadCount > 0
                          ? `${unreadCount} alerta(s) não lido(s)`
                          : 'Tudo em dia na imobiliária'}
                      </div>
                    </div>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:underline cursor-pointer"
                      >
                        <CheckCheck className="h-3.5 w-3.5" /> Marcar lidas
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notificationsList.length === 0 ? (
                      <div className="py-8 px-4 text-center text-xs text-slate-500">
                        Nenhuma notificação registrada até o momento.
                      </div>
                    ) : (
                      notificationsList.map((n) => {
                        const dotColor =
                          n.level === 'danger'
                            ? 'bg-rose-500'
                            : n.level === 'warning'
                              ? 'bg-amber-500'
                              : n.level === 'success'
                                ? 'bg-emerald-500'
                                : 'bg-blue-500';
                        return (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => handleMarkNotifRead(n)}
                            className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer flex items-start gap-2.5 ${
                              !n.readAt ? 'bg-blue-50/40 dark:bg-blue-950/15' : ''
                            }`}
                          >
                            <span
                              className={`h-2 w-2 rounded-full mt-1.5 shrink-0 ${
                                !n.readAt ? dotColor : 'bg-slate-300 dark:bg-slate-700'
                              }`}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-slate-900 dark:text-white">
                                {n.title}
                              </div>
                              <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-2">
                                {n.message}
                              </p>
                              <div className="text-[10px] font-mono text-slate-400 mt-1">
                                {formatDateTimeBR(n.createdAt)}
                              </div>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Alternar tema claro ou escuro"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Modo Claro</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Modo Escuro</span>
                </>
              )}
            </button>
            {primaryAction}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      <NewAgencyModal open={newAgencyOpen} onClose={() => setNewAgencyOpen(false)} />
    </div>
  );
}
