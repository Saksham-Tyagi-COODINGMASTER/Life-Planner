export interface AuthSession {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  token_type: string;
  user: { id: string; email?: string };
}

const STORAGE_KEY = "lp-cloud-auth-session";
const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? "").replace(/\/+$/, "");
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY ?? "";
export const cloudAuthRequired = import.meta.env.VITE_REQUIRE_CLOUD_AUTH === "true" || Boolean(import.meta.env.VITE_API_BASE_URL);
export const cloudAuthConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

function readSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as AuthSession;
    return value.access_token && value.refresh_token && value.user?.id ? value : null;
  } catch {
    return null;
  }
}

function writeSession(session: AuthSession | null) {
  try {
    if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    throw new Error("Browser storage is unavailable. Enable site storage to keep your sign-in session.");
  }
}

async function authRequest(path: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!cloudAuthConfigured) throw new Error("Cloud sign-in is not configured. Set the Supabase URL and anon key in the frontend environment.");
  let response: Response;
  try {
    response = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Could not reach the sign-in service. Check your connection and try again.");
  }
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const message = payload.msg ?? payload.message ?? payload.error_description ?? payload.error;
    throw new Error(typeof message === "string" ? message : "Sign-in request failed.");
  }
  return payload;
}

function toSession(payload: Record<string, unknown>): AuthSession | null {
  const user = payload.user as AuthSession["user"] | undefined;
  if (typeof payload.access_token !== "string" || typeof payload.refresh_token !== "string" || !user?.id) return null;
  const expiresIn = typeof payload.expires_in === "number" ? payload.expires_in : 3600;
  return {
    access_token: payload.access_token,
    refresh_token: payload.refresh_token,
    expires_at: typeof payload.expires_at === "number" ? payload.expires_at : Math.floor(Date.now() / 1000) + expiresIn,
    token_type: typeof payload.token_type === "string" ? payload.token_type : "bearer",
    user,
  };
}


export async function consumeAuthRedirect(): Promise<AuthSession | null> {
  if (typeof window === "undefined" || !window.location.hash) return null;
  const params = new URLSearchParams(window.location.hash.slice(1));
  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");
  if (!accessToken || !refreshToken) return null;

  if (!cloudAuthConfigured) throw new Error("Cloud sign-in is not configured.");
  const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error("Email confirmation could not be completed. Please try signing in.");
  const user = await response.json() as AuthSession["user"];
  if (!user?.id) throw new Error("Email confirmation returned an invalid account session.");
  const expiresIn = Number(params.get("expires_in") || 3600);
  const session: AuthSession = {
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_at: Number(params.get("expires_at")) || Math.floor(Date.now() / 1000) + expiresIn,
    token_type: params.get("token_type") || "bearer",
    user,
  };
  writeSession(session);
  window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  return session;
}

export function currentSession(): AuthSession | null {
  return readSession();
}

export async function signInWithPassword(email: string, password: string): Promise<AuthSession> {
  const payload = await authRequest("token?grant_type=password", { email: email.trim(), password });
  const session = toSession(payload);
  if (!session) throw new Error("Sign-in succeeded but no session was returned. Check whether email confirmation is required.");
  writeSession(session);
  return session;
}

export async function signUpWithPassword(email: string, password: string): Promise<{ session: AuthSession | null; confirmationRequired: boolean }> {
  const redirectTo = `${window.location.origin}/login`;
  const payload = await authRequest(`signup?redirect_to=${encodeURIComponent(redirectTo)}`, { email: email.trim(), password });
  const session = toSession(payload);
  if (session) writeSession(session);
  return { session, confirmationRequired: !session };
}

export function clearSession() {
  writeSession(null);
}

let refreshInFlight: Promise<AuthSession | null> | null = null;

export async function getAccessToken(forceRefresh = false): Promise<string | null> {
  const session = readSession();
  if (!session) return null;
  if (!forceRefresh && session.expires_at > Math.floor(Date.now() / 1000) + 60) return session.access_token;
  refreshInFlight ??= (async () => {
    try {
      const payload = await authRequest("token?grant_type=refresh_token", { refresh_token: session.refresh_token });
      const refreshed = toSession(payload);
      if (!refreshed) throw new Error("Session refresh returned no access token.");
      writeSession(refreshed);
      return refreshed;
    } catch {
      writeSession(null);
      if (typeof window !== "undefined") window.dispatchEvent(new Event("lp-auth-expired"));
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();
  const refreshed = await refreshInFlight;
  return refreshed?.access_token ?? null;
}


export async function signOutSession(): Promise<void> {
  const session = readSession();
  if (session && cloudAuthConfigured) {
    try {
      await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
        method: "POST",
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session.access_token}` },
      });
    } catch {
      // Local sign-out must still work when the auth service is unreachable.
    }
  }
  writeSession(null);
}
