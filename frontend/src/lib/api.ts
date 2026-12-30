import { LocalError, localRequest } from "./local";
import { getAccessToken } from "./auth";
import type { BrowserData } from "./local";
import type {
  BackupPreview,
  BackupResult,
  DashboardData,
  MediaItem,
  Profile,
  SafetyBackup,
  SettingRow,
  WorkspaceInfo,
} from "./types";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = "ApiError";
  }
}

const UNREACHABLE = "The server isn’t responding. Check the API service, then reload.";
const SEEN_KEY = "lp-server";
// When set (Vercel/cloud), API failures must never fall back to browser-local
// storage: that would silently split one account's data across devices.
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");
const apiUrl = (path: string) => `${API_BASE_URL}/api${path}`;
let detection: Promise<boolean> | null = null;
let useServer = false;

/** True once the FastAPI server has answered or cloud API mode is configured. */
export const serverMode = () => Boolean(API_BASE_URL) || useServer;

function detectServer(): Promise<boolean> {
  detection ??= (async () => {
    let found = false;
    try {
      const response = await fetch(apiUrl("/health"), { signal: AbortSignal.timeout(4000) });
      found = response.ok && (await response.json()).app === "Lifetime Planner";
    } catch {
      /* no server */
    }
    let seen = false;
    try {
      if (found) localStorage.setItem(SEEN_KEY, "1");
      else seen = localStorage.getItem(SEEN_KEY) === "1";
    } catch {
      /* storage unavailable */
    }
    if (!found && seen) {
      detection = null;
      throw new ApiError(0, UNREACHABLE);
    }
    useServer = found;
    return found;
  })();
  return detection;
}

async function serverRequest<T>(path: string, options: RequestInit): Promise<T> {
  let response: Response;
  try {
    const headers = new Headers(options.headers);
    const token = await getAccessToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    response = await fetch(apiUrl(path), { ...options, headers });
  } catch {
    throw new ApiError(0, UNREACHABLE);
  }
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const detail = body?.detail;
    const message = typeof detail === "string"
      ? detail
      : Array.isArray(detail)
        ? detail.map((d) => [d.loc?.slice(1).join("."), d.msg].filter(Boolean).join(": ")).join("; ")
        : `Request failed (${response.status}).`;
    throw new ApiError(response.status, message);
  }
  return body as T;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (API_BASE_URL) {
    useServer = true;
    return serverRequest<T>(path, options);
  }
  if (await detectServer()) return serverRequest<T>(path, options);
  try {
    return (await localRequest(path, options)) as T;
  } catch (err) {
    if (err instanceof LocalError) throw new ApiError(err.status, err.message);
    throw new ApiError(0, "This browser couldn’t save or read your data. Check that site storage is allowed.");
  }
}

function jsonOptions(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}


async function downloadFile(path: string, fallbackName: string): Promise<{ blob: Blob; filename: string }> {
  let response: Response;
  try {
    const headers = new Headers();
    const token = await getAccessToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    response = await fetch(apiUrl(path), { headers });
  } catch {
    throw new ApiError(0, UNREACHABLE);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const detail = body?.detail;
    throw new ApiError(response.status, typeof detail === "string" ? detail : `Download failed (${response.status}).`);
  }
  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") || "";
  const match = /filename="([^"]+)"/.exec(disposition);
  const filename = response.headers.get("x-backup-filename") || match?.[1] || fallbackName;
  return { blob, filename };
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body: unknown = {}) => request<T>(path, jsonOptions("POST", body)),
  put: <T>(path: string, body: unknown = {}) => request<T>(path, jsonOptions("PUT", body)),
  patch: <T>(path: string, body: unknown = {}) => request<T>(path, jsonOptions("PATCH", body)),
  del: <T>(path: string) => request<T>(path, { method: "DELETE" }),

  workspace: () => request<WorkspaceInfo>("/workspace"),
  profile: () => request<Profile>("/profile"),
  createProfile: (data: Partial<Profile>) => request<Profile>("/profile", jsonOptions("POST", data)),
  updateProfile: (data: Partial<Profile>) => request<Profile>("/profile", jsonOptions("PATCH", data)),
  dashboard: () => request<DashboardData>("/dashboard"),

  settings: () => request<SettingRow[]>("/settings"),
  setSetting: (key: string, value: unknown) => request<SettingRow>(`/settings/${encodeURIComponent(key)}`, jsonOptions("PUT", { value })),

  media: () => request<MediaItem[]>("/media"),
  uploadImage: async (file: File): Promise<MediaItem> => {
    const form = new FormData();
    form.append("file", file);
    return request<MediaItem>("/media", { method: "POST", body: form });
  },
  uploadVideo: async (file: File): Promise<MediaItem> => {
    const form = new FormData();
    form.append("file", file);
    return request<MediaItem>("/media/video", { method: "POST", body: form });
  },
  deleteMedia: (id: number) => request<{ message: string }>(`/media/${id}`, { method: "DELETE" }),

  backupPreview: async (file: File): Promise<BackupPreview> => {
    const form = new FormData();
    form.append("file", file);
    return request<BackupPreview>("/backup/preview", { method: "POST", body: form });
  },
  backupImport: async (file: File, mode: "merge" | "replace", confirmReplace: boolean): Promise<BackupResult> => {
    const form = new FormData();
    form.append("file", file);
    form.append("mode", mode);
    form.append("confirm_replace", confirmReplace ? "true" : "false");
    return request<BackupResult>("/backup/import", { method: "POST", body: form });
  },
  importBrowserData: (data: BrowserData) => request<{ message: string }>("/backup/import-browser", jsonOptions("POST", data)),
  safetyBackups: () => request<SafetyBackup[]>("/backup/safety-backups"),
  downloadBackup: () => downloadFile("/backup/export", "lifetime-planner-backup.zip"),
  downloadSafetyBackup: (name: string) => downloadFile(`/backup/safety-backups/${encodeURIComponent(name)}`, name),
};
