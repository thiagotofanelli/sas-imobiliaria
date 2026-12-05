import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { User, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { hasPermission, PermissionKey } from '../lib/permissions';
import { AgencySummary, ErpUser, PlanRecord } from '../types/erp';

export type LoginPortal = 'google' | 'staff' | 'manager';

interface AuthContextValue {
  firebaseUser: User | null;
  erpUser: ErpUser | null;
  isAuthenticated: boolean;
  loginPortal: LoginPortal | null;
  agencies: AgencySummary[];
  activeAgency: AgencySummary | null;
  plans: PlanRecord[];
  loading: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string, portal: 'staff' | 'manager') => Promise<void>;
  registerManagerWithEmail: (fullName: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  selectAgency: (agencyId: number) => void;
  refreshSession: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
  can: (permission: PermissionKey) => boolean;
  apiFetch: <T = any>(url: string, options?: RequestInit) => Promise<T>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  // Token de sessão por e-mail/senha mantido exclusivamente em memória JS (nunca em localStorage/sessionStorage)
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const sessionTokenRef = useRef<string | null>(null);
  const [loginPortal, setLoginPortal] = useState<LoginPortal | null>(null);

  const [erpUser, setErpUser] = useState<ErpUser | null>(null);
  const [agencies, setAgencies] = useState<AgencySummary[]>([]);
  const [activeAgencyId, setActiveAgencyId] = useState<number | null>(null);
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    if (sessionTokenRef.current) {
      return sessionTokenRef.current;
    }
    if (auth.currentUser) {
      return auth.currentUser.getIdToken();
    }
    return null;
  }, []);

  const fetchMeWithToken = useCallback(async (token: string) => {
    const res = await fetch('/api/me', {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      throw new Error(payload.error || 'Falha ao carregar sessão corporativa.');
    }
    const data = await res.json();
    setErpUser(data.user);
    setAgencies(data.agencies || []);
    setPlans(data.plans || []);
    setActiveAgencyId((prev) => {
      if (prev && (data.agencies || []).some((a: AgencySummary) => a.id === prev)) {
        return prev;
      }
      return data.agencies?.[0]?.id ?? null;
    });
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (sessionTokenRef.current) {
        return;
      }

      setAuthError(null);
      if (!user) {
        setErpUser(null);
        setAgencies([]);
        setActiveAgencyId(null);
        setLoginPortal(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        const token = await user.getIdToken();
        await fetchMeWithToken(token);
        setLoginPortal('google');
      } catch (err: any) {
        setAuthError(err.message || 'Erro ao inicializar sessão.');
      } finally {
        setLoading(false);
      }
    });
    return () => unsub();
  }, [fetchMeWithToken]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    sessionTokenRef.current = null;
    setSessionToken(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
      setLoginPortal('google');
    } catch (err: any) {
      if (err?.code !== 'auth/popup-closed-by-user') {
        setAuthError(err?.message || 'Não foi possível concluir o login com Google.');
      }
    }
  }, []);

  const signInWithEmail = useCallback(
    async (email: string, password: string, portal: 'staff' | 'manager') => {
      setAuthError(null);
      setLoading(true);
      try {
        if (auth.currentUser) {
          await signOut(auth).catch(() => {});
        }
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, portal }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Falha ao entrar com e-mail e senha.');
        }

        sessionTokenRef.current = data.token;
        setSessionToken(data.token);
        setLoginPortal(portal);
        await fetchMeWithToken(data.token);
      } catch (err: any) {
        sessionTokenRef.current = null;
        setSessionToken(null);
        setErpUser(null);
        const msg = err?.message || 'Não foi possível validar suas credenciais.';
        setAuthError(msg);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [fetchMeWithToken],
  );

  const registerManagerWithEmail = useCallback(
    async (fullName: string, email: string, password: string) => {
      setAuthError(null);
      setLoading(true);
      try {
        if (auth.currentUser) {
          await signOut(auth).catch(() => {});
        }
        const res = await fetch('/api/auth/register-manager', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fullName, email, password }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Falha ao cadastrar conta de gestor.');
        }

        sessionTokenRef.current = data.token;
        setSessionToken(data.token);
        setLoginPortal('manager');
        await fetchMeWithToken(data.token);
      } catch (err: any) {
        sessionTokenRef.current = null;
        setSessionToken(null);
        setErpUser(null);
        const msg = err?.message || 'Não foi possível criar a conta de gestor.';
        setAuthError(msg);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [fetchMeWithToken],
  );

  const logout = useCallback(async () => {
    sessionTokenRef.current = null;
    setSessionToken(null);
    setLoginPortal(null);
    if (auth.currentUser) {
      await signOut(auth);
    }
    setErpUser(null);
    setAgencies([]);
    setActiveAgencyId(null);
    setAuthError(null);
  }, []);

  const selectAgency = useCallback((agencyId: number) => {
    setActiveAgencyId(agencyId);
  }, []);

  const refreshSession = useCallback(async () => {
    const token = await getAccessToken();
    if (!token) return;
    await fetchMeWithToken(token);
  }, [fetchMeWithToken, getAccessToken]);

  const apiFetch = useCallback(
    async <T = any>(url: string, options: RequestInit = {}): Promise<T> => {
      const token = await getAccessToken();
      if (!token) {
        throw new Error('Sessão expirada. Faça login novamente.');
      }
      const headers = new Headers(options.headers || {});
      headers.set('Authorization', `Bearer ${token}`);
      if (activeAgencyId) {
        headers.set('X-Agency-Id', String(activeAgencyId));
      }
      if (options.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }

      const res = await fetch(url, { ...options, headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const error: any = new Error(data.error || 'Erro ao processar solicitação.');
        error.status = res.status;
        error.payload = data;
        throw error;
      }
      return data as T;
    },
    [activeAgencyId, getAccessToken],
  );

  const activeAgency = agencies.find((a) => a.id === activeAgencyId) ?? agencies[0] ?? null;

  const can = useCallback(
    (permission: PermissionKey): boolean => {
      return hasPermission(activeAgency?.role, activeAgency?.permissions, permission);
    },
    [activeAgency],
  );

  const isAuthenticated = Boolean(erpUser && (sessionToken || firebaseUser));

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        erpUser,
        isAuthenticated,
        loginPortal,
        agencies,
        activeAgency,
        plans,
        loading,
        authError,
        signInWithGoogle,
        signInWithEmail,
        registerManagerWithEmail,
        logout,
        selectAgency,
        refreshSession,
        getAccessToken,
        can,
        apiFetch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider.');
  return ctx;
}
