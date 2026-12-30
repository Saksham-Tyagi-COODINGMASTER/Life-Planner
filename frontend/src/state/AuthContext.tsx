import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  clearSession,
  consumeAuthRedirect,
  cloudAuthConfigured,
  cloudAuthRequired,
  currentSession,
  getAccessToken,
  signInWithPassword,
  signOutSession,
  signUpWithPassword,
} from "../lib/auth";
import type { AuthSession } from "../lib/auth";

interface AuthContextValue {
  session: AuthSession | null;
  ready: boolean;
  required: boolean;
  configured: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<boolean>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(() => currentSession());
  const [ready, setReady] = useState(!cloudAuthRequired);

  useEffect(() => {
    let active = true;
    if (!cloudAuthRequired) {
      setReady(true);
      return () => { active = false; };
    }
    if (!cloudAuthConfigured) {
      setSession(null);
      setReady(true);
      return () => { active = false; };
    }
    const onExpired = () => setSession(null);
    window.addEventListener("lp-auth-expired", onExpired);
    void consumeAuthRedirect().catch(() => null).then(() => getAccessToken()).then((token) => {
      if (!active) return;
      setSession(token ? currentSession() : null);
      setReady(true);
    });
    return () => {
      active = false;
      window.removeEventListener("lp-auth-expired", onExpired);
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const next = await signInWithPassword(email, password);
    setSession(next);
  }, []);

  const signUp = useCallback(async (email: string, password: string) => {
    const result = await signUpWithPassword(email, password);
    setSession(result.session);
    return result.confirmationRequired;
  }, []);

  const signOut = useCallback(async () => {
    await signOutSession();
    clearSession();
    setSession(null);
  }, []);

  const value = useMemo(() => ({
    session, ready, required: cloudAuthRequired, configured: cloudAuthConfigured,
    signIn, signUp, signOut,
  }), [session, ready, signIn, signUp, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
