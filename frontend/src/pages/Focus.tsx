import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  Coffee,
  Flame,
  Pause,
  Play,
  RotateCcw,
  Save,
  Square,
  Timer,
  Trash2,
  Volume2,
} from "lucide-react";
import type { FocusSession } from "../lib/types";
import { useCollection } from "../lib/hooks";
import { idbGet, idbSet } from "../lib/idb";
import { cn, errorMessage, formatDateTime, formatTime, todayISO, toDateInput } from "../lib/format";
import { useWorkspace } from "../state/WorkspaceContext";
import { Button, Card, ConfirmDialog, EmptyState, Field, Input, PageLoader, Select, StatCard, Tabs, useToast } from "../components/ui";
import { PageHeader } from "../components/AppLayout";
import { SeriesBar } from "../components/charts";

type Mode = "pomodoro" | "custom" | "break";
type Status = "idle" | "running" | "paused";

interface TimerConfig {
  pomodoro: number;
  short: number;
  long: number;
  custom: number;
  sound: string;
  bg: string;
}

interface PersistedTimer {
  mode: Mode;
  breakKind: "short" | "long";
  label: string;
  plannedMin: number;
  remainingSec: number;
  status: Status;
  startedAt: number | null;
  savedAt: number;
  cycle: number;
}

const DEFAULT_CONFIG: TimerConfig = { pomodoro: 25, short: 5, long: 15, custom: 45, sound: "chime", bg: "aurora" };

const BACKGROUNDS: Record<string, { name: string; from: string; via: string; to: string; accent: string }> = {
  aurora: { name: "Aurora", from: "#7c6cff", via: "#2dd4bf", to: "#0b0d12", accent: "#9a8dff" },
  ember: { name: "Ember", from: "#fb923c", via: "#fb7185", to: "#0b0d12", accent: "#ffb86b" },
  ocean: { name: "Ocean", from: "#38bdf8", via: "#7c6cff", to: "#0b0d12", accent: "#7dd3fc" },
  forest: { name: "Forest", from: "#2dd4bf", via: "#a3e635", to: "#0b0d12", accent: "#5eead4" },
  midnight: { name: "Midnight", from: "#303849", via: "#7c6cff", to: "#07080b", accent: "#c3cad8" },
};

const STORAGE_KEY = "focus-timer-v1";

function playChime(kind: string) {
  if (kind === "none") return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const notes = kind === "bell" ? [523.25, 659.25, 783.99, 1046.5] : [659.25, 880];
    notes.forEach((freq, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === "bell" ? "sine" : "triangle";
      osc.frequency.value = freq;
      const start = ctx.currentTime + index * 0.18;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.22, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.9);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 1.0);
    });
    window.setTimeout(() => void ctx.close(), 2600);
  } catch {
    /* audio is optional */
  }
}

function fmtClock(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export default function Focus() {
  const sessions = useCollection<FocusSession>("focus-sessions");
  const { settings, saveSetting } = useWorkspace();
  const { toast } = useToast();

  const savedConfig: TimerConfig = useMemo(() => {
    const raw = settings.focus as Partial<TimerConfig> | undefined;
    return { ...DEFAULT_CONFIG, ...(raw && typeof raw === "object" ? raw : {}) };
  }, [settings.focus]);

  const [config, setConfig] = useState<TimerConfig>(savedConfig);
  const [savingConfig, setSavingConfig] = useState(false);
  useEffect(() => setConfig(savedConfig), [savedConfig]);

  const [tab, setTab] = useState<Mode>("pomodoro");
  const [timer, setTimer] = useState<PersistedTimer>({
    mode: "pomodoro",
    breakKind: "short",
    label: "Deep focus",
    plannedMin: savedConfig.pomodoro,
    remainingSec: savedConfig.pomodoro * 60,
    status: "idle",
    startedAt: null,
    savedAt: Date.now(),
    cycle: 0,
  });
  const [hydrated, setHydrated] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<FocusSession | null>(null);
  const [deleting, setDeleting] = useState(false);
  const lastTick = useRef<number>(Date.now());
  const completing = useRef(false);

  const bg = BACKGROUNDS[config.bg] ?? BACKGROUNDS.aurora;

  // ---- hydrate timer from IndexedDB (survives a refresh, not authoritative data)
  useEffect(() => {
    let active = true;
    void (async () => {
      const stored = await idbGet<PersistedTimer>(STORAGE_KEY);
      if (!active) return;
      if (stored && typeof stored.plannedMin === "number") {
        let remaining = stored.remainingSec;
        if (stored.status === "running" && stored.savedAt) {
          remaining = Math.max(0, remaining - (Date.now() - stored.savedAt) / 1000);
        }
        setTimer({ ...stored, remainingSec: remaining });
        setTab(stored.mode);
      }
      lastTick.current = Date.now();
      setHydrated(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  // ---- persist timer draft
  useEffect(() => {
    if (!hydrated) return;
    void idbSet(STORAGE_KEY, { ...timer, savedAt: Date.now() });
  }, [timer, hydrated]);

  // ---- tick
  useEffect(() => {
    if (timer.status !== "running") return;
    lastTick.current = Date.now();
    const handle = window.setInterval(() => {
      const now = Date.now();
      const delta = (now - lastTick.current) / 1000;
      lastTick.current = now;
      setTimer((prev) => (prev.status === "running" ? { ...prev, remainingSec: Math.max(0, prev.remainingSec - delta) } : prev));
    }, 250);
    return () => window.clearInterval(handle);
  }, [timer.status]);

  const logSession = useCallback(
    async (partial: { actualMin: number; completed: boolean }) => {
      const fallbackStart = Date.now() - partial.actualMin * 60000;
      await sessions.create({
        mode: timer.mode,
        label: timer.label.trim() || (timer.mode === "pomodoro" ? "Pomodoro" : timer.mode === "custom" ? "Custom focus" : "Break"),
        planned_min: timer.plannedMin,
        actual_min: Math.round(partial.actualMin * 10) / 10,
        started_at: new Date(timer.startedAt ?? fallbackStart).toISOString().slice(0, 19),
        ended_at: new Date().toISOString().slice(0, 19),
        completed: partial.completed,
        sound: config.sound,
      });
    },
    [sessions, timer, config.sound],
  );

  // ---- completion
  useEffect(() => {
    if (timer.status !== "running" || timer.remainingSec > 0 || completing.current) return;
    completing.current = true;
    void (async () => {
      playChime(config.sound);
      if (timer.mode === "break") {
        toast("Break finished. Ready for the next focus block?");
        setTimer((prev) => ({ ...prev, status: "idle", remainingSec: prev.plannedMin * 60, startedAt: null }));
      } else {
        try {
          await logSession({ actualMin: timer.plannedMin, completed: true });
          toast(timer.mode === "pomodoro" ? "Pomodoro complete. Session saved." : "Focus session complete. Session saved.");
        } catch (err) {
          toast(errorMessage(err), "error");
        }
        const nextCycle = timer.mode === "pomodoro" ? timer.cycle + 1 : timer.cycle;
        if (timer.mode === "pomodoro") {
          const breakKind: "short" | "long" = nextCycle % 4 === 0 ? "long" : "short";
          const mins = breakKind === "long" ? config.long : config.short;
          setTimer({
            mode: "break",
            breakKind,
            label: "Break",
            plannedMin: mins,
            remainingSec: mins * 60,
            status: "idle",
            startedAt: null,
            savedAt: Date.now(),
            cycle: nextCycle,
          });
          setTab("break");
        } else {
          setTimer((prev) => ({ ...prev, status: "idle", remainingSec: prev.plannedMin * 60, startedAt: null, cycle: nextCycle }));
        }
      }
      completing.current = false;
    })();
  }, [timer, config.short, config.long, config.sound, logSession, toast]);

  // ---- controls
  const defaultMinutes = (mode: Mode, breakKind: "short" | "long" = "short") =>
    mode === "pomodoro" ? config.pomodoro : mode === "custom" ? config.custom : breakKind === "long" ? config.long : config.short;

  const switchTab = (mode: Mode) => {
    if (timer.status === "running") {
      toast("Pause or finish the current timer before switching modes.", "info");
      return;
    }
    setTab(mode);
    const mins = defaultMinutes(mode, timer.breakKind);
    setTimer((prev) => ({
      ...prev,
      mode,
      label: mode === "break" ? "Break" : prev.label === "Break" ? "Deep focus" : prev.label,
      plannedMin: mins,
      remainingSec: mins * 60,
      status: "idle",
      startedAt: null,
    }));
  };

  const start = () => {
    if (timer.status === "running") return;
    let remaining = timer.remainingSec;
    let planned = timer.plannedMin;
    let startedAt = timer.startedAt;
    if (timer.status === "idle") {
      planned = tab === "custom" ? Math.max(1, Math.round(Number(config.custom) || 1)) : defaultMinutes(tab, timer.breakKind);
      remaining = planned * 60;
      startedAt = Date.now();
    }
    setTimer({ ...timer, mode: tab, plannedMin: planned, remainingSec: remaining, status: "running", startedAt: startedAt ?? Date.now(), savedAt: Date.now() });
  };

  const pause = () => setTimer((prev) => ({ ...prev, status: "paused" }));

  const stopAndLog = async () => {
    const plannedSec = timer.plannedMin * 60;
    const elapsedMin = Math.max(0, (plannedSec - timer.remainingSec) / 60);
    if (timer.mode !== "break" && elapsedMin >= 0.5) {
      try {
        await logSession({ actualMin: elapsedMin, completed: false });
        toast(`Stopped early. Logged ${Math.round(elapsedMin * 10) / 10} focused minutes.`, "info");
      } catch (err) {
        toast(errorMessage(err), "error");
      }
    } else if (timer.mode === "break") {
      toast("Break stopped.", "info");
    }
    resetTimer(tab);
  };

  const resetTimer = (mode: Mode = tab) => {
    const mins = mode === "pomodoro" ? config.pomodoro : mode === "custom" ? config.custom : timer.breakKind === "long" ? config.long : config.short;
    setTimer((prev) => ({ ...prev, mode, plannedMin: mins, remainingSec: mins * 60, status: "idle", startedAt: null, savedAt: Date.now() }));
  };

  const saveConfig = async () => {
    setSavingConfig(true);
    try {
      await saveSetting("focus", config);
      toast("Focus settings saved.");
      if (timer.status === "idle") resetTimer(tab);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSavingConfig(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await sessions.remove(deleteTarget.id);
      toast("Session removed from history.");
      setDeleteTarget(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setDeleting(false);
    }
  };

  // ---- statistics (focus sessions only; breaks are not logged)
  const stats = useMemo(() => {
    const all = sessions.items;
    const today = todayISO();
    const weekStartDate = new Date();
    weekStartDate.setDate(weekStartDate.getDate() - ((weekStartDate.getDay() + 6) % 7));
    const weekKey = toDateInput(weekStartDate);
    const minutesToday = all.filter((s) => s.started_at.slice(0, 10) === today).reduce((sum, s) => sum + s.actual_min, 0);
    const minutesWeek = all.filter((s) => s.started_at.slice(0, 10) >= weekKey).reduce((sum, s) => sum + s.actual_min, 0);
    const completed = all.filter((s) => s.completed).length;
    const last7: Array<{ label: string; minutes: number }> = [];
    for (let i = 6; i >= 0; i -= 1) {
      const day = new Date();
      day.setDate(day.getDate() - i);
      const key = toDateInput(day);
      last7.push({
        label: day.toLocaleDateString(undefined, { weekday: "short" }),
        minutes: Math.round(all.filter((s) => s.started_at.slice(0, 10) === key).reduce((sum, s) => sum + s.actual_min, 0)),
      });
    }
    const labels = new Map<string, number>();
    for (const s of all) labels.set(s.label, (labels.get(s.label) ?? 0) + s.actual_min);
    return {
      minutesToday: Math.round(minutesToday),
      minutesWeek: Math.round(minutesWeek),
      total: all.length,
      completed,
      completionRate: all.length ? Math.round((completed / all.length) * 100) : null,
      last7,
      topLabels: [...labels.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5),
    };
  }, [sessions.items]);

  if (sessions.loading && sessions.items.length === 0 && !sessions.error) return <PageLoader label="Loading Focus Studio…" />;

  const totalSec = Math.max(1, timer.plannedMin * 60);
  const progress = 1 - timer.remainingSec / totalSec;
  const radius = 132;
  const circumference = 2 * Math.PI * radius;

  return (
    <div>
      <PageHeader
        title="Focus Studio"
        subtitle="Pomodoro, custom focus blocks and real breaks. Every completed or stopped session is saved to your focus history."
        accent="#ffb86b"
        icon={<Timer size={20} />}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Focused today" value={`${stats.minutesToday} min`} hint={timer.mode !== "break" ? (timer.status === "running" ? "Session in progress" : "Start a session when you are ready") : "You are on a break"} icon={<Flame size={16} />} accent="#ffb86b" />
        <StatCard label="Focused this week" value={`${stats.minutesWeek} min`} hint="Since Monday" icon={<Timer size={16} />} accent="#7c6cff" />
        <StatCard label="Sessions logged" value={stats.total} hint={`${stats.completed} completed in full`} icon={<Play size={16} />} accent="#2dd4bf" />
        <StatCard label="Completion rate" value={stats.completionRate !== null ? `${stats.completionRate}%` : "—"} hint="Full sessions vs. stopped early" icon={<Bell size={16} />} accent="#38bdf8" />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.25fr_0.75fr]">
        <Card className="relative overflow-hidden">
          <div
            className="pointer-events-none absolute inset-0 opacity-40 transition-all duration-1000"
            style={{ background: `radial-gradient(600px 380px at 50% 20%, ${bg.from}33, transparent 70%), radial-gradient(500px 320px at 80% 90%, ${bg.via}22, transparent 70%)` }}
          />
          <div className="relative">
            <Tabs
              value={tab}
              onChange={switchTab}
              className="mx-auto w-fit"
              tabs={[
                { id: "pomodoro", label: "Pomodoro" },
                { id: "custom", label: "Custom focus" },
                { id: "break", label: "Break" },
              ]}
            />

            <div className="mt-6 flex flex-col items-center">
              <div className="relative flex h-[310px] w-[310px] items-center justify-center">
                <svg viewBox="0 0 310 310" className="absolute inset-0 h-full w-full -rotate-90">
                  <circle cx="155" cy="155" r={radius} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="10" />
                  <circle
                    cx="155"
                    cy="155"
                    r={radius}
                    fill="none"
                    stroke={timer.mode === "break" ? "#2dd4bf" : bg.accent}
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={circumference * (1 - Math.max(0, Math.min(1, progress)))}
                    style={{ transition: "stroke-dashoffset 0.3s linear" }}
                  />
                </svg>
                <div className="relative text-center">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ink-400">
                    {timer.mode === "break" ? (timer.breakKind === "long" ? "Long break" : "Short break") : timer.mode === "pomodoro" ? `Pomodoro ${timer.cycle % 4 + 1}/4` : "Custom focus"}
                  </p>
                  <p className="mt-2 font-mono text-[62px] font-bold leading-none tracking-tight text-ink-50 tabular-nums">{fmtClock(timer.remainingSec)}</p>
                  <p className="mt-2 text-xs text-ink-400">
                    {timer.status === "running" ? "Focusing…" : timer.status === "paused" ? "Paused" : `${timer.plannedMin} minute ${timer.mode === "break" ? "break" : "session"}`}
                  </p>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                {timer.status === "running" ? (
                  <Button onClick={pause} icon={<Pause size={16} />} className="min-w-[130px]" style={{ background: bg.accent }}>
                    Pause
                  </Button>
                ) : (
                  <Button onClick={start} icon={<Play size={16} />} className="min-w-[130px]" style={{ background: timer.mode === "break" ? "#2dd4bf" : bg.accent, color: "#0b0d12" }}>
                    {timer.status === "paused" ? "Resume" : timer.mode === "break" ? "Start break" : "Start focus"}
                  </Button>
                )}
                {(timer.status === "running" || timer.status === "paused") && (
                  <Button variant="secondary" onClick={() => void stopAndLog()} icon={<Square size={14} />}>
                    Stop & log
                  </Button>
                )}
                <Button variant="ghost" onClick={() => resetTimer(tab)} icon={<RotateCcw size={14} />} disabled={timer.status === "idle"}>
                  Reset
                </Button>
              </div>

              <div className="mt-6 grid w-full max-w-lg gap-3 sm:grid-cols-2">
                <Field label="Session label">
                  <Input
                    value={timer.label}
                    onChange={(e) => setTimer((prev) => ({ ...prev, label: e.target.value }))}
                    placeholder="What are you focusing on?"
                    disabled={timer.status === "running"}
                    maxLength={160}
                  />
                </Field>
                {tab === "custom" ? (
                  <Field label="Duration (minutes)">
                    <Input
                      type="number"
                      min={1}
                      max={600}
                      value={config.custom}
                      onChange={(e) => setConfig({ ...config, custom: Math.max(1, Math.min(600, Number(e.target.value) || 1)) })}
                      disabled={timer.status !== "idle"}
                    />
                  </Field>
                ) : tab === "break" ? (
                  <Field label="Break length">
                    <Select
                      value={timer.breakKind}
                      disabled={timer.status !== "idle"}
                      onChange={(e) => {
                        const kind = e.target.value as "short" | "long";
                        const mins = kind === "long" ? config.long : config.short;
                        setTimer((prev) => ({ ...prev, breakKind: kind, plannedMin: mins, remainingSec: mins * 60, status: "idle", startedAt: null }));
                      }}
                    >
                      <option value="short">Short · {config.short} min</option>
                      <option value="long">Long · {config.long} min</option>
                    </Select>
                  </Field>
                ) : (
                  <Field label="Pomodoro length">
                    <div className="input flex items-center justify-between py-2.5 text-sm text-ink-300">
                      <span>{timer.plannedMin} min focus</span>
                      <span className="text-[11px] text-ink-500">Change in settings →</span>
                    </div>
                  </Field>
                )}
              </div>
              {timer.status === "running" && timer.mode !== "break" && (
                <p className="mt-4 flex items-center gap-1.5 text-[11px] text-ink-500">
                  <Volume2 size={12} /> A {config.sound} sound plays when the timer ends. Refreshing keeps the timer running.
                </p>
              )}
            </div>
          </div>
        </Card>

        <div className="space-y-5">
          <Card>
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-ink-200">Focus settings</h2>
                <p className="mt-0.5 text-[11px] text-ink-500">Saved to your workspace, so they travel with backups.</p>
              </div>
              <Button size="sm" loading={savingConfig} icon={<Save size={13} />} onClick={() => void saveConfig()}>Save</Button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Pomodoro (min)">
                <Input type="number" min={1} max={180} value={config.pomodoro} onChange={(e) => setConfig({ ...config, pomodoro: Math.max(1, Number(e.target.value) || 1) })} />
              </Field>
              <Field label="Custom focus (min)">
                <Input type="number" min={1} max={600} value={config.custom} onChange={(e) => setConfig({ ...config, custom: Math.max(1, Number(e.target.value) || 1) })} />
              </Field>
              <Field label="Short break (min)">
                <Input type="number" min={1} max={60} value={config.short} onChange={(e) => setConfig({ ...config, short: Math.max(1, Number(e.target.value) || 1) })} />
              </Field>
              <Field label="Long break (min)">
                <Input type="number" min={1} max={120} value={config.long} onChange={(e) => setConfig({ ...config, long: Math.max(1, Number(e.target.value) || 1) })} />
              </Field>
              <Field label="End sound">
                <Select value={config.sound} onChange={(e) => setConfig({ ...config, sound: e.target.value })}>
                  <option value="chime">Chime</option>
                  <option value="bell">Bell</option>
                  <option value="none">Silent</option>
                </Select>
              </Field>
              <Field label="Visual theme">
                <Select value={config.bg} onChange={(e) => setConfig({ ...config, bg: e.target.value })}>
                  {Object.entries(BACKGROUNDS).map(([id, b]) => <option key={id} value={id}>{b.name}</option>)}
                </Select>
              </Field>
            </div>
            <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-500">
              <Coffee size={13} className="mt-0.5 shrink-0 text-teal" /> After four completed pomodoros, a long break is suggested automatically. Breaks are not counted as focus time.
            </p>
          </Card>

          <Card>
            <h2 className="mb-3 text-sm font-semibold text-ink-200">Focus minutes · last 7 days</h2>
            {sessions.items.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-10 text-center text-xs text-ink-500">Complete a focus session to start your chart.</p>
            ) : (
              <SeriesBar data={stats.last7} xKey="label" series={[{ key: "minutes", name: "Minutes", color: "#ffb86b" }]} height={170} />
            )}
          </Card>
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.35fr_0.65fr]">
        <Card>
          <h2 className="mb-4 text-sm font-semibold text-ink-200">Session history · {sessions.items.length}</h2>
          {sessions.items.length === 0 ? (
            <EmptyState icon={<Timer size={20} />} title="No focus sessions yet" text="Start a pomodoro or custom session above. Completed and stopped sessions will appear here with real timings." />
          ) : (
            <div className="space-y-1.5">
              {sessions.items.slice(0, 40).map((s) => (
                <div key={s.id} className="group flex items-center gap-3 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 py-2.5">
                  <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", s.completed ? "bg-teal/10 text-teal" : "bg-amber/10 text-amber")}>
                    {s.mode === "break" ? <Coffee size={15} /> : <Timer size={15} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-ink-100">{s.label}</p>
                    <p className="text-[11px] text-ink-500">
                      {formatDateTime(s.started_at)} · {s.mode} · planned {s.planned_min} min
                    </p>
                  </div>
                  <span className={cn("shrink-0 text-sm font-semibold", s.completed ? "text-teal" : "text-amber")}>{s.actual_min} min</span>
                  <span className="hidden shrink-0 text-[11px] text-ink-500 sm:inline">{s.completed ? "completed" : "stopped"}</span>
                  <button onClick={() => setDeleteTarget(s)} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose/10 hover:text-rose" aria-label="Delete focus session"><Trash2 size={14} /></button>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card>
          <h2 className="mb-3 text-sm font-semibold text-ink-200">Where your focus goes</h2>
          {stats.topLabels.length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-10 text-center text-xs text-ink-500">Labels from your sessions will be summarised here.</p>
          ) : (
            <div className="space-y-3">
              {stats.topLabels.map(([label, minutes], index) => {
                const max = stats.topLabels[0][1] || 1;
                const colors = ["#ffb86b", "#7c6cff", "#2dd4bf", "#fb7185", "#38bdf8"];
                return (
                  <div key={label}>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="truncate text-ink-300">{label}</span>
                      <span className="text-ink-400">{Math.round(minutes)} min</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                      <div className="h-full rounded-full" style={{ width: `${(minutes / max) * 100}%`, background: colors[index % colors.length] }} />
                    </div>
                  </div>
                );
              })}
              <p className="pt-1 text-[11px] text-ink-500">Total focus time recorded: {Math.round(sessions.items.reduce((sum, s) => sum + s.actual_min, 0))} minutes.</p>
            </div>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this focus session?"
        message={<>“{deleteTarget?.label}” ({deleteTarget ? formatTime(deleteTarget.started_at) : ""}) will be removed from your focus history and statistics.</>}
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
