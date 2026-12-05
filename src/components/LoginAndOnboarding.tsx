import React, { useState } from 'react';
import {
  Briefcase,
  Building2,
  Check,
  KeyRound,
  LogOut,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  User,
  UserCog,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { formatCurrencyBRL } from '../lib/formatters';

export function LoginAndOnboarding() {
  const {
    isAuthenticated,
    erpUser,
    plans,
    authError,
    signInWithGoogle,
    signInWithEmail,
    registerManagerWithEmail,
    logout,
    refreshSession,
    apiFetch,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { notify } = useToast();

  const [imgError, setImgError] = useState(false);

  // Estado de Login
  const [portal, setPortal] = useState<'staff' | 'manager'>('staff');
  const [managerMode, setManagerMode] = useState<'login' | 'register'>('login');
  const [loginFullName, setLoginFullName] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Estado de Onboarding
  const [submitting, setSubmitting] = useState(false);
  const [name, setName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [cnpj, setCnpj] = useState('');
  const [creci, setCreci] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [stateUf, setStateUf] = useState('');
  const [planCode, setPlanCode] = useState('pro');

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthSubmitting(true);
    try {
      if (portal === 'manager' && managerMode === 'register') {
        await registerManagerWithEmail(loginFullName.trim(), loginEmail.trim(), loginPassword);
        notify('Conta de gestor criada com sucesso.', 'success');
      } else {
        await signInWithEmail(loginEmail.trim(), loginPassword, portal);
        notify(
          portal === 'manager'
            ? 'Bem-vindo ao Portal do Gestor.'
            : 'Sessão iniciada com sucesso.',
          'success',
        );
      }
    } catch {
      // Erro já exibido no authError
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleCreateAgency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      notify('Informe o nome da imobiliária.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch('/api/agencies', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          legalName: legalName.trim() || undefined,
          cnpj: cnpj.trim() || undefined,
          creci: creci.trim() || undefined,
          phone: phone.trim() || undefined,
          city: city.trim() || undefined,
          state: stateUf.trim() || undefined,
          planCode,
        }),
      });
      await refreshSession();
      notify('Ambiente da imobiliária criado com sucesso.', 'success');
    } catch (err: any) {
      notify(err.message || 'Erro ao criar imobiliária.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // Tela 1: Login corporativo (Colaborador vs Portal do Gestor)
  if (!isAuthenticated) {
    const isManagerRegister = portal === 'manager' && managerMode === 'register';

    return (
      <div className="min-h-screen grid lg:grid-cols-12 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        {/* Coluna visual arquitetônica */}
        <div className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 bg-[#0B1528] overflow-hidden items-end">
          {!imgError ? (
            <img
              src="/src/assets/images/login_architecture_hero_1796363585778.jpg"
              alt="Edifício corporativo contemporâneo ao entardecer"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="absolute inset-0 h-full w-full object-cover opacity-85"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-[#0B1528] via-[#132445] to-[#1E3A5F]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#070E1C]/95 via-[#0B1528]/45 to-transparent" />

          <div className="relative z-10 p-12 max-w-2xl text-white">
            <div className="flex items-center gap-3 mb-6">
              <div className="h-10 w-10 rounded-lg bg-blue-600 flex items-center justify-center">
                <Building2 className="h-5 w-5 text-white" />
              </div>
              <span className="font-display text-lg font-semibold tracking-tight">
                ImobCore ERP
              </span>
            </div>
            <h1 className="font-display text-3xl xl:text-4xl font-semibold leading-tight [text-wrap:balance] mb-4">
              Gestão imobiliária, contratos e cobranças automáticas em um único ambiente.
            </h1>
            <p className="text-slate-300 text-base leading-relaxed max-w-xl">
              Controle completo de carteira de imóveis, cadastro unificado de clientes e
              proprietários, finanças e permissões granulares por colaborador.
            </p>
            <div className="mt-8 pt-6 border-t border-white/15 flex flex-wrap gap-x-8 gap-y-2 text-xs text-slate-300">
              <span>Portal do Gestor e Equipe</span>
              <span aria-hidden="true">·</span>
              <span>Emissão Direta de Pix e Faturas PDF</span>
              <span aria-hidden="true">·</span>
              <span>Auditoria e Conformidade LGPD</span>
            </div>
          </div>
        </div>

        {/* Coluna de autenticação */}
        <div className="lg:col-span-6 xl:col-span-5 flex flex-col justify-between p-6 sm:p-10 xl:p-12 overflow-y-auto">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5 lg:hidden">
              <div className="h-9 w-9 rounded-lg bg-[#0B1528] dark:bg-blue-600 flex items-center justify-center">
                <Building2 className="h-4 w-4 text-white" />
              </div>
              <span className="font-display font-semibold text-base">ImobCore ERP</span>
            </div>
            <div className="hidden lg:block" />
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5" /> Modo Claro
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" /> Modo Escuro
                </>
              )}
            </button>
          </div>

          <div className="w-full max-w-md mx-auto my-8">
            <p className="text-xs font-medium text-blue-600 dark:text-blue-400 mb-2">
              {portal === 'manager'
                ? 'Acesso Administrativo e Controle de Equipe'
                : 'Acesso Operacional Interno'}
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-white mb-2">
              {isManagerRegister
                ? 'Criar conta de Gestor'
                : portal === 'manager'
                  ? 'Portal do Gestor'
                  : 'Entrar no ImobCore ERP'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-6 leading-relaxed">
              {isManagerRegister
                ? 'Cadastre seu usuário gestor para criar o ambiente da imobiliária e configurar as permissões de cada funcionário.'
                : portal === 'manager'
                  ? 'Acesso exclusivo da diretoria e gestores para administrar a empresa, finanças e poderes da equipe.'
                  : 'Utilize o e-mail e a senha configurados pelo gestor da sua imobiliária ou sua conta Google.'}
            </p>

            {/* Seletor de Portal (Colaborador vs Gestor) */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 mb-6">
              <button
                type="button"
                onClick={() => {
                  setPortal('staff');
                  setManagerMode('login');
                }}
                className={`flex items-center justify-center gap-2 rounded-lg py-2.5 px-3 text-xs font-medium transition-colors cursor-pointer ${
                  portal === 'staff'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Briefcase className="h-3.5 w-3.5" />
                Acesso Colaborador
              </button>
              <button
                type="button"
                onClick={() => setPortal('manager')}
                className={`flex items-center justify-center gap-2 rounded-lg py-2.5 px-3 text-xs font-medium transition-colors cursor-pointer ${
                  portal === 'manager'
                    ? 'bg-[#0B1528] dark:bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <UserCog className="h-3.5 w-3.5" />
                Portal do Gestor
              </button>
            </div>

            {authError && (
              <div className="mb-5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-700 dark:text-rose-300 leading-relaxed">
                {authError}
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="space-y-4">
              {isManagerRegister && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Nome Completo do Gestor *
                  </label>
                  <div className="relative">
                    <User className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={loginFullName}
                      onChange={(e) => setLoginFullName(e.target.value)}
                      placeholder="Ex.: Mariana Albuquerque"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  E-mail de Acesso *
                </label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder={
                      portal === 'manager'
                        ? 'gestor@imobiliaria.com.br'
                        : 'colaborador@imobiliaria.com.br'
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Senha *
                </label>
                <div className="relative">
                  <KeyRound className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={authSubmitting}
                className={`w-full rounded-lg font-medium text-sm px-5 py-3 transition-colors cursor-pointer disabled:opacity-60 ${
                  portal === 'manager'
                    ? 'bg-[#0B1528] hover:bg-[#13223F] dark:bg-blue-600 dark:hover:bg-blue-500 text-white'
                    : 'bg-blue-600 hover:bg-blue-500 text-white'
                }`}
              >
                {authSubmitting
                  ? 'Validando acesso...'
                  : isManagerRegister
                    ? 'Criar Conta de Gestor e Continuar'
                    : portal === 'manager'
                      ? 'Entrar como Gestor'
                      : 'Entrar com E-mail e Senha'}
              </button>
            </form>

            {portal === 'manager' && (
              <div className="mt-4 text-center text-xs text-slate-600 dark:text-slate-400">
                {managerMode === 'login' ? (
                  <button
                    type="button"
                    onClick={() => setManagerMode('register')}
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                  >
                    Primeiro acesso como gestor? Cadastrar conta da empresa
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setManagerMode('login')}
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                  >
                    Já possui conta de gestor? Voltar para o login
                  </button>
                )}
              </div>
            )}

            <div className="relative my-6">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-200 dark:border-slate-800" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-slate-50 dark:bg-slate-950 px-3 text-slate-500">
                  ou acesse com conta corporativa
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={signInWithGoogle}
              className="w-full flex items-center justify-center gap-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 font-medium text-sm px-5 py-3 transition-colors cursor-pointer"
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              <span>Entrar com Google</span>
            </button>

            <div className="mt-7 pt-5 border-t border-slate-200 dark:border-slate-800 flex items-start gap-3 text-xs text-slate-500 dark:text-slate-400">
              <ShieldCheck className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Sessões protegidas com verificação no servidor e controle de permissões por
                funcionário e imobiliária.
              </p>
            </div>
          </div>

          <div className="text-xs text-slate-400 dark:text-slate-500">
            ImobCore ERP · Plataforma Corporativa de Gestão Imobiliária
          </div>
        </div>
      </div>
    );
  }

  // Tela 2: Onboarding multiempresa (usuário autenticado sem imobiliária vinculada)
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 py-8 px-4 sm:px-8">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center justify-between pb-6 mb-8 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-[#0B1528] dark:bg-blue-600 flex items-center justify-center">
              <Building2 className="h-4 w-4 text-white" />
            </div>
            <div>
              <span className="font-display font-semibold text-base block">ImobCore ERP</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Conectado como {erpUser?.email}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{theme === 'dark' ? 'Claro' : 'Escuro'}</span>
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" /> Sair
            </button>
          </div>
        </div>

        <div className="mb-8">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight mb-2">
            Configure sua primeira imobiliária
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Cada imobiliária possui ambiente privado, equipe, imóveis, clientes, contratos e
            configurações financeiras independentes.
          </p>
        </div>

        <form
          onSubmit={handleCreateAgency}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-8"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Nome Comercial da Imobiliária *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Atlântica Gestão Imobiliária"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Razão Social
              </label>
              <input
                type="text"
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                placeholder="Atlântica Negócios Imobiliários Ltda."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                CNPJ
              </label>
              <input
                type="text"
                value={cnpj}
                onChange={(e) => setCnpj(e.target.value)}
                placeholder="00.000.000/0001-00"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                CRECI Jurídico
              </label>
              <input
                type="text"
                value={creci}
                onChange={(e) => setCreci(e.target.value)}
                placeholder="Ex.: CRECI-J 12345"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Telefone Comercial
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(11) 3000-0000"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Cidade
              </label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="São Paulo"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                UF
              </label>
              <input
                type="text"
                maxLength={2}
                value={stateUf}
                onChange={(e) => setStateUf(e.target.value.toUpperCase())}
                placeholder="SP"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm uppercase focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {plans.length > 0 && (
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
                Plano Comercial da Imobiliária
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {plans.map((p) => {
                  const selected = planCode === p.code;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPlanCode(p.code)}
                      className={`text-left rounded-xl border p-4 transition-all cursor-pointer ${
                        selected
                          ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30 ring-1 ring-blue-600'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-display font-semibold text-sm">{p.name}</span>
                        {selected && <Check className="h-4 w-4 text-blue-600" />}
                      </div>
                      <div className="font-mono text-lg font-semibold text-slate-900 dark:text-white tabular-nums mb-2">
                        {formatCurrencyBRL(p.monthlyPriceCents)}
                        <span className="text-xs font-sans font-normal text-slate-500">/mês</span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                        {p.description}
                      </p>
                      <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                        {p.featuresJson.slice(0, 3).map((feat, idx) => (
                          <li key={idx}>· {feat}</li>
                        ))}
                      </ul>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-medium px-6 py-2.5 transition-colors cursor-pointer"
            >
              {submitting ? 'Criando ambiente...' : 'Criar Ambiente da Imobiliária'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
