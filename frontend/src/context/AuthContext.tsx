import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  getStoredToken,
  isDemoJwt,
  registerUnauthorizedHandler,
  setStoredToken,
} from "../api/client";
import { authApi } from "../api/services";
import type { User } from "../types/api";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

let bootstrapAuthPromise: Promise<User | null> | null = null;

async function initializeAuthSession(): Promise<User | null> {
  const token = getStoredToken();
  if (!token) {
    return null;
  }
  try {
    if (isDemoJwt(token)) {
      const fresh = await authApi.refreshDemoSession();
      setStoredToken(fresh.access_token);
    }
    return await authApi.me();
  } catch {
    setStoredToken(null);
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const logout = useCallback(() => {
    const token = getStoredToken();
    if (token && isDemoJwt(token)) {
      void authApi.logout().catch(() => {});
    }
    setStoredToken(null);
    setUser(null);
  }, []);

  const refreshUser = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await authApi.me();
      setUser(me);
    } catch {
      setStoredToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      setStoredToken(null);
      setUser(null);
    });

    let cancelled = false;
    if (!bootstrapAuthPromise) {
      bootstrapAuthPromise = initializeAuthSession().finally(() => {
        bootstrapAuthPromise = null;
      });
    }

    void bootstrapAuthPromise.then((me) => {
      if (!cancelled) {
        setUser(me);
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const tok = await authApi.login(email, password);
    setStoredToken(tok.access_token);
    const me = await authApi.me();
    setUser(me);
    return me;
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, loading, login, logout, refreshUser }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
