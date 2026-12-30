import { DecodeText } from "../../components/effects";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  AudioLines,
  Check,
  Clock3,
  Coffee,
  Flag,
  Flame,
  GripHorizontal,
  Keyboard,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Palette,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Square,
  Timer,
  UserRound,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { Course, FocusSession, Task } from "../../lib/types";
import { useCollection } from "../../lib/hooks";
import { useWorkspace } from "../../state/WorkspaceContext";
import { useFocusTimer, type TimerKind } from "../../state/FocusTimerContext";
import { useFocusAudio } from "../../state/FocusAudioContext";
import {
  BG_GALLERY,
  BUILTIN_AUDIO_PRESETS,
  DEFAULT_WIDGET_RECTS,
  SOUNDS,
  bgAccent,
  currentStreak,
  formatSeconds,
  formatStopwatch,
  localDayKey,
  patchFocusConfig,
  readFocusConfig,
  todayKey,
  type LayoutId,
  type VisualConfig,
  type WidgetRect,
} from "../../lib/focus";
import { cn, errorMessage, formatTime } from "../../lib/format";
import { ConfirmDialog, Modal, useToast } from "../../components/ui";
import EnvironmentLayer from "../../components/focus/EnvironmentLayer";
import ClockDisplay, { ClockWidget } from "../../components/focus/ClockDisplay";
import FocusNav from "../../components/focus/FocusNav";

const KIND_TABS: Array<{ id: TimerKind; label: string }> = [
  { id: "pomodoro", label: "Pomodoro" },
  { id: "custom", label: "Custom" },
  { id: "stopwatch", label: "Stopwatch" },
  { id: "break", label: "Break" },
];

const KIND_KEYS: Record<string, TimerKind> = { "1": "pomodoro", "2": "custom", "3": "stopwatch", "4": "break" };

function useIsDesktop(): boolean {
  const [desktop, setDesktop] = useState(() => (typeof window !== "undefined" ? window.matchMedia("(min-width: 1024px)").matches : false));
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const handle = () => setDesktop(query.matches);
    query.addEventListener("change", handle);
    return () => query.removeEventListener("change", handle);
  }, []);
  return desktop;
}

/* ------------------------------------------------------------------ timer panel */

function TimerPanel({ visual, compact = false, onOpenSession }: { visual: VisualConfig; compact?: boolean; onOpenSession?: () => void }) {
  const timer = useFocusTimer();
  const { draft, remainingMs, elapsedMs, progress } = timer;
  const { settings } = useWorkspace();
  const config = readFocusConfig(settings);
  const isDesktop = useIsDesktop();

  const isBreak = draft.kind === "break";
  const isStopwatch = draft.kind === "stopwatch";
  const active = draft.status !== "idle";
  const cycles = config.timer.cycles;
  const cycleDone = draft.cycle > 0 && draft.cycle % cycles === 0 ? cycles : draft.cycle % cycles;

  const phaseTitle = isBreak
    ? draft.breakKind === "long"
      ? "Long break"
      : "Short break"
    : draft.kind === "pomodoro"
      ? `Pomodoro · ${cycleDone + 1}/${cycles}`
      : draft.kind === "custom"
        ? "Custom focus"
        : "Stopwatch";

  const remainingSec = Math.ceil(remainingMs / 1000);
  const displayText = isStopwatch ? formatStopwatch(elapsedMs) : undefined;
  const clockSeconds = isStopwatch ? Math.floor(elapsedMs / 1000) : remainingSec;
  const textLength = (displayText ?? formatSeconds(clockSeconds, { round: isStopwatch ? "down" : "up" })).length;
  let fontSize = visual.fontSize;
  if (!isDesktop) fontSize = Math.min(fontSize, textLength > 5 ? 50 : 66);
  else if (compact) fontSize = Math.min(fontSize, 92);

  const subtitle =
    draft.status === "running"
      ? isBreak
        ? "Recovering"
        : "Focusing"
      : draft.status === "paused"
        ? "Paused"
        : isStopwatch
          ? "Count up at your own pace"
          : `${Math.round(draft.plannedSec / 60)} minute ${isBreak ? "break" : "session"}`;

  const primary = draft.status === "running" ? timer.pause : timer.start;

  const setCustom = (minutes: number) => timer.setCustomMinutes(minutes);

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 text-center text-white">
      {/* phase */}
      <div className="flex flex-col items-center gap-1.5">
        <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.28em] text-white/55">
          {isBreak ? <Coffee size={13} /> : <Timer size={13} />} {phaseTitle}
        </p>
        {draft.kind === "pomodoro" && (
          <div className="flex items-center gap-1.5" aria-label={`${cycleDone} of ${cycles} pomodoros before a long break`}>
            {Array.from({ length: cycles }).map((_, index) => (
              <span
                key={index}
                className="h-1.5 w-1.5 rounded-full transition-all"
                style={{ background: index < cycleDone ? visual.accent : "rgba(255,255,255,0.18)", width: index === cycleDone ? 14 : undefined }}
              />
            ))}
          </div>
        )}
      </div>

      {/* timer display */}
      <div className="relative flex items-center justify-center py-1" aria-live="off">
        <ClockDisplay
          seconds={clockSeconds}
          text={displayText}
          mode={isStopwatch ? "stopwatch" : "timer"}
          clockStyle={visual.clockStyle}
          fontFamily={visual.fontFamily}
          size={fontSize}
          accent={visual.accent}
          progress={progress}
        />
      </div>

      {/* thin progress bar for non-ring styles */}
      {!isStopwatch && visual.clockStyle !== "ring" && visual.clockStyle !== "analog" && (
        <div className="h-1 w-full max-w-xs overflow-hidden rounded-full bg-white/[0.1]">
          <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${Math.round(progress * 100)}%`, background: visual.accent }} />
        </div>
      )}

      <p className="text-xs text-white/55">{subtitle}</p>

      {/* kind switcher (idle only) */}
      {draft.status === "idle" && (
        <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-full border border-white/[0.08] bg-black/25 p-1 backdrop-blur-md" role="tablist" aria-label="Timer type">
          {KIND_TABS.map((tab) => (
            <button
              key={tab.id}
              role="tab"
              aria-selected={draft.kind === tab.id}
              onClick={() => timer.setKind(tab.id)}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-xs font-semibold transition",
                draft.kind === tab.id ? "text-ink-950" : "text-white/60 hover:bg-white/[0.07] hover:text-white",
              )}
              style={draft.kind === tab.id ? { background: visual.accent } : undefined}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {/* per-kind options while idle */}
      {draft.status === "idle" && draft.kind === "custom" && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <label className="flex items-center gap-2 rounded-full border border-white/[0.1] bg-black/25 px-3 py-1.5 text-xs text-white/70">
            Minutes
            <input
              type="number"
              min={1}
              max={300}
              value={Math.round(draft.plannedSec / 60)}
              onChange={(e) => setCustom(Number(e.target.value) || 1)}
              className="w-14 rounded-md border border-white/[0.1] bg-white/[0.06] px-2 py-1 text-center text-xs font-semibold text-white outline-none focus:border-white/30"
              aria-label="Custom focus duration in minutes"
            />
          </label>
          {[15, 25, 45, 60, 90].map((m) => (
            <button
              key={m}
              onClick={() => setCustom(m)}
              className={cn("rounded-full px-2.5 py-1 text-[11px] font-semibold transition", Math.round(draft.plannedSec / 60) === m ? "bg-white/20 text-white" : "bg-white/[0.06] text-white/60 hover:bg-white/[0.12] hover:text-white")}
            >
              {m}m
            </button>
          ))}
        </div>
      )}
      {draft.status === "idle" && draft.kind === "break" && (
        <div className="flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-black/25 p-1 text-xs backdrop-blur-md">
          {(["short", "long"] as const).map((kind) => (
            <button
              key={kind}
              onClick={() => timer.setBreakKind(kind)}
              className={cn("rounded-full px-3 py-1.5 font-semibold transition", draft.breakKind === kind ? "bg-white/20 text-white" : "text-white/55 hover:text-white")}
            >
              {kind === "short" ? `Short · ${config.timer.short}m` : `Long · ${config.timer.long}m`}
            </button>
          ))}
        </div>
      )}

      {/* controls */}
      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
        <button
          onClick={primary}
          className="inline-flex min-w-[140px] items-center justify-center gap-2 rounded-full px-7 py-3 text-sm font-bold shadow-[0_18px_40px_-16px_rgba(0,0,0,0.8)] transition hover:brightness-110 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
          style={{ background: visual.accent, color: "#0b0d12" }}
        >
          {draft.status === "running" ? <Pause size={17} /> : <Play size={17} />}
          {draft.status === "running" ? "Pause" : draft.status === "paused" ? "Resume" : isBreak ? "Start break" : isStopwatch ? "Start stopwatch" : "Start focus"}
        </button>

        {draft.status === "running" && (
          <button onClick={timer.pause} className="hidden" aria-hidden="true" tabIndex={-1} />
        )}

        {isStopwatch && draft.status === "running" && (
          <button
            onClick={timer.lap}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.07] px-4 py-2.5 text-xs font-semibold text-white/85 backdrop-blur-md transition hover:bg-white/[0.14]"
            title="Record a lap (L)"
          >
            <Flag size={14} /> Lap
          </button>
        )}

        {active && (
          <button
            onClick={timer.stopEarly}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.07] px-4 py-2.5 text-xs font-semibold text-white/85 backdrop-blur-md transition hover:bg-white/[0.14]"
            title={isStopwatch ? "Finish and save this stopwatch session (S)" : "Stop early and save what you did (S)"}
          >
            <Square size={13} /> {isStopwatch ? "Finish & save" : "Stop"}
          </button>
        )}

        {active && (
          <button
            onClick={timer.skip}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.07] px-4 py-2.5 text-xs font-semibold text-white/85 backdrop-blur-md transition hover:bg-white/[0.14]"
            title="Skip to the next phase"
          >
            <SkipForward size={14} /> Skip
          </button>
        )}

        {active && (
          <button
            onClick={timer.reset}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-2.5 text-xs font-semibold text-white/55 transition hover:bg-white/[0.07] hover:text-white"
            title="Reset this timer (R)"
          >
            <RotateCcw size={14} /> Reset
          </button>
        )}
      </div>

      {/* stopwatch laps */}
      {isStopwatch && draft.laps.length > 0 && (
        <div className="w-full max-w-xs rounded-xl border border-white/[0.08] bg-black/25 px-3 py-2 text-left backdrop-blur-md">
          <div className="max-h-24 space-y-1 overflow-y-auto">
            {[...draft.laps].reverse().map((lap) => (
              <div key={lap.n} className="flex items-center justify-between text-[11px] text-white/70">
                <span className="text-white/45">Lap {lap.n}</span>
                <span className="font-mono tabular-nums">+{formatStopwatch(lap.lapMs)}</span>
                <span className="font-mono tabular-nums text-white/90">{formatStopwatch(lap.totalMs)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {draft.status !== "running" && onOpenSession && (
        <button onClick={onOpenSession} className="inline-flex items-center gap-1.5 text-[11px] font-medium text-white/50 transition hover:text-white">
          <UserRound size={12} /> {draft.label.trim() ? `“${draft.label.trim()}”` : "Add a label, task or notes"}
        </button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ session panel */

function SessionPanel({ tasks, courses }: { tasks: Task[]; courses: Course[] }) {
  const timer = useFocusTimer();
  const { draft, updateMeta } = timer;
  const locked = draft.status === "running";
  const openTasks = tasks.filter((t) => !t.completed || t.id === draft.taskId);
  const subjects = Array.from(new Set([...courses.map((c) => c.name), ...courses.map((c) => c.code)].filter(Boolean)));
  const [tagText, setTagText] = useState(draft.tags.join(", "));
  useEffect(() => setTagText(draft.tags.join(", ")), [draft.tags]);

  const commitTags = (value: string) => {
    setTagText(value);
    const tags = value
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 12);
    updateMeta({ tags });
  };

  return (
    <div className="space-y-3.5 text-white">
      <div>
        <label className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45" htmlFor="focus-session-label">Session label</label>
        <input
          id="focus-session-label"
          value={draft.label}
          onChange={(e) => updateMeta({ label: e.target.value })}
          disabled={locked}
          maxLength={160}
          placeholder="What are you focusing on?"
          className="w-full rounded-xl border border-white/[0.12] bg-black/30 px-3 py-2 text-sm text-white placeholder:text-white/30 outline-none transition focus:border-white/35 disabled:opacity-55"
        />
      </div>
      <div>
        <label className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45" htmlFor="focus-session-task">Linked task</label>
        <select
          id="focus-session-task"
          value={draft.taskId === null ? "" : String(draft.taskId)}
          onChange={(e) => updateMeta({ taskId: e.target.value === "" ? null : Number(e.target.value) })}
          disabled={locked}
          className="w-full appearance-none rounded-xl border border-white/[0.12] bg-ink-900 px-3 py-2 text-sm text-white outline-none transition focus:border-white/35 disabled:opacity-55"
        >
          <option value="">No task</option>
          {openTasks.map((task) => (
            <option key={task.id} value={task.id}>
              {task.completed ? "✓ " : ""}{task.title}
            </option>
          ))}
        </select>
        <p className="mt-1 text-[10px] text-white/40">Tasks come from your Daily Planner. Finished sessions are grouped by task in History.</p>
      </div>
      <div>
        <label className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45" htmlFor="focus-session-subject">Subject</label>
        <input
          id="focus-session-subject"
          list="focus-subjects"
          value={draft.subject}
          onChange={(e) => updateMeta({ subject: e.target.value })}
          disabled={locked}
          maxLength={120}
          placeholder="e.g. Algorithms, History…"
          className="w-full rounded-xl border border-white/[0.12] bg-black/30 px-3 py-2 text-sm text-white placeholder:text-white/30 outline-none transition focus:border-white/35 disabled:opacity-55"
        />
        <datalist id="focus-subjects">
          {subjects.map((subject) => <option key={subject} value={subject} />)}
        </datalist>
      </div>
      <div>
        <label className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45" htmlFor="focus-session-tags">Tags</label>
        <input
          id="focus-session-tags"
          value={tagText}
          onChange={(e) => commitTags(e.target.value)}
          disabled={locked}
          placeholder="deep work, exam prep, reading"
          className="w-full rounded-xl border border-white/[0.12] bg-black/30 px-3 py-2 text-sm text-white placeholder:text-white/30 outline-none transition focus:border-white/35 disabled:opacity-55"
        />
        <p className="mt-1 text-[10px] text-white/40">Separate tags with commas. Up to 12 tags, 30 characters each.</p>
      </div>
      <div>
        <label className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45" htmlFor="focus-session-notes">Session notes</label>
        <textarea
          id="focus-session-notes"
          value={draft.notes}
          onChange={(e) => updateMeta({ notes: e.target.value })}
          disabled={locked}
          rows={3}
          maxLength={8000}
          placeholder="What do you want to finish? Any distractions to ignore?"
          className="w-full resize-y rounded-xl border border-white/[0.12] bg-black/30 px-3 py-2 text-sm text-white placeholder:text-white/30 outline-none transition focus:border-white/35 disabled:opacity-55"
        />
      </div>
      {locked && <p className="rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-[11px] text-white/55">Pause the timer to edit session details.</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ widgets */

function WidgetShell({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("h-full overflow-y-auto rounded-2xl border border-white/[0.08] bg-black/25 p-4 text-white backdrop-blur-md", className)}>{children}</div>;
}

function StatsWidget({ sessions, visual, dailyGoal, weeklyGoal }: { sessions: FocusSession[]; visual: VisualConfig; dailyGoal: number; weeklyGoal: number }) {
  const stats = useMemo(() => {
    const focus = sessions.filter((s) => s.session_type === "focus");
    const today = todayKey(new Date());
    const weekStartDate = new Date();
    weekStartDate.setDate(weekStartDate.getDate() - ((weekStartDate.getDay() + 6) % 7));
    const weekKey = todayKey(weekStartDate);
    const minutesToday = focus.filter((s) => localDayKey(s.started_at) === today).reduce((sum, s) => sum + s.actual_min, 0);
    const minutesWeek = focus.filter((s) => localDayKey(s.started_at) >= weekKey).reduce((sum, s) => sum + s.actual_min, 0);
    const days = new Set(focus.filter((s) => s.actual_min > 0).map((s) => localDayKey(s.started_at)));
    const avg = focus.length ? focus.reduce((sum, s) => sum + s.actual_min, 0) / focus.length : 0;
    return { minutesToday, minutesWeek, streak: currentStreak(days), sessionsTotal: focus.length, avg };
  }, [sessions]);

  const goalPct = Math.min(100, Math.round((stats.minutesToday / Math.max(1, dailyGoal)) * 100));
  const weekPct = Math.min(100, Math.round((stats.minutesWeek / Math.max(1, weeklyGoal)) * 100));

  return (
    <div className="flex h-full flex-col gap-3">
      <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/45"><Flame size={12} /> Today</p>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-2.5">
          <p className="text-[10px] uppercase tracking-wider text-white/45">Focused today</p>
          <p className="mt-0.5 text-xl font-bold tabular-nums">{Math.round(stats.minutesToday)}<span className="ml-1 text-xs font-medium text-white/50">min</span></p>
        </div>
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-2.5">
          <p className="text-[10px] uppercase tracking-wider text-white/45">Streak</p>
          <p className="mt-0.5 text-xl font-bold tabular-nums">{stats.streak}<span className="ml-1 text-xs font-medium text-white/50">{stats.streak === 1 ? "day" : "days"}</span></p>
        </div>
      </div>
      <div>
        <div className="mb-1 flex justify-between text-[11px] text-white/60"><span>Daily goal</span><span className="tabular-nums">{Math.round(stats.minutesToday)} / {dailyGoal} min</span></div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.1]"><div className="h-full rounded-full transition-all" style={{ width: `${goalPct}%`, background: visual.accent }} /></div>
      </div>
      <div>
        <div className="mb-1 flex justify-between text-[11px] text-white/60"><span>Weekly goal</span><span className="tabular-nums">{Math.round(stats.minutesWeek)} / {weeklyGoal} min</span></div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.1]"><div className="h-full rounded-full transition-all" style={{ width: `${weekPct}%`, background: "rgba(255,255,255,0.55)" }} /></div>
      </div>
      <p className="mt-auto text-[11px] text-white/45">{stats.sessionsTotal} focus {stats.sessionsTotal === 1 ? "session" : "sessions"} recorded · average {Math.round(stats.avg)} min</p>
    </div>
  );
}

const STATUS_TONE: Record<string, string> = {
  completed: "text-teal",
  interrupted: "text-amber",
  abandoned: "text-rose",
};

function SessionsWidget({ sessions }: { sessions: FocusSession[] }) {
  const today = todayKey(new Date());
  const todaySessions = sessions.filter((s) => localDayKey(s.started_at) === today).slice(0, 12);
  return (
    <div className="flex h-full flex-col gap-2">
      <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/45"><Clock3 size={12} /> Today&apos;s sessions</p>
      {todaySessions.length === 0 ? (
        <p className="rounded-xl border border-dashed border-white/[0.12] px-3 py-5 text-center text-[11px] text-white/45">Finished and stopped sessions appear here.</p>
      ) : (
        <div className="space-y-1.5">
          {todaySessions.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.05] bg-white/[0.03] px-2.5 py-1.5 text-[11px]">
              <span className="min-w-0 truncate text-white/80">{s.session_type === "break" ? <Coffee size={10} className="mr-1 inline" /> : null}{s.label}</span>
              <span className="shrink-0 text-white/45">{formatTime(s.started_at)}</span>
              <span className="shrink-0 font-semibold tabular-nums text-white/90">{s.actual_min}m</span>
              <span className={cn("shrink-0 capitalize", STATUS_TONE[s.status] ?? "text-white/50")}>{s.status}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AudioRows({ compact = false }: { compact?: boolean }) {
  const audio = useFocusAudio();
  return (
    <div className="flex h-full flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <button
          onClick={audio.toggleMute}
          className="rounded-lg border border-white/[0.1] bg-white/[0.05] p-1.5 text-white/75 transition hover:bg-white/[0.12] hover:text-white"
          aria-label={audio.muted ? "Unmute" : "Mute"}
        >
          {audio.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
        </button>
        <input
          type="range"
          min={0}
          max={100}
          value={audio.master}
          onChange={(e) => audio.setMaster(Number(e.target.value))}
          className="focus-range flex-1"
          style={{ ["--range-accent" as string]: "#ffb86b" }}
          aria-label="Master ambient volume"
        />
        <span className="w-8 text-right text-[10px] tabular-nums text-white/45">{audio.master}%</span>
      </div>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-0.5">
        {SOUNDS.map((sound) => {
          const on = audio.playing.includes(sound.id);
          return (
            <div key={sound.id} className="flex items-center gap-2">
              <button
                onClick={() => audio.toggleSound(sound.id)}
                aria-label={`${on ? "Stop" : "Play"} ${sound.name}`}
                aria-pressed={on}
                className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition", on ? "border-transparent text-ink-950" : "border-white/[0.12] bg-white/[0.04] text-white/60 hover:bg-white/[0.1] hover:text-white")}
                style={on ? { background: "#ffb86b" } : undefined}
              >
                {on ? <Pause size={12} /> : <Play size={12} />}
              </button>
              <span className={cn("w-[74px] shrink-0 truncate text-[11px] font-medium", on ? "text-white" : "text-white/60")}>{sound.name}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={audio.volumes[sound.id] ?? 0}
                onChange={(e) => audio.setVolume(sound.id, Number(e.target.value))}
                className="focus-range min-w-0 flex-1"
                style={{ ["--range-accent" as string]: "#ffb86b" }}
                aria-label={`${sound.name} volume`}
              />
              {!compact && <span className="w-7 text-right text-[10px] tabular-nums text-white/40">{audio.volumes[sound.id] ?? 0}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ widget canvas */

interface CanvasWidget {
  id: string;
  node: ReactNode;
}

function WidgetCanvas({
  layout,
  visual,
  arranging,
  widgets,
  onCommit,
}: {
  layout: LayoutId;
  visual: VisualConfig;
  arranging: boolean;
  widgets: CanvasWidget[];
  onCommit: (rects: Record<string, WidgetRect>) => void;
}) {
  const defaults = DEFAULT_WIDGET_RECTS[layout] ?? {};
  const storedKey = JSON.stringify(visual.widgets[layout] ?? {});
  const [rects, setRects] = useState<Record<string, WidgetRect>>(() => ({ ...defaults, ...(visual.widgets[layout] ?? {}) }));
  const rectsRef = useRef(rects);
  rectsRef.current = rects;
  const [drag, setDrag] = useState<{ id: string; mode: "move" | "resize"; startX: number; startY: number; rect: WidgetRect; stageW: number; stageH: number } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (dragRef.current) return;
    setRects({ ...defaults, ...(JSON.parse(storedKey) as Record<string, WidgetRect>) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storedKey, layout]);

  const onPointerDown = (event: React.PointerEvent, id: string, mode: "move" | "resize") => {
    if (!arranging) return;
    const stage = stageRef.current;
    if (!stage) return;
    event.preventDefault();
    event.stopPropagation();
    const box = stage.getBoundingClientRect();
    const rect = rectsRef.current[id] ?? { x: 4, y: 4, w: 40, h: 30 };
    try {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture is best effort */
    }
    setDrag({ id, mode, startX: event.clientX, startY: event.clientY, rect: { ...rect }, stageW: box.width || 1, stageH: box.height || 1 });
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = ((event.clientX - d.startX) / d.stageW) * 100;
    const dy = ((event.clientY - d.startY) / d.stageH) * 100;
    let next: WidgetRect;
    if (d.mode === "move") {
      next = {
        ...d.rect,
        x: Math.min(100 - d.rect.w, Math.max(0, d.rect.x + dx)),
        y: Math.min(100 - d.rect.h, Math.max(0, d.rect.y + dy)),
      };
    } else {
      next = {
        ...d.rect,
        w: Math.min(100 - d.rect.x, Math.max(18, d.rect.w + dx)),
        h: Math.min(100 - d.rect.y, Math.max(12, d.rect.h + dy)),
      };
    }
    setRects((prev) => ({ ...prev, [d.id]: next }));
  };

  const onPointerUp = () => {
    if (!dragRef.current) return;
    setDrag(null);
    onCommit(rectsRef.current);
  };

  return (
    <div ref={stageRef} className="relative h-full w-full" onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
      {widgets.map((widget) => {
        const rect = rects[widget.id] ?? defaults[widget.id] ?? { x: 4, y: 4, w: 40, h: 30 };
        return (
          <div
            key={widget.id}
            className={cn("absolute", arranging && "rounded-2xl ring-1 ring-white/25")}
            style={{ left: `${rect.x}%`, top: `${rect.y}%`, width: `${rect.w}%`, height: `${rect.h}%` }}
          >
            <div className={cn("h-full w-full overflow-hidden rounded-2xl", drag?.id === widget.id && "select-none")}>{widget.node}</div>
            {arranging && (
              <>
                <button
                  type="button"
                  onPointerDown={(e) => onPointerDown(e, widget.id, "move")}
                  className="absolute -top-2.5 left-1/2 flex h-6 w-12 -translate-x-1/2 cursor-grab touch-none items-center justify-center rounded-full border border-white/25 bg-ink-900 text-white/70 shadow-lg active:cursor-grabbing"
                  aria-label="Drag to move widget"
                  title="Drag to move"
                >
                  <GripHorizontal size={13} />
                </button>
                <div
                  onPointerDown={(e) => onPointerDown(e, widget.id, "resize")}
                  className="absolute -bottom-1.5 -right-1.5 h-5 w-5 cursor-nwse-resize touch-none rounded-md border border-white/30 bg-ink-700 shadow-lg"
                  role="button"
                  tabIndex={-1}
                  aria-label="Drag to resize widget"
                  title="Drag to resize"
                />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ page */

const SHORTCUTS: Array<[string, string]> = [
  ["Space", "Start, pause or resume the timer"],
  ["S", "Stop early and save (or finish a stopwatch session)"],
  ["R", "Reset the current timer"],
  ["L", "Record a stopwatch lap"],
  ["F", "Enter or leave focus mode (fullscreen)"],
  ["M", "Mute or unmute ambient audio"],
  ["1 – 4", "Switch timer type while idle"],
  ["?", "Show this shortcut list"],
];

export default function FocusWorkspace() {
  const { settings, saveSetting } = useWorkspace();
  const { toast } = useToast();
  const config = readFocusConfig(settings);
  const visual = config.visual;
  const timer = useFocusTimer();
  const audio = useFocusAudio();
  const sessions = useCollection<FocusSession>("focus-sessions");
  const tasks = useCollection<Task>("tasks");
  const courses = useCollection<Course>("courses");
  const isDesktop = useIsDesktop();

  const stageRef = useRef<HTMLDivElement>(null);
  const [immersive, setImmersive] = useState(false);
  const [arranging, setArranging] = useState(false);
  const [panel, setPanel] = useState<null | "session" | "environments" | "audio">(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [exitConfirm, setExitConfirm] = useState(false);

  // reload session history when the timer logs a new session
  const reloadSessions = sessions.reload;
  const firstLog = useRef(timer.logVersion);
  useEffect(() => {
    if (timer.logVersion === firstLog.current) return;
    firstLog.current = timer.logVersion;
    void reloadSessions();
  }, [timer.logVersion, reloadSessions]);

  // leave arrange mode when the layout changes
  useEffect(() => {
    setArranging(false);
  }, [visual.layout]);

  const saveVisual = useCallback(
    async (patch: Partial<VisualConfig>) => {
      try {
        await patchFocusConfig(saveSetting, settings, { visual: { ...visual, ...patch } });
      } catch (err) {
        toast(errorMessage(err), "error");
      }
    },
    [saveSetting, settings, toast, visual],
  );

  const applyBackground = useCallback(
    (background: VisualConfig["background"]) => {
      void saveVisual({ background, accent: bgAccent(background, visual.accent) });
    },
    [saveVisual, visual.accent],
  );

  const exitImmersive = useCallback(() => {
    setImmersive(false);
    if (typeof document !== "undefined" && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
  }, []);

  const toggleImmersive = useCallback(() => {
    if (immersive) {
      exitImmersive();
      return;
    }
    setImmersive(true);
    const node = stageRef.current;
    if (node && typeof node.requestFullscreen === "function" && !document.fullscreenElement) {
      void node.requestFullscreen().catch(() => undefined);
    }
  }, [exitImmersive, immersive]);

  // sync when the user leaves fullscreen with Esc or the browser control
  useEffect(() => {
    const handle = () => {
      if (!document.fullscreenElement) setImmersive(false);
    };
    document.addEventListener("fullscreenchange", handle);
    return () => document.removeEventListener("fullscreenchange", handle);
  }, []);

  // keyboard shortcuts
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key;
      const lower = key.toLowerCase();
      if (key === " ") {
        event.preventDefault();
        if (timer.draft.status === "running") timer.pause();
        else timer.start();
        return;
      }
      if (lower === "s") {
        if (timer.draft.status !== "idle") timer.stopEarly();
      } else if (lower === "r") {
        if (timer.draft.status !== "idle") timer.reset();
      } else if (lower === "l") {
        timer.lap();
      } else if (lower === "f") {
        toggleImmersive();
      } else if (lower === "m") {
        audio.toggleMute();
      } else if (KIND_KEYS[key]) {
        timer.setKind(KIND_KEYS[key]);
      } else if (key === "?") {
        setShortcutsOpen((v) => !v);
      } else if (key === "Escape") {
        if (panel) setPanel(null);
        else if (immersive && !document.fullscreenElement) exitImmersive();
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [audio, exitImmersive, immersive, panel, timer, toggleImmersive]);

  const timerNode = (
    <div className="flex h-full items-center justify-center p-4 sm:p-5">
      <TimerPanel visual={visual} compact onOpenSession={() => setPanel("session")} />
    </div>
  );
  const clockNode = (
    <div className="flex h-full items-center justify-center p-4">
      <ClockWidget visual={visual} />
    </div>
  );
  const statsNode = (
    <WidgetShell>
      <StatsWidget sessions={sessions.items} visual={visual} dailyGoal={config.goals.dailyMin} weeklyGoal={config.goals.weeklyMin} />
    </WidgetShell>
  );
  const sessionsNode = (
    <WidgetShell>
      <SessionsWidget sessions={sessions.items} />
    </WidgetShell>
  );
  const audioNode = (
    <WidgetShell>
      <p className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/45"><AudioLines size={12} /> Ambient audio</p>
      <div className="h-[calc(100%-24px)]"><AudioRows compact /></div>
    </WidgetShell>
  );

  const canvasLayout: LayoutId | null = visual.layout === "dashboard" || visual.layout === "ambient" ? visual.layout : null;
  const canvasWidgets: CanvasWidget[] =
    visual.layout === "dashboard"
      ? [
          { id: "timer", node: timerNode },
          { id: "clock", node: clockNode },
          { id: "stats", node: statsNode },
          { id: "sessions", node: sessionsNode },
          { id: "audio", node: audioNode },
        ]
      : visual.layout === "ambient"
        ? [
            { id: "timer", node: timerNode },
            { id: "clock", node: clockNode },
            { id: "audio", node: audioNode },
            { id: "sessions", node: sessionsNode },
          ]
        : [];

  const layoutName = visual.layout === "minimal" ? "Minimal" : visual.layout === "clock" ? "Clock + timer" : visual.layout === "dashboard" ? "Dashboard" : "Ambient";

  const commitWidgets = (rects: Record<string, WidgetRect>) => {
    if (!canvasLayout) return;
    void saveVisual({ widgets: { ...visual.widgets, [canvasLayout]: rects } });
  };

  return (
    <div>
      {!immersive && (
        <div className="mb-5">
          <h1 className="text-[26px] font-bold tracking-[-0.02em] text-ink-50 sm:text-[30px]"><DecodeText text="Focus Studio" /></h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-400">Enter a distraction-free environment. Choose a timer, shape the look, layer ambient sound and press start. Your session history and analytics live in their own section.</p>
          <FocusNav className="mt-4" />
        </div>
      )}
      <div
        ref={stageRef}
        className={cn(
          "relative isolate overflow-hidden bg-[#07080d] text-white transition-[border-radius] duration-300",
          immersive
            ? "fixed inset-0 z-[70] h-screen w-screen rounded-none"
            : "min-h-[580px] rounded-3xl border border-white/[0.08] shadow-[0_34px_90px_-46px_rgba(0,0,0,0.95)] lg:h-[700px] xl:h-[calc(100vh-250px)] xl:min-h-[660px] xl:max-h-[920px]",
        )}
      >
        <EnvironmentLayer visual={visual} />

        <div className="relative z-10 flex h-full min-h-0 flex-col">
          {/* top bar */}
          <div className="flex items-center justify-between gap-2 px-3.5 py-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/15 bg-black/30 backdrop-blur-md">
                <Timer size={13} style={{ color: visual.accent }} />
              </span>
              <span className="hidden text-[11px] font-bold uppercase tracking-[0.24em] text-white/70 sm:inline">Focus Studio</span>
              <span className="flex items-center gap-1.5 rounded-full border border-white/10 bg-black/30 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-white/60 backdrop-blur-md">
                <span
                  className={cn("h-1.5 w-1.5 rounded-full", timer.draft.status === "running" && "animate-pulse")}
                  style={{ background: timer.draft.status === "running" ? visual.accent : timer.draft.status === "paused" ? "#fbbf24" : "rgba(255,255,255,0.35)" }}
                />
                {timer.draft.status === "running" ? (timer.draft.kind === "break" ? "On break" : "Focusing") : timer.draft.status === "paused" ? "Paused" : "Ready"}
              </span>
              <span className="hidden truncate text-[11px] text-white/40 md:inline">{layoutName} · {audio.playing.length > 0 ? `${audio.playing.length} sound${audio.playing.length === 1 ? "" : "s"}` : "silent"}</span>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <StageButton label="Session" icon={<UserRound size={14} />} active={panel === "session"} onClick={() => setPanel(panel === "session" ? null : "session")} />
              <StageButton label="Environment" icon={<Palette size={14} />} active={panel === "environments"} onClick={() => setPanel(panel === "environments" ? null : "environments")} />
              <StageButton label="Audio" icon={<AudioLines size={14} />} active={panel === "audio"} onClick={() => setPanel(panel === "audio" ? null : "audio")} />
              {isDesktop && canvasLayout && (
                <StageButton label={arranging ? "Done" : "Arrange"} icon={arranging ? <Check size={14} /> : <LayoutGrid size={14} />} active={arranging} onClick={() => setArranging((v) => !v)} title="Move and resize widgets" />
              )}
              <StageButton label="Shortcuts" icon={<Keyboard size={14} />} iconOnly onClick={() => setShortcutsOpen(true)} />
              <StageButton label={immersive ? "Exit focus mode" : "Focus mode"} icon={immersive ? <Minimize2 size={14} /> : <Maximize2 size={14} />} active={immersive} onClick={toggleImmersive} />
            </div>
          </div>

          {/* main stage */}
          <div className="relative min-h-0 flex-1 px-3.5 pb-4 sm:px-5 sm:pb-5">
            {visual.layout === "minimal" && <div className="flex min-h-[440px] h-full items-center justify-center">{timerNode}</div>}

            {visual.layout === "clock" && (
              <div className="flex h-full min-h-[440px] flex-col items-center justify-center gap-5 overflow-y-auto py-2">
                <ClockWidget visual={visual} />
                <div className="w-full max-w-2xl">{timerNode}</div>
              </div>
            )}

            {canvasLayout && isDesktop && (
              <WidgetCanvas layout={canvasLayout} visual={visual} arranging={arranging} widgets={canvasWidgets} onCommit={commitWidgets} />
            )}

            {canvasLayout && !isDesktop && (
              <div className="flex flex-col gap-3 overflow-y-auto pb-2">
                {canvasWidgets.map((widget) => (
                  <div key={widget.id} className={cn(widget.id === "timer" && "min-h-[360px]")}>
                    {widget.node}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* side panel */}
        {panel && (
          <aside className="absolute right-3 top-[56px] z-30 max-h-[calc(100%-72px)] w-[min(92%,330px)] overflow-y-auto rounded-2xl border border-white/[0.1] bg-ink-950/95 p-4 text-white shadow-2xl backdrop-blur-xl animate-fade-in sm:right-4" aria-label={panel === "session" ? "Session details" : panel === "environments" ? "Quick environment picker" : "Quick audio mixer"}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/60">{panel === "session" ? "Session details" : panel === "environments" ? "Environment" : "Ambient audio"}</p>
              <button onClick={() => setPanel(null)} className="rounded-lg p-1 text-white/50 transition hover:bg-white/10 hover:text-white" aria-label="Close panel"><X size={15} /></button>
            </div>

            {panel === "session" && (
              <>
                <SessionPanel tasks={tasks.items} courses={courses.items} />
                <button onClick={() => setPanel(null)} className="mt-4 w-full rounded-xl px-4 py-2 text-xs font-bold text-ink-950" style={{ background: visual.accent }}>Done</button>
              </>
            )}

            {panel === "environments" && (
              <>
                <div className="grid grid-cols-2 gap-1.5">
                  {BG_GALLERY.map((bg) => {
                    const current = visual.background.type === "builtin" && visual.background.id === bg.id;
                    return (
                      <button
                        key={bg.id}
                        onClick={() => applyBackground({ type: "builtin", id: bg.id })}
                        className={cn("group overflow-hidden rounded-xl border text-left transition", current ? "border-white/60" : "border-white/[0.08] hover:border-white/30")}
                      >
                        <span className={cn("block h-12 w-full", bg.kind === "animated" ? bg.className : undefined)} style={bg.kind === "animated" ? undefined : { background: bg.css }} />
                        <span className="flex items-center justify-between gap-1 px-2 py-1.5 text-[11px] font-medium text-white/80">
                          <span className="truncate">{bg.name}</span>
                          {current && <Check size={12} style={{ color: visual.accent }} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <Link to="/app/focus/environments" onClick={() => setPanel(null)} className="text-[11px] font-semibold text-white/65 underline decoration-white/25 underline-offset-2 hover:text-white">Custom backgrounds, layouts & clock styles</Link>
                </div>
                <p className="mt-2 text-[10px] leading-relaxed text-white/40">Grid shows built-in scenes. Upload images or videos, or build gradients, on the Environments page.</p>
              </>
            )}

            {panel === "audio" && (
              <>
                <div className="h-[290px]"><AudioRows compact /></div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {BUILTIN_AUDIO_PRESETS.slice(0, 4).map((preset) => (
                    <button key={preset.id} onClick={() => audio.applyMix(preset.volumes)} className="rounded-full border border-white/[0.12] bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-white/75 transition hover:bg-white/[0.12] hover:text-white">
                      {preset.name}
                    </button>
                  ))}
                </div>
                <Link to="/app/focus/audio" onClick={() => setPanel(null)} className="mt-3 inline-block text-[11px] font-semibold text-white/65 underline decoration-white/25 underline-offset-2 hover:text-white">Open Audio Control Centre</Link>
              </>
            )}
          </aside>
        )}

        {/* immersive exit button (shown on top of everything) */}
        {immersive && (
          <button
            onClick={() => setExitConfirm(true)}
            className="absolute right-4 top-14 z-30 hidden items-center gap-1.5 rounded-full border border-white/15 bg-black/40 px-3 py-1.5 text-[11px] font-semibold text-white/75 backdrop-blur-md transition hover:bg-black/60 hover:text-white sm:inline-flex"
            title="Exit focus mode (F)"
          >
            <Minimize2 size={12} /> Exit focus mode
          </button>
        )}
      </div>

      {/* below-stage info */}
      {!immersive && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-500">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span><kbd className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-sans text-[10px] text-ink-300">Space</kbd> start / pause</span>
            <span><kbd className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-sans text-[10px] text-ink-300">S</kbd> stop &amp; save</span>
            <span><kbd className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-sans text-[10px] text-ink-300">F</kbd> focus mode</span>
            <span><kbd className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-sans text-[10px] text-ink-300">?</kbd> all shortcuts</span>
          </p>
          <Link to="/app/focus/history" className="font-semibold text-ink-300 underline decoration-white/15 underline-offset-2 transition hover:text-amber">Open History &amp; Analytics →</Link>
        </div>
      )}

      <Modal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} title="Keyboard shortcuts" subtitle="Shortcuts work when you are not typing in a field." size="md">
        <div className="grid gap-2 sm:grid-cols-2">
          {SHORTCUTS.map(([key, description]) => (
            <div key={key} className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
              <kbd className="min-w-[52px] rounded-lg border border-white/15 bg-white/[0.06] px-2 py-1 text-center font-sans text-[11px] font-bold text-ink-100">{key}</kbd>
              <span className="text-xs text-ink-300">{description}</span>
            </div>
          ))}
        </div>
        <p className="mt-4 text-[11px] leading-relaxed text-ink-500">
          On the dashboard and ambient layouts, press <span className="text-ink-300">Arrange</span> to drag widget headers and resize from the bottom-right corner. Positions are saved with your environment.
        </p>
      </Modal>

      <ConfirmDialog
        open={exitConfirm}
        title="Leave focus mode?"
        message={<>The timer keeps running in the background. You can return anytime.</>}
        confirmLabel="Exit focus mode"
        danger={false}
        onCancel={() => setExitConfirm(false)}
        onConfirm={() => {
          setExitConfirm(false);
          exitImmersive();
        }}
      />
    </div>
  );
}

function StageButton({
  label,
  icon,
  onClick,
  active = false,
  iconOnly = false,
  title,
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  active?: boolean;
  iconOnly?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      title={title ?? label}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold backdrop-blur-md transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40",
        active ? "border-white/40 bg-white/20 text-white" : "border-white/10 bg-black/30 text-white/70 hover:bg-black/50 hover:text-white",
      )}
    >
      {icon}
      <span className={iconOnly ? "sr-only" : "hidden sm:inline"}>{label}</span>
    </button>
  );
}
