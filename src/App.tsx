import React, { useEffect, useState } from 'react';
import { Building2, ShieldAlert } from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { ToastProvider } from './contexts/ToastContext';
import { AppShell } from './components/AppShell';
import { DashboardView } from './components/DashboardView';
import { LoginAndOnboarding } from './components/LoginAndOnboarding';
import { ContractsModule } from './components/ContractsModule';
import { ChargesModule } from './components/ChargesModule';
import { CommissionsModule } from './components/CommissionsModule';
import { DocumentsModule } from './components/DocumentsModule';
import { FinancialModule } from './components/FinancialModule';
import { NegotiationsModule } from './components/NegotiationsModule';
import { PeopleModule } from './components/PeopleModule';
import { ProcessesModule } from './components/ProcessesModule';
import { PropertiesModule } from './components/PropertiesModule';
import { ReportsModule } from './components/ReportsModule';
import { SettingsView } from './components/SettingsView';
import { SuperAdminView } from './components/SuperAdminView';
import { PermissionKey } from './lib/permissions';
import { ModuleKey, PersonRoleType } from './types/erp';

const ROLE_SHORTCUT_MAP: Partial<Record<ModuleKey, PersonRoleType>> = {
  owners: 'owner',
  tenants: 'tenant',
  buyers: 'buyer',
  brokers: 'broker',
  employees: 'employee',
};

const MODULE_PERMISSION_MAP: Record<ModuleKey, PermissionKey> = {
  dashboard: 'dashboard',
  properties: 'properties',
  people: 'people',
  owners: 'people',
  tenants: 'people',
  buyers: 'people',
  brokers: 'people',
  employees: 'people',
  negotiations: 'negotiations',
  contracts: 'contracts',
  processes: 'processes',
  documents: 'documents',
  financial: 'financial',
  receivables: 'financial',
  charges: 'charges',
  commissions: 'commissions',
  reports: 'dashboard',
  settings: 'settings',
  superadmin: 'settings',
};

function ErpWorkspace() {
  const { isAuthenticated, activeAgency, erpUser, loading, can } = useAuth();
  const [activeModule, setActiveModule] = useState<ModuleKey>('dashboard');
  const [personCreateSignal, setPersonCreateSignal] = useState(0);
  const [propertyCreateSignal, setPropertyCreateSignal] = useState(0);
  const [negotiationCreateSignal, setNegotiationCreateSignal] = useState(0);
  const [contractCreateSignal, setContractCreateSignal] = useState(0);
  const [processCreateSignal, setProcessCreateSignal] = useState(0);
  const [documentCreateSignal, setDocumentCreateSignal] = useState(0);
  const [financialCreateSignal, setFinancialCreateSignal] = useState(0);
  const [chargeCreateSignal, setChargeCreateSignal] = useState(0);

  // Caso o colaborador não tenha acesso ao módulo atual (ex.: dashboard desativado), redireciona para o primeiro permitido
  useEffect(() => {
    if (!activeAgency) return;
    if (activeModule === 'superadmin') {
      if (!erpUser?.isSaasAdmin) setActiveModule('dashboard');
      return;
    }
    const reqPerm = MODULE_PERMISSION_MAP[activeModule];
    if (reqPerm && !can(reqPerm)) {
      const order: ModuleKey[] = [
        'dashboard',
        'properties',
        'people',
        'negotiations',
        'contracts',
        'processes',
        'documents',
        'financial',
        'charges',
        'commissions',
        'settings',
      ];
      const firstAllowed = order.find((m) => can(MODULE_PERMISSION_MAP[m]));
      if (firstAllowed && firstAllowed !== activeModule) {
        setActiveModule(firstAllowed);
      }
    }
  }, [activeAgency, activeModule, can]);

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 gap-3">
        <div className="h-10 w-10 rounded-lg bg-[#0B1528] dark:bg-blue-600 flex items-center justify-center">
          <Building2 className="h-5 w-5 text-white animate-pulse" />
        </div>
        <span className="text-xs font-medium">Carregando ambiente corporativo...</span>
      </div>
    );
  }

  if (!isAuthenticated || !activeAgency) {
    return <LoginAndOnboarding />;
  }

  const isPeopleModule =
    activeModule === 'people' || Boolean(ROLE_SHORTCUT_MAP[activeModule]);
  const isFinancialModule =
    activeModule === 'financial' || activeModule === 'receivables';

  const hasCurrentModuleAccess =
    activeModule === 'superadmin'
      ? Boolean(erpUser?.isSaasAdmin)
      : can(MODULE_PERMISSION_MAP[activeModule]);

  const primaryAction = !hasCurrentModuleAccess
    ? null
    : activeModule === 'properties' && can('properties_write') ? (
      <button
        type="button"
        onClick={() => setPropertyCreateSignal((s) => s + 1)}
        className="rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-3.5 py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        + Novo Imóvel
      </button>
    ) : isPeopleModule && can('people_write') ? (
      <button
        type="button"
        onClick={() => setPersonCreateSignal((s) => s + 1)}
        className="rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-3.5 py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        + Nova Pessoa
      </button>
    ) : activeModule === 'negotiations' && can('negotiations_write') ? (
      <button
        type="button"
        onClick={() => setNegotiationCreateSignal((s) => s + 1)}
        className="rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-3.5 py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        + Nova Negociação
      </button>
    ) : activeModule === 'contracts' && can('contracts_write') ? (
      <button
        type="button"
        onClick={() => setContractCreateSignal((s) => s + 1)}
        className="rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-3.5 py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        + Novo Contrato
      </button>
    ) : activeModule === 'processes' && can('processes_write') ? (
      <button
        type="button"
        onClick={() => setProcessCreateSignal((s) => s + 1)}
        className="rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-3.5 py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        + Novo Processo
      </button>
    ) : activeModule === 'documents' && can('documents_write') ? (
      <button
        type="button"
        onClick={() => setDocumentCreateSignal((s) => s + 1)}
        className="rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-3.5 py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        + Enviar Documento
      </button>
    ) : isFinancialModule && can('financial_write') ? (
      <button
        type="button"
        onClick={() => setFinancialCreateSignal((s) => s + 1)}
        className="rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-3.5 py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        {activeModule === 'receivables' ? '+ Novo Recebível' : '+ Novo Lançamento'}
      </button>
    ) : activeModule === 'charges' && can('charges_emit') ? (
      <button
        type="button"
        onClick={() => setChargeCreateSignal((s) => s + 1)}
        className="rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-3.5 py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        + Emitir Cobrança
      </button>
    ) : null;

  return (
    <AppShell
      activeModule={activeModule}
      onSelectModule={setActiveModule}
      primaryAction={primaryAction}
    >
      {!hasCurrentModuleAccess ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-16 px-6 text-center max-w-lg mx-auto my-8">
          <ShieldAlert className="h-10 w-10 text-amber-500 mx-auto mb-3" />
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-1">
            Acesso restrito pelo gestor
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Seu perfil atual não possui permissão habilitada para este módulo. Caso precise acessar,
            solicite ao gestor da imobiliária em Configurações &gt; Equipe e Permissões.
          </p>
        </div>
      ) : (
        <>
          {activeModule === 'dashboard' && <DashboardView onNavigate={setActiveModule} />}
          {activeModule === 'properties' && (
            <PropertiesModule createSignal={propertyCreateSignal} />
          )}
          {isPeopleModule && (
            <PeopleModule
              defaultRoleFilter={ROLE_SHORTCUT_MAP[activeModule] ?? ''}
              createSignal={personCreateSignal}
            />
          )}
          {activeModule === 'negotiations' && (
            <NegotiationsModule
              createSignal={negotiationCreateSignal}
              onNavigate={setActiveModule}
            />
          )}
          {activeModule === 'contracts' && (
            <ContractsModule createSignal={contractCreateSignal} />
          )}
          {activeModule === 'processes' && (
            <ProcessesModule createSignal={processCreateSignal} />
          )}
          {activeModule === 'documents' && (
            <DocumentsModule createSignal={documentCreateSignal} />
          )}
          {isFinancialModule && (
            <FinancialModule
              initialView={activeModule === 'receivables' ? 'receivables' : 'overview'}
              createSignal={financialCreateSignal}
            />
          )}
          {activeModule === 'charges' && (
            <ChargesModule createSignal={chargeCreateSignal} onNavigate={setActiveModule} />
          )}
          {activeModule === 'commissions' && <CommissionsModule />}
          {activeModule === 'reports' && <ReportsModule />}
          {activeModule === 'settings' && <SettingsView />}
          {activeModule === 'superadmin' && erpUser?.isSaasAdmin && <SuperAdminView />}
        </>
      )}
    </AppShell>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <ErpWorkspace />
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
