import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../lib/api";
import { idbGet, idbSet } from "../lib/idb";
import { playChime, readFocusConfig, type TimerSettings } from "../lib/focus";
import { useWorkspace } from "./WorkspaceContext";
import { useToast } from "../components/ui";
import { errorMessage } from "../lib/format";

export type TimerKind = "pomodoro" | "custom" | "stopwatch" | "break";
export type TimerStatus = "idle" | "running" | "paused";

export interface TimerLap {
  n: number;
  lapMs: number;
  totalMs: number;
}

export interface TimerMeta {
  label: string;
  taskId: number | null;
  subject: string;
  tags: string[];
  notes: string;
}

export interface TimerDraft extends TimerMeta {
  kind: TimerKind;
  breakKind: "short" | "long";
  /** Focus kind to return to after a break. */
  returnKind: "pomodoro" | "custom" | "stopwatch";
  status: TimerStatus;
  /** Countdown target in seconds. 0 for stopwatch. */
  plannedSec: number;
  /** Countdown: absolute end time (ms) while running. */
  endsAt: number | null;
  /** Countdown: remaining ms while idle or paused. */
  remainingMs: number;
  /** Stopwatch: elapsed ms accumulated before the current run. */
  elapsedMs: number;
  /** Stopwatch: absolute start of the current run (ms) while running. */
  runStartedAt: number | null;
  /** Session start (ms) for the current run. */
  startedAt: number | null;
  /** Completed pomodoros since the last long break. */
  cycle: number;
  laps: TimerLap[];
  savedAt: number;
}

export interface FocusTimerValue {
  draft: TimerDraft;
  ready: boolean;
  /** ms left for countdown timers (0 for stopwatch). */
  remainingMs: number;
  /** ms elapsed in the current session. */
  elapsedMs: number;
  /** 0..1 countdown progress. */
  progress: number;
  /** Increments whenever a session is written to the database. */
  logVersion: number;
  start: () => void;
  pause: () => void;
  reset: () => void;
  stopEarly: () => void;
  skip: () => void;
  lap: () => void;
  setKind: (kind: TimerKind) => void;
  setBreakKind: (kind: "short" | "long") => void;
  setCustomMinutes: (minutes: number) => void;
  updateMeta: (patch: Partial<TimerMeta>) => void;
  minutesFor: (kind: TimerKind, breakKind?: "short" | "long") => number;
}

const STORAGE_KEY = "focus-timer-v2";
const MIN_LOGGABLE_MS = 5000;
const INTERRUPTED_MS = 60000;
const DEFAULT_META: TimerMeta = { label: "Deep focus", taskId: null, subject: "", tags: [], notes: "" };

function minutesForKind(kind: TimerKind, breakKind: "short" | "long", timer: TimerSettings): number {
  if (kind === "pomodoro") return timer.pomodoro;
  if (kind === "custom") return timer.custom;
  if (kind === "break") return breakKind === "long" ? timer.long : timer.short;
  return 0;
}

function metaOf(draft: TimerDraft): TimerMeta {
  return { label: draft.label, taskId: draft.taskId, subject: draft.subject, tags: draft.tags, notes: draft.notes };
}

function makeIdle(
  kind: TimerKind,
  breakKind: "short" | "long",
  timer: TimerSettings,
  meta: TimerMeta,
  cycle: number,
  returnKind: "pomodoro" | "custom" | "stopwatch",
): TimerDraft {
  const minutes = minutesForKind(kind, breakKind, timer);
  const plannedSec = kind === "stopwatch" ? 0 : Math.max(1, minutes) * 60;
  return {
    kind,
    breakKind,
    returnKind,
    status: "idle",
    ...meta,
    plannedSec,
    endsAt: null,
    remainingMs: plannedSec * 1000,
    elapsedMs: 0,
    runStartedAt: null,
    startedAt: null,
    cycle,
    laps: [],
    savedAt: Date.now(),
  };
}

function initialDraft(): TimerDraft {
  return makeIdle("pomodoro", "short", { pomodoro: 25, short: 5, long: 15, custom: 45, cycles: 4, autoStartBreaks: false, autoStartFocus: false, sound: "chime", notifications: false }, DEFAULT_META, 0, "pomodoro");
}

/** Convert an idle draft into a running one at time `at`. */
function beginDraft(draft: TimerDraft, timer: TimerSettings, at: number): TimerDraft {
  if (draft.kind === "stopwatch") {
    return { ...draft, status: "running", startedAt: draft.startedAt ?? at, runStartedAt: at, elapsedMs: 0, laps: [], plannedSec: 0, remainingMs: 0, endsAt: null, savedAt: at };
  }
  const minutes = minutesForKind(draft.kind, draft.breakKind, timer);
  const plannedSec = Math.max(1, draft.plannedSec > 0 ? Math.round(draft.plannedSec) : minutes * 60);
  return {
    ...draft,
    status: "running",
    startedAt: draft.startedAt ?? at,
    plannedSec,
    remainingMs: plannedSec * 1000,
    endsAt: at + plannedSec * 1000,
    runStartedAt: null,
    elapsedMs: 0,
    savedAt: at,
  };
}

function nextAfterFocus(draft: TimerDraft, timer: TimerSettings, completed: boolean): TimerDraft {
  const isPomodoro = draft.kind === "pomodoro";
  const cycle = isPomodoro && completed ? draft.cycle + 1 : draft.cycle;
  const breakKind: "short" | "long" = isPomodoro && cycle > 0 && cycle % Math.max(2, timer.cycles) === 0 ? "long" : "short";
  const returnKind = draft.kind === "pomodoro" ? "pomodoro" : draft.kind === "custom" ? "custom" : draft.kind === "stopwatch" ? "stopwatch" : draft.returnKind;
  return makeIdle("break", breakKind, timer, metaOf(draft), cycle, returnKind);
}

function nextAfterBreak(draft: TimerDraft, timer: TimerSettings): TimerDraft {
  return makeIdle(draft.returnKind, draft.breakKind, timer, metaOf(draft), draft.cycle, draft.returnKind);
}

function stopwatchElapsed(draft: TimerDraft, at: number): number {
  return draft.elapsedMs + (draft.status === "running" && draft.runStartedAt ? Math.max(0, at - draft.runStartedAt) : 0);
}

function currentElapsedMs(draft: TimerDraft, at: number): number {
  if (draft.kind === "stopwatch") return stopwatchElapsed(draft, at);
  const remaining = draft.status === "running" ? Math.max(0, (draft.endsAt ?? at) - at) : draft.remainingMs;
  return Math.max(0, Math.min(draft.plannedSec * 1000, draft.plannedSec * 1000 - remaining));
}

function currentRemainingMs(draft: TimerDraft, at: number): number {
  if (draft.kind === "stopwatch") return 0;
  if (draft.status === "running") return Math.max(0, (draft.endsAt ?? at) - at);
  return Math.max(0, draft.remainingMs);
}

function isoNaive(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19);
}

function defaultFocusLabel(kind: TimerKind): string {
  if (kind === "pomodoro") return "Pomodoro";
  if (kind === "custom") return "Custom focus";
  if (kind === "stopwatch") return "Stopwatch session";
  return "Break";
}

function notifyDesktop(title: string, body: string, enabled: boolean): void {
  if (!enabled) return;
  try {
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      new Notification(title, { body });
    }
  } catch {
    /* some browsers block construction without a service worker */
  }
}

const FocusTimerContext = createContext<FocusTimerValue | null>(null);

/**
 * Timer engine for Focus Studio. It lives above the routes so a running timer
 * keeps counting while you visit other planner pages, and it stores only a
 * draft in IndexedDB. Countdown accuracy comes from an absolute end timestamp,
 * never from counting interval callbacks, so background tabs and refresh are safe.
 */
export function FocusTimerProvider({ children }: { children: ReactNode }) {
  const { settings } = useWorkspace();
  const { toast } = useToast();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const timerSettings = useCallback((): TimerSettings => readFocusConfig(settingsRef.current).timer, []);

  const [draft, setDraftState] = useState<TimerDraft>(initialDraft);
  const draftRef = useRef<TimerDraft>(draft);
  const [now, setNow] = useState(() => Date.now());
  const [ready, setReady] = useState(false);
  const [logVersion, setLogVersion] = useState(0);
  const finalizingRef = useRef(false);
  const configRef = useRef<{ key: string; ready: boolean }>({ key: "", ready: false });

  const apply = useCallback((next: TimerDraft) => {
    draftRef.current = next;
    setDraftState(next);
  }, []);

  // ---- hydrate from the IndexedDB draft (refresh-safe)
  useEffect(() => {
    let active = true;
    void (async () => {
      const stored = await idbGet<TimerDraft>(STORAGE_KEY);
      if (!active) return;
      const t = Date.now();
      let restored: TimerDraft | null = null;
      if (stored && typeof stored.plannedSec === "number" && typeof stored.kind === "string" && stored.status) {
        const kinds: TimerKind[] = ["pomodoro", "custom", "stopwatch", "break"];
        if (kinds.includes(stored.kind)) {
          const tags = Array.isArray(stored.tags) ? stored.tags.filter((x): x is string => typeof x === "string") : [];
          restored = {
            ...stored,
            label: typeof stored.label === "string" ? stored.label : DEFAULT_META.label,
            taskId: typeof stored.taskId === "number" ? stored.taskId : null,
            subject: typeof stored.subject === "string" ? stored.subject : "",
            tags,
            notes: typeof stored.notes === "string" ? stored.notes : "",
            laps: Array.isArray(stored.laps) ? stored.laps : [],
            returnKind: stored.returnKind ?? "pomodoro",
            breakKind: stored.breakKind === "long" ? "long" : "short",
            cycle: typeof stored.cycle === "number" ? stored.cycle : 0,
          };
        }
      }
      if (restored) {
        // A countdown that ran out while the app was closed is completed and saved now.
        if (restored.status === "running" && restored.kind !== "stopwatch" && restored.endsAt && restored.endsAt <= t) {
          apply(restored);
          setReady(true);
          setNow(t);
          void completeCountdown(restored);
          return;
        }
        apply(restored);
        setNow(t);
      }
      setReady(true);
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- persist draft to IndexedDB
  useEffect(() => {
    if (!ready) return;
    void idbSet(STORAGE_KEY, { ...draft, savedAt: Date.now() });
  }, [draft, ready]);

  // ---- keep an idle timer in step with timer settings (e.g. changing the pomodoro length)
  useEffect(() => {
    if (!ready) return;
    const timer = timerSettings();
    const key = JSON.stringify(timer);
    const previous = configRef.current;
    configRef.current = { key, ready: true };
    if (!previous.ready || previous.key === key) return;
    const d = draftRef.current;
    if (d.status !== "idle") return;
    const minutes = minutesForKind(d.kind, d.breakKind, timer);
    const plannedSec = d.kind === "stopwatch" ? 0 : Math.max(1, minutes) * 60;
    if (plannedSec !== d.plannedSec) {
      apply({ ...d, plannedSec, remainingMs: plannedSec * 1000, endsAt: null });
    }
  }, [settings, ready, apply, timerSettings]);

  // ---- logging
  const logSession = useCallback(
    async (d: TimerDraft, status: "completed" | "interrupted" | "abandoned", actualMs: number, endedMs: number) => {
      const timer = timerSettings();
      const isBreak = d.kind === "break";
      const startedMs = d.startedAt ?? Math.max(0, endedMs - actualMs);
      const payload = {
        mode: d.kind,
        session_type: isBreak ? "break" : "focus",
        label: isBreak ? (d.breakKind === "long" ? "Long break" : "Short break") : d.label.trim() || defaultFocusLabel(d.kind),
        planned_min: Math.round(d.plannedSec / 60),
        actual_min: Math.max(0.1, Math.round(actualMs / 600) / 10),
        started_at: isoNaive(Math.min(startedMs, endedMs)),
        ended_at: isoNaive(endedMs),
        status,
        completed: status === "completed",
        sound: timer.sound,
        task_id: isBreak ? null : d.taskId,
        subject: isBreak ? "" : d.subject.trim().slice(0, 120),
        notes: isBreak ? "" : d.notes.trim().slice(0, 8000),
        tags: isBreak ? [] : d.tags.slice(0, 12),
      };
      await api.post("/focus-sessions", payload);
      setLogVersion((v) => v + 1);
    },
    [timerSettings],
  );

  const completeCountdown = useCallback(
    async (d: TimerDraft) => {
      if (finalizingRef.current) return;
      finalizingRef.current = true;
      const timer = timerSettings();
      const endedMs = d.endsAt ?? Date.now();
      const isBreak = d.kind === "break";
      try {
        await logSession(d, "completed", d.plannedSec * 1000, endedMs);
        playChime(timer.sound);
      } catch (err) {
        toast(`Session finished, but saving it failed: ${errorMessage(err)}`, "error");
      }
      let next = isBreak ? nextAfterBreak(d, timer) : nextAfterFocus(d, timer, true);
      const autoStart = isBreak ? timer.autoStartFocus : timer.autoStartBreaks;
      if (autoStart) next = beginDraft(next, timer, Date.now());
      apply(next);
      setNow(Date.now());
      if (isBreak) {
        toast("Break finished. Ready for the next focus block?");
        notifyDesktop("Break finished", "Time to get back to focus.", timer.notifications);
      } else {
        const nextLabel = next.breakKind === "long" ? "Long break" : "Short break";
        toast(timer.autoStartBreaks ? `Focus session saved. ${nextLabel} started.` : `Focus session saved. ${nextLabel} is ready when you are.`);
        notifyDesktop("Focus session complete", `${d.label.trim() || defaultFocusLabel(d.kind)} saved. ${nextLabel} is ready.`, timer.notifications);
      }
      finalizingRef.current = false;
    },
    [apply, logSession, timerSettings, toast],
  );

  // ---- tick: only drives re-renders; elapsed time is always derived from timestamps
  useEffect(() => {
    if (draft.status !== "running") return;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      const d = draftRef.current;
      if (d.status === "running" && d.kind !== "stopwatch" && d.endsAt && t >= d.endsAt) {
        void completeCountdown(d);
      }
    };
    tick();
    const handle = window.setInterval(tick, 250);
    return () => window.clearInterval(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.status]);

  // ---- controls
  const start = useCallback(() => {
    const d = draftRef.current;
    if (d.status === "running") return;
    const timer = timerSettings();
    const t = Date.now();
    if (d.status === "idle") {
      apply(beginDraft(d, timer, t));
    } else if (d.kind === "stopwatch") {
      apply({ ...d, status: "running", runStartedAt: t, startedAt: d.startedAt ?? t, savedAt: t });
    } else {
      apply({ ...d, status: "running", endsAt: t + Math.max(0, d.remainingMs), startedAt: d.startedAt ?? t, savedAt: t });
    }
    setNow(t);
  }, [apply, timerSettings]);

  const pause = useCallback(() => {
    const d = draftRef.current;
    if (d.status !== "running") return;
    const t = Date.now();
    if (d.kind === "stopwatch") {
      apply({ ...d, status: "paused", elapsedMs: stopwatchElapsed(d, t), runStartedAt: null, savedAt: t });
    } else {
      apply({ ...d, status: "paused", remainingMs: Math.max(0, (d.endsAt ?? t) - t), endsAt: null, savedAt: t });
    }
    setNow(t);
  }, [apply]);

  const finishEarly = useCallback(
    async (mode: "stop" | "reset") => {
      const d = draftRef.current;
      const timer = timerSettings();
      const t = Date.now();
      const wasActive = d.status === "running" || d.status === "paused";
      const idle = makeIdle(d.kind, d.breakKind, timer, metaOf(d), d.cycle, d.returnKind);
      if (!wasActive) {
        if (mode === "reset") apply(idle);
        return;
      }
      const rawElapsed = currentElapsedMs(d, t);
      const cappedElapsed = d.kind === "stopwatch" ? rawElapsed : Math.min(rawElapsed, d.plannedSec * 1000);
      if (cappedElapsed >= MIN_LOGGABLE_MS) {
        let status: "completed" | "interrupted" | "abandoned";
        if (d.kind === "stopwatch" && mode === "stop") status = "completed";
        else if (mode === "reset" && d.kind !== "stopwatch") status = "abandoned";
        else if (d.kind === "break") status = cappedElapsed >= INTERRUPTED_MS ? "interrupted" : "abandoned";
        else status = cappedElapsed >= INTERRUPTED_MS ? "interrupted" : "abandoned";
        try {
          await logSession(d, status, cappedElapsed, Math.min(t, d.kind !== "stopwatch" && d.endsAt ? d.endsAt : t));
          if (d.kind !== "break" || status === "completed") {
            const minutes = Math.round(cappedElapsed / 600) / 10;
            const words = status === "completed" ? "finished and saved" : status === "interrupted" ? "stopped early and saved as interrupted" : "abandoned and saved as abandoned";
            toast(`${d.kind === "break" ? "Break" : "Session"} ${status === "abandoned" && mode === "reset" ? "reset and saved as abandoned" : words} · ${minutes} min`, "info");
          }
        } catch (err) {
          toast(errorMessage(err), "error");
        }
      } else if (mode === "stop") {
        toast("Stopped before 5 seconds. Nothing was logged.", "info");
      }
      apply(idle);
      setNow(t);
    },
    [apply, logSession, timerSettings, toast],
  );

  const stopEarly = useCallback(() => void finishEarly("stop"), [finishEarly]);
  const reset = useCallback(() => void finishEarly("reset"), [finishEarly]);

  const skip = useCallback(async () => {
    const d = draftRef.current;
    const timer = timerSettings();
    const t = Date.now();
    const wasActive = d.status === "running" || d.status === "paused";
    if (d.kind === "break") {
      let next = nextAfterBreak(d, timer);
      if (timer.autoStartFocus) next = beginDraft(next, timer, t);
      apply(next);
      setNow(t);
      return;
    }
    if (wasActive) {
      const elapsed = Math.min(currentElapsedMs(d, t), d.kind === "stopwatch" ? currentElapsedMs(d, t) : d.plannedSec * 1000);
      if (elapsed >= MIN_LOGGABLE_MS) {
        try {
          await logSession(d, elapsed >= INTERRUPTED_MS ? "interrupted" : "abandoned", elapsed, t);
          toast("Focus block skipped. Saved to history.", "info");
        } catch (err) {
          toast(errorMessage(err), "error");
        }
      }
    }
    let next = nextAfterFocus(d, timer, false);
    if (timer.autoStartBreaks) next = beginDraft(next, timer, t);
    apply(next);
    setNow(t);
  }, [apply, logSession, timerSettings, toast]);

  const lap = useCallback(() => {
    const d = draftRef.current;
    if (d.kind !== "stopwatch" || d.status !== "running") return;
    const total = stopwatchElapsed(d, Date.now());
    const previous = d.laps.length ? d.laps[d.laps.length - 1].totalMs : 0;
    apply({ ...d, laps: [...d.laps, { n: d.laps.length + 1, lapMs: total - previous, totalMs: total }], savedAt: Date.now() });
  }, [apply]);

  const setKind = useCallback(
    (kind: TimerKind) => {
      const d = draftRef.current;
      if (d.status !== "idle" || d.kind === kind) return;
      const timer = timerSettings();
      const returnKind = kind === "break" ? (d.kind === "break" ? d.returnKind : d.kind) : kind;
      apply(makeIdle(kind, d.breakKind, timer, metaOf(d), d.cycle, returnKind));
    },
    [apply, timerSettings],
  );

  const setBreakKind = useCallback(
    (kind: "short" | "long") => {
      const d = draftRef.current;
      if (d.status !== "idle" || d.kind !== "break" || d.breakKind === kind) return;
      apply(makeIdle("break", kind, timerSettings(), metaOf(d), d.cycle, d.returnKind));
    },
    [apply, timerSettings],
  );

  const setCustomMinutes = useCallback(
    (minutes: number) => {
      const d = draftRef.current;
      if (d.status !== "idle" || d.kind !== "custom") return;
      const clamped = Math.min(300, Math.max(1, Math.round(minutes || 1)));
      apply({ ...d, plannedSec: clamped * 60, remainingMs: clamped * 60 * 1000, savedAt: Date.now() });
    },
    [apply],
  );

  const updateMeta = useCallback(
    (patch: Partial<TimerMeta>) => {
      const d = draftRef.current;
      if (d.status === "running") return;
      apply({ ...d, ...patch, savedAt: Date.now() });
    },
    [apply],
  );

  const minutesFor = useCallback((kind: TimerKind, breakKind: "short" | "long" = "short") => minutesForKind(kind, breakKind, timerSettings()), [timerSettings]);

  // ---- derived values (always from timestamps while running)
  const reference = draft.status === "running" ? now : Date.now();
  const remainingMs = currentRemainingMs(draft, reference);
  const elapsedMs = currentElapsedMs(draft, reference);
  const progress = draft.kind !== "stopwatch" && draft.plannedSec > 0 ? Math.max(0, Math.min(1, 1 - remainingMs / (draft.plannedSec * 1000))) : 0;

  const value = useMemo<FocusTimerValue>(
    () => ({
      draft,
      ready,
      remainingMs,
      elapsedMs,
      progress,
      logVersion,
      start,
      pause,
      reset,
      stopEarly,
      skip,
      lap,
      setKind,
      setBreakKind,
      setCustomMinutes,
      updateMeta,
      minutesFor,
    }),
    [draft, ready, remainingMs, elapsedMs, progress, logVersion, start, pause, reset, stopEarly, skip, lap, setKind, setBreakKind, setCustomMinutes, updateMeta, minutesFor],
  );

  return <FocusTimerContext.Provider value={value}>{children}</FocusTimerContext.Provider>;
}

export function useFocusTimer(): FocusTimerValue {
  const ctx = useContext(FocusTimerContext);
  if (!ctx) throw new Error("useFocusTimer must be used inside FocusTimerProvider");
  return ctx;
}
