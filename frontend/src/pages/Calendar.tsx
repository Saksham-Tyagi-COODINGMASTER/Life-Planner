import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Link2,
  ListTodo,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Unlink,
} from "lucide-react";
import type { CalendarEvent, Task } from "../lib/types";
import { useCollection } from "../lib/hooks";
import { api } from "../lib/api";
import { addMonths, cn, errorMessage, formatDate, formatMonth, formatTime, monthKey, toDateInput, toDateTimeInput, todayISO } from "../lib/format";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  ErrorState,
  Field,
  Input,
  Modal,
  PageLoader,
  Select,
  StatCard,
  Textarea,
  Toggle,
  useToast,
} from "../components/ui";
import { PageHeader } from "../components/AppLayout";

interface GoogleStatus {
  configured: boolean;
  connected: boolean;
  email: string | null;
  scope: string | null;
  synced_events: number;
  setup_hint: string | null;
}

interface EventForm {
  title: string;
  description: string;
  start_at: string;
  end_at: string;
  all_day: boolean;
  location: string;
  category: string;
}

const CATEGORIES = ["Personal", "Work", "Study", "Health", "Travel", "Family", "Other"];
const CATEGORY_COLORS: Record<string, string> = {
  Personal: "#7c6cff",
  Work: "#38bdf8",
  Study: "#ffb86b",
  Health: "#fb7185",
  Travel: "#2dd4bf",
  Family: "#a3e635",
  Other: "#98a2b6",
  "Google Calendar": "#fb923c",
};

const emptyForm = (date: string): EventForm => ({
  title: "",
  description: "",
  start_at: `${date}T09:00`,
  end_at: `${date}T10:00`,
  all_day: false,
  location: "",
  category: "Personal",
});

export default function CalendarPage() {
  const events = useCollection<CalendarEvent>("calendar-events");
  const tasks = useCollection<Task>("tasks");
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [period, setPeriod] = useState(monthKey());
  const [selectedDay, setSelectedDay] = useState(todayISO());
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [form, setForm] = useState<EventForm>(emptyForm(todayISO()));
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CalendarEvent | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [google, setGoogle] = useState<GoogleStatus | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState("all");

  const loadGoogle = async () => {
    try {
      setGoogle(await api.get<GoogleStatus>("/integrations/google/status"));
    } catch {
      setGoogle(null);
    }
  };

  useEffect(() => {
    void loadGoogle();
  }, []);

  useEffect(() => {
    const result = searchParams.get("google");
    if (!result) return;
    if (result === "connected") {
      toast("Google Calendar connected. Press Sync to import events.");
      void loadGoogle();
    } else if (result === "denied") {
      toast("Google Calendar authorisation was cancelled.", "info");
    } else if (result === "error") {
      toast("Google Calendar authorisation failed. Please try again.", "error");
      void loadGoogle();
    }
    navigate("/app/calendar", { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const [year, monthNumber] = period.split("-").map(Number);

  const days = useMemo(() => {
    const first = new Date(year, monthNumber - 1, 1);
    const lastDay = new Date(year, monthNumber, 0).getDate();
    const startOffset = (first.getDay() + 6) % 7;
    const cells: Array<{ date: string | null; day: number | null }> = [];
    for (let i = 0; i < startOffset; i += 1) cells.push({ date: null, day: null });
    for (let d = 1; d <= lastDay; d += 1) cells.push({ date: toDateInput(new Date(year, monthNumber - 1, d)), day: d });
    while (cells.length % 7 !== 0) cells.push({ date: null, day: null });
    return cells;
  }, [year, monthNumber]);

  interface DayEntry {
    kind: "event" | "task";
    id: number;
    title: string;
    color: string;
    time: string | null;
    source?: string;
  }

  const dayMap = useMemo(() => {
    const map = new Map<string, DayEntry[]>();
    const push = (date: string, entry: DayEntry) => {
      const list = map.get(date) ?? [];
      list.push(entry);
      map.set(date, list);
    };
    for (const e of events.items) {
      if (categoryFilter !== "all" && e.category !== categoryFilter) continue;
      const date = e.start_at.slice(0, 10);
      push(date, { kind: "event", id: e.id, title: e.title, color: e.all_day ? "#7c6cff" : (CATEGORY_COLORS[e.category] ?? "#7c6cff"), time: e.all_day ? "All day" : formatTime(e.start_at), source: e.source });
    }
    if (categoryFilter === "all") {
      for (const t of tasks.items) {
        if (t.parent_id || !t.due_date || t.completed) continue;
        push(t.due_date.slice(0, 10), { kind: "task", id: t.id, title: t.title, color: "#38bdf8", time: formatTime(t.due_date) });
      }
    }
    return map;
  }, [events.items, tasks.items, categoryFilter]);

  const selectedEntries = dayMap.get(selectedDay) ?? [];
  const monthEvents = events.items.filter((e) => e.start_at.startsWith(period));
  const googleSynced = events.items.filter((e) => e.source === "google");

  const openCreate = (date = selectedDay) => {
    setEditing(null);
    setForm(emptyForm(date));
    setModalOpen(true);
  };

  const openEdit = (event: CalendarEvent) => {
    if (event.source === "google") {
      toast("Google Calendar events are read-only here. Edit them in Google Calendar and sync again.", "info");
      return;
    }
    setEditing(event);
    setForm({
      title: event.title,
      description: event.description,
      start_at: toDateTimeInput(event.start_at),
      end_at: toDateTimeInput(event.end_at),
      all_day: event.all_day,
      location: event.location,
      category: event.category,
    });
    setModalOpen(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.title.trim()) return;
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        description: form.description,
        start_at: form.all_day ? `${form.start_at.slice(0, 10)}T00:00:00` : form.start_at.length === 16 ? `${form.start_at}:00` : form.start_at,
        end_at: form.end_at ? (form.all_day ? `${form.end_at.slice(0, 10)}T00:00:00` : form.end_at.length === 16 ? `${form.end_at}:00` : form.end_at) : null,
        all_day: form.all_day,
        location: form.location.trim(),
        category: form.category,
      };
      if (editing) {
        await events.update(editing.id, payload);
        toast("Event updated.");
      } else {
        await events.create(payload);
        toast("Event added to your calendar.");
        setSelectedDay(payload.start_at.slice(0, 10));
      }
      setModalOpen(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await events.remove(deleteTarget.id);
      toast("Event deleted.");
      setDeleteTarget(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setDeleting(false);
    }
  };

  const connectGoogle = async () => {
    setGoogleBusy(true);
    try {
      const result = await api.get<{ authorize_url: string }>("/integrations/google/authorize");
      window.location.href = result.authorize_url;
    } catch (err) {
      toast(errorMessage(err), "error");
      setGoogleBusy(false);
    }
  };

  const syncGoogle = async () => {
    setGoogleBusy(true);
    try {
      const result = await api.post<{ message: string }>("/integrations/google/sync");
      toast(result.message);
      await Promise.all([events.reload(), loadGoogle()]);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setGoogleBusy(false);
    }
  };

  const disconnectGoogle = async () => {
    setGoogleBusy(true);
    try {
      const result = await api.post<{ message: string }>("/integrations/google/disconnect");
      toast(result.message);
      await Promise.all([events.reload(), loadGoogle()]);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setGoogleBusy(false);
    }
  };

  if (events.loading && events.items.length === 0 && !events.error) return <PageLoader label="Loading calendar…" />;
  if (events.error) return <ErrorState message={events.error} onRetry={() => void events.reload()} />;

  return (
    <div>
      <PageHeader
        title="Calendar"
        subtitle="Your own events and task deadlines in one calendar. Google Calendar sync is optional and needs separate permission."
        accent="#a3e635"
        icon={<CalendarDays size={20} />}
        actions={
          <>
            <div className="flex items-center gap-1 rounded-xl border border-white/[0.08] bg-ink-900/70 p-1">
              <button className="rounded-lg p-1.5 text-ink-300 hover:bg-white/[0.06]" onClick={() => setPeriod(addMonths(period, -1))} aria-label="Previous month"><ChevronLeft size={16} /></button>
              <span className="min-w-[124px] text-center text-sm font-semibold text-ink-50">{formatMonth(period)}</span>
              <button className="rounded-lg p-1.5 text-ink-300 hover:bg-white/[0.06]" onClick={() => { setPeriod(addMonths(period, 1)); }} aria-label="Next month"><ChevronRight size={16} /></button>
            </div>
            <Button size="sm" icon={<CalendarPlus size={15} />} onClick={() => openCreate()}>New event</Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Events this month" value={monthEvents.length} hint={`${monthEvents.filter((e) => e.source === "google").length} synced from Google`} icon={<CalendarDays size={16} />} accent="#a3e635" />
        <StatCard label="Total events stored" value={events.items.length} hint="Local events plus synced Google events" icon={<CalendarPlus size={16} />} accent="#7c6cff" />
        <StatCard label="Google Calendar" value={google?.connected ? "Connected" : google?.configured ? "Ready" : "Optional"} hint={google?.connected ? (google.email || "Read-only sync active") : "The planner works fully without it"} icon={<Link2 size={16} />} accent="#fb923c" />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.45fr_0.55fr]">
        <Card padded={false}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3.5">
            <div className="flex items-center gap-2">
              <button className="rounded-lg border border-white/[0.08] p-1.5 text-ink-300 hover:bg-white/[0.06]" onClick={() => setPeriod(addMonths(period, -1))} aria-label="Previous month"><ChevronLeft size={15} /></button>
              <Input type="month" value={period} onChange={(e) => e.target.value && setPeriod(e.target.value)} className="w-auto py-1.5 text-xs" />
              <button className="rounded-lg border border-white/[0.08] p-1.5 text-ink-300 hover:bg-white/[0.06]" onClick={() => setPeriod(addMonths(period, 1))} aria-label="Next month"><ChevronRight size={15} /></button>
              {period !== monthKey() && <Button size="sm" variant="ghost" onClick={() => { setPeriod(monthKey()); setSelectedDay(todayISO()); }}>Today</Button>}
            </div>
            <Select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="w-auto py-1.5 text-xs">
              <option value="all">All categories + tasks</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              <option value="Google Calendar">Google Calendar</option>
            </Select>
          </div>
          <div className="p-3 sm:p-4">
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase tracking-wider text-ink-500">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="py-1">{d}</div>)}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1 sm:gap-1.5">
              {days.map((cell, index) => {
                if (!cell.date) return <div key={`e-${index}`} className="min-h-[86px] rounded-xl sm:min-h-[104px]" />;
                const entries = dayMap.get(cell.date) ?? [];
                const isToday = cell.date === todayISO();
                const isSelected = cell.date === selectedDay;
                return (
                  <button
                    key={cell.date}
                    onClick={() => setSelectedDay(cell.date!)}
                    onDoubleClick={() => openCreate(cell.date!)}
                    className={cn(
                      "flex min-h-[86px] flex-col gap-1 rounded-xl border p-1.5 text-left transition sm:min-h-[104px] sm:p-2",
                      isSelected ? "border-lime/60 bg-lime/[0.06]" : isToday ? "border-accent/50 bg-accent/[0.05]" : "border-white/[0.05] bg-white/[0.015] hover:border-white/[0.12] hover:bg-white/[0.035]",
                    )}
                  >
                    <span className={cn("flex h-5 w-5 items-center justify-center rounded-md text-[11px] font-semibold", isToday ? "bg-accent text-white" : "text-ink-300")}>{cell.day}</span>
                    <span className="flex flex-col gap-0.5">
                      {entries.slice(0, 3).map((entry) => (
                        <span key={`${entry.kind}-${entry.id}`} className="flex items-center gap-1 truncate rounded px-1 py-0.5 text-[9px] leading-tight text-ink-200" style={{ background: `${entry.color}1c` }}>
                          <span className="h-1 w-1 shrink-0 rounded-full" style={{ background: entry.color }} />
                          <span className="truncate">{entry.time ? `${entry.time} ` : ""}{entry.title}</span>
                        </span>
                      ))}
                      {entries.length > 3 && <span className="px-1 text-[9px] text-ink-500">+{entries.length - 3} more</span>}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-3 px-1 text-[11px] text-ink-500">Click a day to see it on the right. Double-click a day to add an event.</p>
          </div>
        </Card>

        <div className="space-y-5">
          <Card>
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-ink-200">{formatDate(selectedDay, { weekday: "long", day: "numeric", month: "long" })}</h2>
                <p className="mt-0.5 text-[11px] text-ink-500">{selectedEntries.length} {selectedEntries.length === 1 ? "item" : "items"}</p>
              </div>
              <Button size="sm" variant="secondary" icon={<Plus size={13} />} onClick={() => openCreate(selectedDay)}>Add</Button>
            </div>
            {selectedEntries.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-6 text-center text-xs text-ink-500">Nothing on this day. Add an event or task deadline.</p>
            ) : (
              <ul className="space-y-2">
                {selectedEntries.map((entry) => {
                  const event = entry.kind === "event" ? events.items.find((e) => e.id === entry.id) : null;
                  return (
                    <li key={`${entry.kind}-${entry.id}`} className="group rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink-100">
                            {entry.kind === "task" ? <ListTodo size={13} className="shrink-0 text-sky" /> : <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: entry.color }} />}
                            <span className="truncate">{entry.title}</span>
                          </p>
                          <p className="mt-0.5 text-[11px] text-ink-500">
                            {entry.time || "All day"}{event?.location ? ` · ${event.location}` : ""}{entry.kind === "task" ? " · Task (Daily Planner)" : ""}{event?.source === "google" ? " · Google Calendar" : ""}
                          </p>
                          {event?.description && <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-ink-400">{event.description}</p>}
                        </div>
                        {event && (
                          <div className="flex shrink-0 gap-0.5">
                            {event.source !== "google" ? (
                              <>
                                <button onClick={() => openEdit(event)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Edit event"><Pencil size={13} /></button>
                                <button onClick={() => setDeleteTarget(event)} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose/10 hover:text-rose" aria-label="Delete event"><Trash2 size={13} /></button>
                              </>
                            ) : (
                              <Badge tone="amber">read-only</Badge>
                            )}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-ink-200">Google Calendar</h2>
              <Badge tone={google?.connected ? "teal" : google?.configured ? "sky" : "neutral"}>{google?.connected ? "Connected" : google?.configured ? "Configured" : "Not configured"}</Badge>
            </div>
            {!google ? (
              <p className="text-xs text-ink-500">Checking integration status…</p>
            ) : google.connected ? (
              <>
                <p className="text-xs leading-relaxed text-ink-400">
                  {google.email ? <>Connected as <span className="font-semibold text-ink-200">{google.email}</span>. </> : "Connected. "}
                  Events are imported read-only from your primary calendar (30 days back to 1 year ahead). {google.synced_events} Google events are stored locally.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" loading={googleBusy} icon={<RefreshCw size={13} />} onClick={() => void syncGoogle()}>Sync now</Button>
                  <Button size="sm" variant="secondary" loading={googleBusy} icon={<Unlink size={13} />} onClick={() => void disconnectGoogle()}>Disconnect</Button>
                </div>
              </>
            ) : google.configured ? (
              <>
                <p className="text-xs leading-relaxed text-ink-400">
                  Google OAuth credentials are configured on this installation. Connecting asks Google for read-only calendar access. Lifetime Planner works fully without this.
                </p>
                <Button size="sm" className="mt-3" loading={googleBusy} icon={<Link2 size={13} />} onClick={() => void connectGoogle()}>Connect Google Calendar</Button>
              </>
            ) : (
              <>
                <p className="text-xs leading-relaxed text-ink-400">{google.setup_hint}</p>
                <div className="mt-3 rounded-xl border border-white/[0.06] bg-ink-900/60 p-3 text-[11px] leading-relaxed text-ink-500">
                  <p className="font-semibold text-ink-300">Optional setup for advanced users</p>
                  <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                    <li>Create an OAuth client (Web application) in Google Cloud Console.</li>
                    <li>Add the redirect URI shown in <code className="text-teal/80">backend/.env.example</code>.</li>
                    <li>Set <code className="text-teal/80">GOOGLE_CLIENT_ID</code> and <code className="text-teal/80">GOOGLE_CLIENT_SECRET</code> in <code className="text-teal/80">backend/.env</code> and restart the backend.</li>
                  </ol>
                </div>
              </>
            )}
            {googleSynced.length > 0 && !google?.connected && (
              <p className="mt-3 flex items-center gap-1.5 text-[11px] text-ink-500"><Check size={12} className="text-teal" /> {googleSynced.length} previously synced Google events are still stored locally.</p>
            )}
          </Card>
        </div>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit event" : "New calendar event"}
        subtitle="Saved to your local calendar. Deadlines from tasks also appear on the grid."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" form="event-form" loading={saving}>{editing ? "Save changes" : "Add event"}</Button>
          </>
        }
      >
        <form id="event-form" onSubmit={submit} className="space-y-4">
          <Field label="Title">
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Project review meeting" autoFocus maxLength={255} required />
          </Field>
          <Toggle checked={form.all_day} onChange={(value) => setForm({ ...form, all_day: value })} label="All-day event" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={form.all_day ? "Start date" : "Starts"}>
              {form.all_day ? (
                <Input type="date" value={form.start_at.slice(0, 10)} onChange={(e) => setForm({ ...form, start_at: `${e.target.value}T00:00` })} required />
              ) : (
                <Input type="datetime-local" value={form.start_at} onChange={(e) => setForm({ ...form, start_at: e.target.value })} required />
              )}
            </Field>
            <Field label={form.all_day ? "End date (optional)" : "Ends (optional)"}>
              {form.all_day ? (
                <Input type="date" value={form.end_at.slice(0, 10)} onChange={(e) => setForm({ ...form, end_at: e.target.value ? `${e.target.value}T00:00` : "" })} />
              ) : (
                <Input type="datetime-local" value={form.end_at} onChange={(e) => setForm({ ...form, end_at: e.target.value })} />
              )}
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Location">
              <Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Optional" maxLength={200} />
            </Field>
            <Field label="Category">
              <Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Description">
            <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Agenda, links, notes…" rows={3} />
          </Field>
          <p className="flex items-center gap-1.5 text-[11px] text-ink-500"><ExternalLink size={12} /> Events from Google Calendar are read-only in Lifetime Planner.</p>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this event?"
        message={<>“{deleteTarget?.title}” will be removed from your calendar.</>}
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
