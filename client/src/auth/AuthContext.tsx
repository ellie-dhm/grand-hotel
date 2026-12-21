import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { api, tokenStore } from '../lib/api';
import type { User } from '../lib/types';

interface SignupInput {
  fullName: string;
  email: string;
  password: string;
  phone?: string;
}

interface AuthState {
  user: User | null;
  /** true while we check a saved token on first load */
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  signup: (input: SignupInput) => Promise<User>;
  logout: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(() => !!tokenStore.get());

  // Restore the session from a saved token
  useEffect(() => {
    if (!tokenStore.get()) return;
    api
      .get<User>('/auth/me')
      .then(setUser)
      .catch(() => tokenStore.clear())
      .finally(() => setLoading(false));
  }, []);

  const logout = useCallback(() => {
    tokenStore.clear();
    setUser(null);
  }, []);

  // The API client fires this when a request comes back 401 (expired token)
  useEffect(() => {
    const onExpired = () => {
      setUser(null);
      toast.error('Your session has expired. Please sign in again.');
    };
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      loading,
      logout,
      login: async (email, password) => {
        const res = await api.post<{ token: string; user: User }>('/auth/login', { email, password });
        tokenStore.set(res.token);
        setUser(res.user);
        return res.user;
      },
      signup: async (input) => {
        const res = await api.post<{ token: string; user: User }>('/auth/signup', input);
        tokenStore.set(res.token);
        setUser(res.user);
        return res.user;
      },
    }),
    [user, loading, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

export const isStaff = (u: User | null) => u?.role === 'receptionist' || u?.role === 'admin';
