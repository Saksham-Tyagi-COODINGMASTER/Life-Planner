import { DecodeText } from "../../components/effects";
import { Odometer } from "../../components/effects";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDownToLine,
  BarChart3,
  CalendarDays,
  Clock3,
  Coffee,
  Flame,
  Pencil,
  Search,
  Target,
  Timer,
  Trash2,
  TrendingUp,
} from "lucide-react";
import type { FocusSession, FocusSessionStatus, Task } from "../../lib/types";
import { useCollection } from "../../lib/hooks";
import { useWorkspace } from "../../state/WorkspaceContext";
import {
  addDays,
  currentStreak,
  localDayKey,
  parseServerDate,
  readFocusConfig,
  todayKey,
  weekStart,
} from "../../lib/focus";
import { cn, errorMessage, formatDate } from "../../lib/format";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  PageLoader,
  ProgressBar,
  Select,
  Textarea,
  useToast,
} from "../../components/ui";
import FocusNav, { FOCUS_ACCENT } from "../../components/focus/FocusNav";
import { Donut, SeriesBar, TrendArea } from "../../components/charts";

const STATUS_BADGE: Record<FocusSessionStatus, { label: string; tone: "teal" | "amber" | "rose" }> = {
  completed: { label: "Completed", tone: "teal" },
  interrupted: { label: "Interrupted", tone: "amber" },
  abandoned: { label: "Abandoned", tone: "rose" },
};

const MODE_LABEL: Record<string, string> = {
  pomodoro: "Pomodoro",
  custom: "Custom",
  stopwatch: "Stopwatch",
  break: "Break",
};

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function minutesLabel(value: number): string {
  if (value < 60) return `${Math.round(value)} min`;
  const hours = Math.floor(value / 60);
  const mins = Math.round(value % 60);
  return mins ? `${hours}h ${mins}m` : `${hours}h`;
}

function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export default function FocusHistory() {
  const { settings } = useWorkspace();
  const { toast } = useToast();
  const sessions = useCollection<FocusSession>("focus-sessions");
  const tasks = useCollection<Task>("tasks");
  const config = readFocusConfig(settings);

  // ---- history table state
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "focus" | "break">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | FocusSessionStatus>("all");
  const [rangeFilter, setRangeFilter] = useState<"all" | "7d" | "30d" | "month">("all");
  const [subjectFilter, setSubjectFilter] = useState("all");
  const [sort, setSort] = useState<"newest" | "oldest" | "longest" | "shortest">("newest");
  const [editTarget, setEditTarget] = useState<FocusSession | null>(null);
  const [editForm, setEditForm] = useState({ label: "", subject: "", tags: "", notes: "" });
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<FocusSession | null>(null);
  const [deleting, setDeleting] = useState(false);

  const taskTitles = useMemo(() => new Map(tasks.items.map((t) => [t.id, t.title])), [tasks.items]);

  /** Focus sessions and breaks with parsed local dates. */
  const decorated = useMemo(() => {
    return sessions.items.map((s) => {
      const start = parseServerDate(s.started_at);
      const dayKey = localDayKey(s.started_at);
      const startMs = start ? start.getTime() : 0;
      const hour = start ? start.getHours() : 0;
      return { session: s, start, dayKey, startMs, hour };
    });
  }, [sessions.items]);

  const focusItems = useMemo(() => decorated.filter((d) => d.session.session_type === "focus" && d.session.actual_min > 0), [decorated]);
  const breakItems = useMemo(() => decorated.filter((d) => d.session.session_type === "break"), [decorated]);

  // ---- analytics
  const analytics = useMemo(() => {
    const now = new Date();
    const today = todayKey(now);
    const weekStartKey = todayKey(weekStart(now));
    const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const sum = (list: typeof focusItems) => list.reduce((total, d) => total + d.session.actual_min, 0);

    const todayItems = focusItems.filter((d) => d.dayKey === today);
    const weekItems = focusItems.filter((d) => d.dayKey >= weekStartKey);
    const monthItems = focusItems.filter((d) => d.dayKey.startsWith(monthPrefix));

    const completed = focusItems.filter((d) => d.session.status === "completed");
    const interrupted = focusItems.filter((d) => d.session.status === "interrupted");
    const abandoned = focusItems.filter((d) => d.session.status === "abandoned");
    const totalMinutes = sum(focusItems);
    const avg = focusItems.length ? totalMinutes / focusItems.length : 0;
    const longest = focusItems.reduce((best, d) => Math.max(best, d.session.actual_min), 0);

    const byDay = new Map<string, { minutes: number; sessions: number }>();
    for (const d of focusItems) {
      const entry = byDay.get(d.dayKey) ?? { minutes: 0, sessions: 0 };
      entry.minutes += d.session.actual_min;
      entry.sessions += 1;
      byDay.set(d.dayKey, entry);
    }
    const activeDays = new Set([...byDay.keys()].filter((k) => (byDay.get(k)?.minutes ?? 0) > 0));
    const streak = currentStreak(activeDays, now)

    // last 30 days trend
    const trend: Array<Record<string, unknown>> = [];
    for (let i = 29; i >= 0; i -= 1) {
      const day = addDays(now, -i);
      const key = todayKey(day);
      trend.push({
        label: day.toLocaleDateString(undefined, { day: "numeric", month: "short" }),
        minutes: Math.round(byDay.get(key)?.minutes ?? 0),
      });
    }

    // last 8 weeks bars
    const weekly: Array<Record<string, unknown>> = [];
    for (let i = 7; i >= 0; i -= 1) {
      const start = addDays(weekStart(now), -i * 7);
      const endKey = todayKey(addDays(start, 6));
      const startKey = todayKey(start);
      const minutes = focusItems.filter((d) => d.dayKey >= startKey && d.dayKey <= endKey).reduce((t, d) => t + d.session.actual_min, 0);
      weekly.push({ label: start.toLocaleDateString(undefined, { day: "numeric", month: "short" }), minutes: Math.round(minutes) });
    }

    // heatmap: last 20 weeks (columns are weeks, rows Mon..Sun)
    const heatmapStart = addDays(weekStart(now), -19 * 7);
    const heatWeeks: Array<Array<{ key: string; date: Date; minutes: number; sessions: number; future: boolean }>> = [];
    for (let w = 0; w < 20; w += 1) {
      const column: Array<{ key: string; date: Date; minutes: number; sessions: number; future: boolean }> = [];
      for (let d = 0; d < 7; d += 1) {
        const date = addDays(heatmapStart, w * 7 + d);
        const key = todayKey(date);
        const entry = byDay.get(key);
        column.push({ key, date, minutes: entry?.minutes ?? 0, sessions: entry?.sessions ?? 0, future: key > today });
      }
      heatWeeks.push(column);
    }

    // subject-wise (focus only)
    const subjectMap = new Map<string, number>();
    for (const d of focusItems) {
      const subject = d.session.subject.trim() || "Unassigned";
      subjectMap.set(subject, (subjectMap.get(subject) ?? 0) + d.session.actual_min);
    }
    const subjects = [...subjectMap.entries()].sort((a, b) => b[1] - a[1]).map(([name, minutes]) => ({ name, value: Math.round(minutes) }));

    // tag-wise
    const tagMap = new Map<string, number>();
    for (const d of focusItems) {
      for (const tag of d.session.tags ?? []) tagMap.set(tag, (tagMap.get(tag) ?? 0) + d.session.actual_min);
    }
    const tags = [...tagMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);

    // task-wise breakdown
    const taskMap = new Map<string, number>();
    for (const d of focusItems) {
      const key = d.session.task_id !== null ? taskTitles.get(d.session.task_id) ?? `Task #${d.session.task_id} (deleted)` : "No task linked";
      taskMap.set(key, (taskMap.get(key) ?? 0) + d.session.actual_min);
    }
    const taskBreakdown = [...taskMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([label, minutes]) => ({ label: label.length > 22 ? `${label.slice(0, 21)}…` : label, minutes: Math.round(minutes) }));

    // hour-of-day blocks (local time)
    const blocks = [
      { label: "Night 0–4", from: 0, to: 4, minutes: 0 },
      { label: "Early 4–8", from: 4, to: 8, minutes: 0 },
      { label: "Morning 8–12", from: 8, to: 12, minutes: 0 },
      { label: "Afternoon 12–16", from: 12, to: 16, minutes: 0 },
      { label: "Evening 16–20", from: 16, to: 20, minutes: 0 },
      { label: "Late 20–24", from: 20, to: 24, minutes: 0 },
    ];
    for (const d of focusItems) {
      const block = blocks.find((b) => d.hour >= b.from && d.hour < b.to);
      if (block) block.minutes += d.session.actual_min;
    }
    const hourBlocks = blocks.map((b) => ({ label: b.label, minutes: Math.round(b.minutes) }));

    // best day
    let bestDay: { key: string; minutes: number } | null = null;
    for (const [key, entry] of byDay) {
      if (!bestDay || entry.minutes > bestDay.minutes) bestDay = { key, minutes: entry.minutes };
    }

    const breakMinutes = breakItems.reduce((t, d) => t + d.session.actual_min, 0);

    return {
      todayMinutes: sum(todayItems),
      todaySessions: todayItems.length,
      weekMinutes: sum(weekItems),
      weekSessions: weekItems.length,
      monthMinutes: sum(monthItems),
      monthSessions: monthItems.length,
      totalMinutes,
      totalSessions: focusItems.length,
      completed: completed.length,
      interrupted: interrupted.length,
      abandoned: abandoned.length,
      completionRate: focusItems.length ? Math.round((completed.length / focusItems.length) * 100) : null,
      avg,
      longest,
      streak,
      trend,
      weekly,
      heatWeeks,
      subjects,
      tags,
      taskBreakdown,
      hourBlocks,
      bestDay,
      breakMinutes,
      breakCount: breakItems.length,
    };
  }, [breakItems, focusItems, taskTitles]);

  // ---- subjects list for filter
  const subjectOptions = useMemo(() => {
    const set = new Set<string>();
    for (const d of focusItems) if (d.session.subject.trim()) set.add(d.session.subject.trim());
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [focusItems]);

  // ---- filtered history
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const now = new Date();
    const cutoff7 = todayKey(addDays(now, -6));
    const cutoff30 = todayKey(addDays(now, -29));
    const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const list = decorated.filter((d) => {
      const s = d.session;
      if (typeFilter !== "all" && s.session_type !== typeFilter) return false;
      if (statusFilter !== "all" && s.status !== statusFilter) return false;
      if (subjectFilter !== "all" && (s.subject.trim() || "Unassigned") !== subjectFilter) return false;
      if (rangeFilter === "7d" && d.dayKey < cutoff7) return false;
      if (rangeFilter === "30d" && d.dayKey < cutoff30) return false;
      if (rangeFilter === "month" && !d.dayKey.startsWith(monthPrefix)) return false;
      if (query) {
        const task = s.task_id !== null ? taskTitles.get(s.task_id) ?? "" : "";
        const haystack = [s.label, s.subject, s.notes, task, s.tags.join(" "), s.status, MODE_LABEL[s.mode] ?? s.mode].join(" ").toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sort === "newest") return b.startMs - a.startMs || b.session.id - a.session.id;
      if (sort === "oldest") return a.startMs - b.startMs || a.session.id - b.session.id;
      if (sort === "longest") return b.session.actual_min - a.session.actual_min;
      return a.session.actual_min - b.session.actual_min;
    });
  }, [decorated, rangeFilter, search, sort, statusFilter, subjectFilter, taskTitles, typeFilter]);

  const exportCsv = () => {
    if (filtered.length === 0) {
      toast("Nothing to export with these filters.", "info");
      return;
    }
    const header = ["id", "date_local", "started_at_utc", "ended_at_utc", "type", "timer_mode", "label", "subject", "task", "tags", "status", "planned_min", "actual_min", "notes"];
    const rows = filtered.map(({ session: s }) => {
      const start = parseServerDate(s.started_at);
      return [
        String(s.id),
        start ? todayKey(start) : "",
        s.started_at,
        s.ended_at ?? "",
        s.session_type,
        s.mode,
        s.label,
        s.subject,
        s.task_id !== null ? taskTitles.get(s.task_id) ?? `Task #${s.task_id}` : "",
        s.tags.join("; "),
        s.status,
        String(s.planned_min),
        String(s.actual_min),
        s.notes.replace(/\r?\n/g, " "),
      ].map(csvEscape).join(",");
    });
    const csv = `\uFEFF${header.join(",")}\n${rows.join("\n")}\n`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `focus-sessions-${todayKey(new Date())}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast(`Exported ${filtered.length} ${filtered.length === 1 ? "session" : "sessions"} as CSV.`);
  };

  const openEdit = (session: FocusSession) => {
    setEditTarget(session);
    setEditForm({ label: session.label, subject: session.subject, tags: session.tags.join(", "), notes: session.notes });
  };

  const saveEdit = async () => {
    if (!editTarget) return;
    setSavingEdit(true);
    try {
      const tags = Array.from(new Set(editForm.tags.split(",").map((t) => t.trim()).filter(Boolean))).slice(0, 12);
      await sessions.update(editTarget.id, {
        label: editForm.label.trim() || editTarget.label,
        subject: editForm.subject.trim(),
        tags,
        notes: editForm.notes.trim(),
      });
      toast("Session updated.");
      setEditTarget(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSavingEdit(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await sessions.remove(deleteTarget.id);
      toast("Session removed from history and analytics.");
      setDeleteTarget(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setDeleting(false);
    }
  };

  if (sessions.loading && sessions.items.length === 0 && !sessions.error) return <PageLoader label="Loading focus history…" />;
  if (sessions.error) return <ErrorState message={sessions.error} onRetry={() => void sessions.reload()} />;

  const dailyPct = Math.min(100, Math.round((analytics.todayMinutes / Math.max(1, config.goals.dailyMin)) * 100));
  const weeklyPct = Math.min(100, Math.round((analytics.weekMinutes / Math.max(1, config.goals.weeklyMin)) * 100));
  const hasFocus = analytics.totalSessions > 0;

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold tracking-[-0.02em] text-ink-50 sm:text-[30px]"><DecodeText text="History & Analytics" /></h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-400">Every number here is computed from your recorded focus sessions. Breaks are stored too, but they never count as focus time.</p>
        </div>
        <div className="flex items-center gap-2">
          <Link to="/app/focus" className="btn-secondary px-3 py-2 text-xs"><Timer size={14} /> Open Focus</Link>
          <Button size="sm" icon={<ArrowDownToLine size={14} />} onClick={exportCsv} disabled={filtered.length === 0}>Export CSV</Button>
        </div>
      </div>
      <FocusNav className="mb-5" />

      {/* headline stats */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">Today</p>
            <Flame size={15} style={{ color: FOCUS_ACCENT }} />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-ink-50"><Odometer value={minutesLabel(analytics.todayMinutes)} /></p>
          <p className="mt-0.5 text-[11px] text-ink-500">{analytics.todaySessions} focus {analytics.todaySessions === 1 ? "session" : "sessions"} · goal {config.goals.dailyMin} min</p>
          <div className="mt-2"><ProgressBar value={dailyPct} color={FOCUS_ACCENT} height="h-1.5" /></div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">This week</p>
            <CalendarDays size={15} className="text-teal" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-ink-50"><Odometer value={minutesLabel(analytics.weekMinutes)} /></p>
          <p className="mt-0.5 text-[11px] text-ink-500">{analytics.weekSessions} sessions · goal {config.goals.weeklyMin} min</p>
          <div className="mt-2"><ProgressBar value={weeklyPct} color="#2dd4bf" height="h-1.5" /></div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">This month</p>
            <BarChart3 size={15} className="text-accent-bright" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-ink-50"><Odometer value={minutesLabel(analytics.monthMinutes)} /></p>
          <p className="mt-0.5 text-[11px] text-ink-500">{analytics.monthSessions} focus sessions</p>
          <p className="mt-2 text-[11px] text-ink-500">All time: <span className="font-semibold text-ink-200">{minutesLabel(analytics.totalMinutes)}</span> · {analytics.totalSessions} sessions</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">Current streak</p>
            <Target size={15} className="text-rose" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-ink-50"><Odometer value={analytics.streak} /> <span className="text-sm font-medium text-ink-400">{analytics.streak === 1 ? "day" : "days"}</span></p>
          <p className="mt-0.5 text-[11px] text-ink-500">Consecutive days with at least one focus session</p>
        </Card>
      </div>

      {!hasFocus ? (
        <Card className="mt-5">
          <EmptyState
            icon={<BarChart3 size={22} />}
            title="No focus sessions recorded yet"
            text="Finish or stop a session in Focus Studio and real analytics will appear here: trends, heatmap, subjects, tasks and more."
            action={<Link to="/app/focus" className="btn-primary px-4 py-2 text-sm"><Timer size={15} /> Start a focus session</Link>}
          />
        </Card>
      ) : (
        <>
          {/* secondary insights */}
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
            <Insight label="Completed" value={`${analytics.completed}`} hint={`${analytics.completionRate ?? 0}% of focus sessions`} tone="text-teal" />
            <Insight label="Interrupted" value={`${analytics.interrupted}`} hint="Stopped after 1 minute or more" tone="text-amber" />
            <Insight label="Abandoned" value={`${analytics.abandoned}`} hint="Stopped or reset under 1 minute" tone="text-rose" />
            <Insight label="Average session" value={minutesLabel(analytics.avg)} hint={`Longest ${minutesLabel(analytics.longest)}`} tone="text-ink-100" />
            <Insight label="Break time" value={minutesLabel(analytics.breakMinutes)} hint={`${analytics.breakCount} ${analytics.breakCount === 1 ? "break" : "breaks"} recorded`} tone="text-ink-100" />
            <Insight label="Best day" value={analytics.bestDay ? minutesLabel(analytics.bestDay.minutes) : "—"} hint={analytics.bestDay ? formatDate(`${analytics.bestDay.key}T12:00:00Z`, { day: "numeric", month: "short", year: "numeric" }) : "No sessions yet"} tone="text-ink-100" />
          </div>

          {/* trend + heatmap */}
          <div className="mt-5 grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
            <Card>
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-ink-200">Focus minutes · last 30 days</h2>
                  <p className="mt-0.5 text-[11px] text-ink-500">Daily focus time from recorded sessions (local dates).</p>
                </div>
                <TrendingUp size={15} style={{ color: FOCUS_ACCENT }} />
              </div>
              <TrendArea data={analytics.trend} xKey="label" series={[{ key: "minutes", name: "Minutes", color: FOCUS_ACCENT }]} height={230} />
            </Card>
            <Card>
              <h2 className="text-sm font-semibold text-ink-200">Weekly focus · last 8 weeks</h2>
              <p className="mb-3 mt-0.5 text-[11px] text-ink-500">Weeks start on Monday.</p>
              <SeriesBar data={analytics.weekly} xKey="label" series={[{ key: "minutes", name: "Minutes", color: "#7c6cff" }]} height={230} />
            </Card>
          </div>

          {/* heatmap */}
          <Card className="mt-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-ink-200">Focus heatmap · last 20 weeks</h2>
                <p className="mt-0.5 text-[11px] text-ink-500">Each square is one day. Darker amber means more focus minutes.</p>
              </div>
              <div className="flex items-center gap-1.5 text-[10px] text-ink-500">
                Less
                {["focus-heat-0", "focus-heat-1", "focus-heat-2", "focus-heat-3", "focus-heat-4"].map((cls) => <span key={cls} className={cn("h-3 w-3 rounded-[3px]", cls)} />)}
                More
              </div>
            </div>
            <div className="no-scrollbar overflow-x-auto pb-1">
              <div className="flex gap-[3px]">
                <div className="mr-1 flex flex-col justify-between pb-0.5 pt-0 text-[9px] text-ink-500">
                  {["Mon", "", "Wed", "", "Fri", "", "Sun"].map((label, i) => <span key={i} className="flex h-[15px] items-center leading-none">{label}</span>)}
                </div>
                {analytics.heatWeeks.map((week, wi) => (
                  <div key={wi} className="flex flex-col gap-[3px]">
                    {week.map((day) => {
                      const level = day.minutes <= 0 ? 0 : day.minutes < 25 ? 1 : day.minutes < 50 ? 2 : day.minutes < 90 ? 3 : 4;
                      return (
                        <span
                          key={day.key}
                          className={cn("h-[15px] w-[15px] rounded-[3px]", day.future ? "bg-white/[0.02]" : `focus-heat-${level}`)}
                          title={day.future ? "" : `${day.date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} · ${Math.round(day.minutes)} min · ${day.sessions} ${day.sessions === 1 ? "session" : "sessions"}`}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-2 flex justify-between text-[10px] text-ink-500">
              <span>{todayKey(addDays(weekStart(new Date()), -19 * 7))}</span>
              <span>Today</span>
            </div>
          </Card>

          {/* subject, task, hours */}
          <div className="mt-5 grid gap-5 lg:grid-cols-3">
            <Card>
              <h2 className="text-sm font-semibold text-ink-200">Subject-wise focus</h2>
              <p className="mb-2 mt-0.5 text-[11px] text-ink-500">Set a subject on the session (or in History) to group focus time.</p>
              {analytics.subjects.length === 0 ? (
                <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-10 text-center text-xs text-ink-500">No subject data yet. Add a subject to your sessions to see this breakdown.</p>
              ) : (
                <Donut
                  data={analytics.subjects.slice(0, 8)}
                  colors={["#ffb86b", "#7c6cff", "#2dd4bf", "#fb7185", "#38bdf8", "#a3e635", "#fb923c", "#c084fc"]}
                  height={240}
                  centerValue={minutesLabel(analytics.subjects.reduce((t, s) => t + s.value, 0))}
                  centerLabel="Grouped"
                />
              )}
            </Card>
            <Card>
              <h2 className="text-sm font-semibold text-ink-200">Task-wise breakdown</h2>
              <p className="mb-2 mt-0.5 text-[11px] text-ink-500">Focus minutes by linked task.</p>
              {analytics.taskBreakdown.length === 0 ? (
                <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-10 text-center text-xs text-ink-500">Link tasks to sessions to see where your focus goes.</p>
              ) : (
                <SeriesBar data={analytics.taskBreakdown} xKey="label" layout="vertical" series={[{ key: "minutes", name: "Minutes", color: "#2dd4bf" }]} height={240} />
              )}
            </Card>
            <Card>
              <h2 className="text-sm font-semibold text-ink-200">When you focus best</h2>
              <p className="mb-2 mt-0.5 text-[11px] text-ink-500">Focus minutes by time of day (local time).</p>
              <SeriesBar data={analytics.hourBlocks} xKey="label" series={[{ key: "minutes", name: "Minutes", color: "#38bdf8" }]} height={240} />
              {analytics.tags.length > 0 && (
                <div className="mt-3 border-t border-white/[0.06] pt-3">
                  <p className="mb-2 text-[11px] font-semibold text-ink-300">Top tags</p>
                  <div className="flex flex-wrap gap-1.5">
                    {analytics.tags.map(([tag, minutes]) => (
                      <span key={tag} className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-white/[0.03] px-2 py-1 text-[11px]"><span className="text-ink-200">{tag}</span><span className="tabular-nums text-ink-500">{Math.round(minutes)}m</span></span>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          </div>
        </>
      )}

      {/* history table */}
      <Card className="mt-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-ink-200">Session history · {filtered.length} of {sessions.items.length}</h2>
            <p className="mt-0.5 text-[11px] text-ink-500">Every completed, interrupted and abandoned session, plus saved breaks. Edit notes and tags, or export the filtered list as CSV.</p>
          </div>
          <Button size="sm" variant="secondary" icon={<ArrowDownToLine size={14} />} onClick={exportCsv} disabled={filtered.length === 0}>Export filtered CSV</Button>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-12">
          <div className="relative lg:col-span-4">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search label, subject, task, tag, note…" className="pl-9" aria-label="Search sessions" />
          </div>
          <div className="lg:col-span-2">
            <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)} aria-label="Filter by type">
              <option value="all">All types</option>
              <option value="focus">Focus only</option>
              <option value="break">Breaks only</option>
            </Select>
          </div>
          <div className="lg:col-span-2">
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)} aria-label="Filter by status">
              <option value="all">All statuses</option>
              <option value="completed">Completed</option>
              <option value="interrupted">Interrupted</option>
              <option value="abandoned">Abandoned</option>
            </Select>
          </div>
          <div className="lg:col-span-2">
            <Select value={subjectFilter} onChange={(e) => setSubjectFilter(e.target.value)} aria-label="Filter by subject">
              <option value="all">All subjects</option>
              {subjectOptions.map((subject) => <option key={subject} value={subject}>{subject}</option>)}
              <option value="Unassigned">Unassigned</option>
            </Select>
          </div>
          <div className="lg:col-span-2">
            <Select value={rangeFilter} onChange={(e) => setRangeFilter(e.target.value as typeof rangeFilter)} aria-label="Filter by date range">
              <option value="all">All time</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
              <option value="month">This month</option>
            </Select>
          </div>
          <div className="sm:col-span-2 lg:col-span-4">
            <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort sessions">
              <option value="newest">Sort: newest first</option>
              <option value="oldest">Sort: oldest first</option>
              <option value="longest">Sort: longest first</option>
              <option value="shortest">Sort: shortest first</option>
            </Select>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              icon={<Clock3 size={20} />}
              title={sessions.items.length === 0 ? "No sessions recorded yet" : "No sessions match these filters"}
              text={sessions.items.length === 0 ? "Start a timer in Focus Studio. Completed, stopped and saved sessions will be listed here with their real timings." : "Try a wider date range, another status or clear the search."}
              action={sessions.items.length === 0 ? <Link to="/app/focus" className="btn-primary px-4 py-2 text-sm">Open Focus Studio</Link> : <Button size="sm" variant="secondary" onClick={() => { setSearch(""); setTypeFilter("all"); setStatusFilter("all"); setRangeFilter("all"); setSubjectFilter("all"); }}>Clear filters</Button>}
            />
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/[0.06] text-[10px] uppercase tracking-wider text-ink-500">
                  <th className="px-2 py-2.5 font-semibold">Session</th>
                  <th className="px-2 py-2.5 font-semibold">When</th>
                  <th className="px-2 py-2.5 font-semibold">Subject / Task</th>
                  <th className="px-2 py-2.5 text-right font-semibold">Focus time</th>
                  <th className="px-2 py-2.5 font-semibold">Status</th>
                  <th className="px-2 py-2.5 font-semibold">Notes &amp; tags</th>
                  <th className="px-2 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, 300).map(({ session: s, start }) => {
                  const badge = STATUS_BADGE[s.status] ?? STATUS_BADGE.completed;
                  const isBreak = s.session_type === "break";
                  const end = parseServerDate(s.ended_at);
                  return (
                    <tr key={s.id} className="group border-b border-white/[0.04] align-top last:border-0 hover:bg-white/[0.02]">
                      <td className="px-2 py-3">
                        <p className="flex items-center gap-1.5 font-medium text-ink-100">
                          {isBreak ? <Coffee size={13} className="shrink-0 text-teal" /> : <Timer size={13} className="shrink-0 text-amber" />}
                          <span className="max-w-[220px] truncate">{s.label}</span>
                        </p>
                        <p className="mt-0.5 text-[11px] text-ink-500">{MODE_LABEL[s.mode] ?? s.mode} · {isBreak ? "break" : "focus"} · planned {s.planned_min > 0 ? `${s.planned_min} min` : "open"}</p>
                      </td>
                      <td className="px-2 py-3 text-xs text-ink-300">
                        <p>{start ? start.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—"}</p>
                        <p className="mt-0.5 text-[11px] text-ink-500">
                          {start ? start.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : "—"}
                          {end ? ` – ${end.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}` : ""}
                        </p>
                      </td>
                      <td className="px-2 py-3 text-xs">
                        <p className="max-w-[170px] truncate text-ink-200">{s.subject || <span className="text-ink-500">No subject</span>}</p>
                        <p className="mt-0.5 max-w-[170px] truncate text-[11px] text-ink-500">
                          {s.task_id !== null ? `Task: ${taskTitles.get(s.task_id) ?? `#${s.task_id} (deleted)`}` : "No task linked"}
                        </p>
                      </td>
                      <td className="px-2 py-3 text-right">
                        <span className={cn("text-sm font-semibold tabular-nums", isBreak ? "text-ink-400" : "text-ink-100")}>{round1(s.actual_min)} min</span>
                      </td>
                      <td className="px-2 py-3">
                        <Badge tone={badge.tone}>{badge.label}</Badge>
                      </td>
                      <td className="px-2 py-3">
                        <div className="max-w-[220px]">
                          {s.tags.length > 0 && (
                            <div className="mb-1 flex flex-wrap gap-1">
                              {s.tags.map((tag) => <span key={tag} className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-ink-300">{tag}</span>)}
                            </div>
                          )}
                          {s.notes ? <p className="line-clamp-2 text-[11px] leading-relaxed text-ink-400">{s.notes}</p> : !s.tags.length ? <span className="text-[11px] text-ink-600">—</span> : null}
                        </div>
                      </td>
                      <td className="px-2 py-3">
                        <div className="flex justify-end gap-0.5 md:opacity-0 md:transition md:group-hover:opacity-100">
                          <button onClick={() => openEdit(s)} className="rounded-lg p-1.5 text-ink-400 transition hover:bg-white/[0.06] hover:text-ink-100" aria-label="Edit session" title="Edit notes, tags and subject"><Pencil size={14} /></button>
                          <button onClick={() => setDeleteTarget(s)} className="rounded-lg p-1.5 text-ink-400 transition hover:bg-rose/10 hover:text-rose" aria-label="Delete session" title="Delete session"><Trash2 size={14} /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filtered.length > 300 && <p className="mt-3 text-center text-[11px] text-ink-500">Showing the first 300 of {filtered.length} sessions. Narrow the filters or export CSV for the full list.</p>}
          </div>
        )}
      </Card>

      {/* edit modal */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Edit session details"
        subtitle={editTarget ? `${editTarget.label} · ${round1(editTarget.actual_min)} min · ${editTarget.status}` : undefined}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditTarget(null)}>Cancel</Button>
            <Button loading={savingEdit} onClick={() => void saveEdit()}>Save changes</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Label">
            <Input value={editForm.label} onChange={(e) => setEditForm({ ...editForm, label: e.target.value })} maxLength={160} />
          </Field>
          <Field label="Subject">
            <Input value={editForm.subject} onChange={(e) => setEditForm({ ...editForm, subject: e.target.value })} maxLength={120} placeholder="e.g. Algorithms" />
          </Field>
          <Field label="Tags" hint="Separate tags with commas. Up to 12 tags.">
            <Input value={editForm.tags} onChange={(e) => setEditForm({ ...editForm, tags: e.target.value })} placeholder="deep work, revision" />
          </Field>
          <Field label="Notes">
            <Textarea value={editForm.notes} onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })} rows={4} maxLength={8000} placeholder="What did you learn or finish?" />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this session?"
        message={<>“{deleteTarget?.label}” ({deleteTarget ? `${round1(deleteTarget.actual_min)} min` : ""}) will be removed from history and all analytics. This cannot be undone.</>}
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

function Insight({ label, value, hint, tone }: { label: string; value: string; hint: string; tone: string }) {
  return (
    <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3.5">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">{label}</p>
      <p className={cn("mt-1 text-lg font-bold tabular-nums", tone)}>{value}</p>
      <p className="mt-0.5 text-[10px] leading-snug text-ink-500">{hint}</p>
    </div>
  );
}
