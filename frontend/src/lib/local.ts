/** Browser-only backend: everything lives in this browser's IndexedDB. */
type Row = Record<string, any>;
type Doc = { profile: Row | null; tables: Record<string, Row[]>; next: number };
const blank = (): Doc => ({ profile: null, tables: {}, next: 1 });

/** One transaction per call, so two tabs cannot overwrite each other. */
async function tx<T>(write: boolean, fn: (doc: Doc) => T): Promise<T> {
  const db = await new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open("lp-local", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("doc");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  return new Promise<T>((ok, no) => {
    const t = db.transaction("doc", write ? "readwrite" : "readonly");
    const store = t.objectStore("doc");
    const get = store.get("all");
    let out: T;
    get.onsuccess = () => {
      try {
        const doc: Doc = get.result ?? blank();
        out = fn(doc);
        if (write) store.put(doc, "all");
      } catch (e) { no(e); t.abort(); }
    };
    t.oncomplete = () => { db.close(); ok(out); };
    t.onerror = t.onabort = () => { db.close(); no(t.error); };
  });
}

const DEFAULTS: Record<string, Row> = {
  tasks: { notes: "", priority: "medium", category: "General", due_date: null, reminder_at: null, recurrence: "none", parent_id: null, project_id: null, completed: false, completed_at: null },
  daily_notes: { content: "" },
  goals: { description: "", progress: 0, status: "active" },
  milestones: { due_date: null, done: false, done_at: null },
  achievements: { description: "", date: null, category: "General" },
  projects: {},
  reflections: { content: "", wins: "", challenges: "", lessons: "" },
  calendar_events: { description: "", end_at: null, all_day: false, location: "", category: "Personal", source: "local", external_id: null },
};

const stamp = () => new Date().toISOString().slice(0, 19);
const day = (d = new Date()) => d.toLocaleDateString("en-CA");

function nextDue(from: string | null, rule: string) {
  const d = from ? new Date(from) : new Date();
  if (rule === "monthly") {
    const date = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + 1);
    d.setDate(Math.min(date, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  } else d.setDate(d.getDate() + (rule === "weekly" ? 7 : 1));
  while (rule === "weekdays" && d.getDay() % 6 === 0) d.setDate(d.getDate() + 1);
  return `${day(d)}T${d.toTimeString().slice(0, 8)}`;
}

function dashboard(doc: Doc) {
  const today = day(), month = today.slice(0, 7), t = (n: string) => doc.tables[n] ?? [];
  const tasks = t("tasks"), due = (x: Row) => (x.due_date ?? "").slice(0, 10);
  const doneOn = (d: string) => tasks.filter((x) => x.completed_at && day(new Date(`${x.completed_at}Z`)) === d).length;
  const goals = t("goals").map((g) => {
    const ms = t("milestones").filter((m) => m.goal_id === g.id);
    return { ...g, milestones_total: ms.length, milestones_done: ms.filter((m) => m.done).length };
  });
  const active = goals.filter((g: Row) => g.status === "active");
  const todays = tasks.filter((x) => due(x) === today);
  return {
    today, now: stamp(), month, profile: doc.profile,
    tasks: {
      today_total: todays.length, today_done: todays.filter((x) => x.completed).length, done_today: doneOn(today),
      overdue: tasks.filter((x) => !x.completed && due(x) && due(x) < today).length, open: tasks.filter((x) => !x.completed).length,
      today_list: todays,
      productivity: Array.from({ length: 7 }, (_, i) => {
        const d = new Date(); d.setDate(d.getDate() - 6 + i);
        return { date: day(d), label: d.toLocaleDateString("en-US", { weekday: "short" }), completed: doneOn(day(d)) };
      }),
    },
    upcoming_deadlines: tasks.filter((x) => !x.completed && due(x) >= today).sort((a, b) => due(a).localeCompare(due(b))).slice(0, 8)
      .map((x) => ({ type: "task", id: x.id, title: x.title, date: x.due_date, meta: x.category, link: "/app/daily" })),
    goals: {
      monthly: goals.filter((g: Row) => g.kind === "monthly" && g.period === month),
      yearly: goals.filter((g: Row) => g.kind === "yearly" && g.period === month.slice(0, 4)),
      avg_progress: active.length ? Math.round(active.reduce((s: number, g: Row) => s + g.progress, 0) / active.length) : 0,
      active: active.length, completed: goals.filter((g: Row) => g.status === "completed").length,
    },
    academics: { courses: 0, avg_grade: null, graded_count: 0, attendance_rate: null, study_minutes_week: 0, upcoming: [] },
    coding: { solved_total: 0, solved_week: 0, streak: 0, longest_streak: 0, by_difficulty: {}, top_topics: [], last_30_days: [], profiles: [], ratings: [] },
    finance: { month, income: 0, expense: 0, net: 0, savings_rate: null, categories: [], monthly_trend: [], budgets: [], savings_goals: 0, saved_total: 0, savings_target_total: 0 },
    fitness: { workouts_week: 0, minutes_week: 0, last_workout: null, weight_latest: null, weight_series: [], muscle_groups: [], goals: [] },
    focus: { minutes_week: 0, sessions_week: 0, minutes_today: 0, sessions_total: 0 },
    projects: { active: 0, total: 0, recent: [] },
    calendar: { upcoming: t("calendar_events").filter((e) => e.start_at.slice(0, 10) >= today).sort((a, b) => a.start_at.localeCompare(b.start_at)).slice(0, 6) },
    memories: { count: 0, countries: 0, photos: 0, latest_photo: null },
  };
}

export class LocalError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function localRequest(path: string, options: RequestInit = {}): Promise<unknown> {
  const method = options.method ?? "GET";
  const url = new URL(path, "http://x");
  const [, resource, rawId] = url.pathname.split("/");
  const body: Row = typeof options.body === "string" ? JSON.parse(options.body) : {};
  const table = resource.replace(/-/g, "_");
  return tx(method !== "GET", (doc) => {
    if (resource === "workspace") return { app: "Lifetime Planner", app_version: "1.1.0", schema_version: 3, profile_exists: !!doc.profile, profile_name: doc.profile?.name ?? null, counts: {}, backup_format: "lifetime-planner-browser", backup_version: 1 };
    if (resource === "profile") {
      if (method === "POST") doc.profile = { id: 1, ...body, created_at: stamp(), updated_at: stamp() };
      if (method === "PATCH") doc.profile = { ...doc.profile, ...body, updated_at: stamp() };
      if (!doc.profile) throw new LocalError(404, "No profile yet.");
      return doc.profile;
    }
    if (resource === "dashboard") return dashboard(doc);
    if (resource === "integrations") return { configured: false, connected: false };
    if (resource === "settings") {
      const list = (doc.tables.settings ??= []);
      if (method === "GET") return list;
      const key = decodeURIComponent(rawId);
      doc.tables.settings = [...list.filter((r) => r.key !== key), ...(method === "PUT" ? [{ key, value: body.value }] : [])];
      return { key, value: body.value, message: "Saved" };
    }
    if (!DEFAULTS[table]) throw new LocalError(501, "This part isn’t available in the browser-only version yet.");
    const rows = (doc.tables[table] ??= []);
    const id = Number(rawId);
    if (method === "GET") {
      const found = rows.filter((r) => [...url.searchParams].every(([k, v]) => !(k in r) || String(r[k]) === v));
      if (rawId) return rows.find((r) => r.id === id);
      return table === "tasks" ? found.sort((a, b) => Number(a.completed) - Number(b.completed) || b.id - a.id) : found;
    }
    if (method === "POST") {
      if (table === "daily_notes" && rows.some((r) => r.date === body.date)) throw new LocalError(409, "A note for that day already exists.");
      const row: Row = { ...DEFAULTS[table], ...body, id: doc.next++, created_at: stamp(), updated_at: stamp() };
      if (row.completed) row.completed_at = stamp();
      rows.push(row);
      return row;
    }
    const row = rows.find((r) => r.id === id);
    if (!row) throw new LocalError(404, "That item no longer exists.");
    if (method === "DELETE") {
      doc.tables[table] = rows.filter((r) => r.id !== id);
      if (table === "goals") doc.tables.milestones = (doc.tables.milestones ?? []).filter((m) => m.goal_id !== id);
      return { message: "Deleted" };
    }
    const wasDone = row.completed;
    Object.assign(row, body, { updated_at: stamp() });
    if ("completed" in body) row.completed_at = row.completed ? row.completed_at ?? stamp() : null;
    if ("done" in body) row.done_at = row.done ? row.done_at ?? stamp() : null;
    if (table === "goals" && "progress" in body) row.status = row.progress === 100 ? "completed" : row.status === "completed" ? "active" : row.status;
    if (table === "tasks" && row.completed && !wasDone && row.recurrence !== "none") {
      const next = nextDue(row.due_date, row.recurrence);
      if (!rows.some((r) => !r.completed && r.title === row.title && r.due_date === next))
        rows.push({ ...row, id: doc.next++, due_date: next, reminder_at: null, completed: false, completed_at: null });
    }
    return row;
  });
}

export async function downloadData() {
  const doc = await tx(false, (d) => d);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify({ format: "lifetime-planner-browser", ...doc })], { type: "application/json" }));
  link.download = `lifetime-planner-${day()}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** Reads data.json out of the old server version's .zip backup. */
async function readZip(buf: ArrayBuffer): Promise<string> {
  const v = new DataView(buf);
  let end = buf.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a zip");
  let at = v.getUint32(end + 16, true);
  for (let i = 0; i < v.getUint16(end + 10, true); i++) {
    const size = v.getUint32(at + 20, true), nameLen = v.getUint16(at + 28, true), local = v.getUint32(at + 42, true);
    if (new TextDecoder().decode(new Uint8Array(buf, at + 46, nameLen)) === "data.json") {
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const bytes = new Blob([new Uint8Array(buf, start, size)]);
      return v.getUint16(at + 10, true) === 0 ? bytes.text() : new Response(bytes.stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
    }
    at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  throw new Error("no data.json");
}

export async function restoreData(file: File) {
  let data: any;
  try {
    data = JSON.parse(file.name.endsWith(".zip") ? await readZip(await file.arrayBuffer()) : await file.text());
  } catch {
    throw new Error("That file couldn’t be read as a planner backup.");
  }
  const tables: Record<string, Row[]> = data.tables ?? {};
  const profile: Row | null = data.profile ?? [tables.profile ?? tables.profiles ?? []].flat()[0] ?? null;
  if (!profile?.name) throw new Error("No profile was found in that file.");
  const next = Math.max(data.next ?? 1, ...Object.values(tables).flat().map((r) => (r?.id ?? 0) + 1));
  await tx(true, (doc) => { Object.assign(doc, { profile: { ...profile, photo_media_id: null }, tables, next }); });
}

export type BrowserData = { profile: Row | null; tables: Record<string, Row[]> };
/** Everything saved in this browser, for copying into the server. */
export const readData = (): Promise<BrowserData> => tx(false, (d) => ({ profile: d.profile, tables: d.tables }));

export const eraseData = () => tx(true, (doc) => { Object.assign(doc, blank()); });
