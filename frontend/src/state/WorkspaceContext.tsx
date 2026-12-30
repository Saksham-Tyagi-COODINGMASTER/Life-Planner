import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../lib/api";
import type { Profile, WorkspaceInfo } from "../lib/types";
import { errorMessage } from "../lib/format";
import { useAuth } from "./AuthContext";

interface WorkspaceContextValue {
  workspace: WorkspaceInfo | null;
  profile: Profile | null;
  settings: Record<string, unknown>;
  loading: boolean;
  error: string | null;
  currency: string;
  refreshWorkspace: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  saveSetting: (key: string, value: unknown) => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [workspace, setWorkspace] = useState<WorkspaceInfo | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [settings, setSettings] = useState<Record<string, unknown>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { ready: authReady, required: authRequired, session } = useAuth();

  const loadAll = useCallback(async () => {
    try {
      setError(null);
      const [ws, settingRows] = await Promise.all([api.workspace(), api.settings()]);
      setWorkspace(ws);
      const map: Record<string, unknown> = {};
      for (const row of settingRows) map[row.key] = row.value;
      setSettings(map);
      if (ws.profile_exists) {
        try {
          setProfile(await api.profile());
        } catch {
          setProfile(null);
        }
      } else {
        setProfile(null);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (authRequired && !session) {
      setWorkspace(null);
      setProfile(null);
      setSettings({});
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    void loadAll();
  }, [authReady, authRequired, session?.access_token, loadAll]);

  const refreshWorkspace = useCallback(async () => {
    const [ws, settingRows] = await Promise.all([api.workspace(), api.settings()]);
    setWorkspace(ws);
    const map: Record<string, unknown> = {};
    for (const row of settingRows) map[row.key] = row.value;
    setSettings(map);
    if (ws.profile_exists) {
      setProfile(await api.profile());
    } else {
      setProfile(null);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    try {
      setProfile(await api.profile());
      setWorkspace(await api.workspace());
    } catch {
      setProfile(null);
    }
  }, []);

  const saveSetting = useCallback(async (key: string, value: unknown) => {
    const row = await api.setSetting(key, value);
    setSettings((prev) => ({ ...prev, [key]: row.value }));
  }, []);

  const currency = typeof settings.currency === "string" && settings.currency ? settings.currency : "USD";

  const value = useMemo(
    () => ({ workspace, profile, settings, loading, error, currency, refreshWorkspace, refreshProfile, saveSetting }),
    [workspace, profile, settings, loading, error, currency, refreshWorkspace, refreshProfile, saveSetting],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return ctx;
}
