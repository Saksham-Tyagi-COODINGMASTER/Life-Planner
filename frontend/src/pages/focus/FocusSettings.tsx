import { DecodeText } from "../../components/effects";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AudioLines,
  Bell,
  BellOff,
  Bookmark,
  Keyboard,
  Palette,
  RotateCcw,
  Settings2,
  Target,
  Timer,
} from "lucide-react";
import {
  FOCUS_SETTINGS_KEY,
  defaultFocusConfig,
  patchFocusConfig,
  readFocusConfig,
  type EndSound,
  type TimerSettings,
} from "../../lib/focus";
import { useWorkspace } from "../../state/WorkspaceContext";
import { cn, errorMessage } from "../../lib/format";
import { Button, Card, ConfirmDialog, Field, Input, Select, Toggle, useToast } from "../../components/ui";
import FocusNav, { FOCUS_ACCENT } from "../../components/focus/FocusNav";

const SHORTCUTS: Array<[string, string]> = [
  ["Space", "Start, pause or resume the timer"],
  ["S", "Stop early and save (or finish a stopwatch session)"],
  ["R", "Reset the current timer"],
  ["L", "Record a stopwatch lap"],
  ["F", "Enter or leave focus mode (fullscreen)"],
  ["M", "Mute or unmute ambient audio"],
  ["1 – 4", "Switch timer type while idle"],
  ["?", "Show the shortcut list in the workspace"],
];

const LINKS = [
  { to: "/app/focus/environments", label: "Environments", hint: "Backgrounds, clock styles, layout, saved environments", icon: Palette },
  { to: "/app/focus/audio", label: "Audio Control Centre", hint: "Ambient sounds, mixes and external music link", icon: AudioLines },
  { to: "/app/focus/presets", label: "Presets", hint: "Complete saved setups with timer, look and audio", icon: Bookmark },
];

type PermissionState = "unsupported" | "default" | "granted" | "denied";

function readPermission(): PermissionState {
  if (typeof Notification === "undefined") return "unsupported";
  return Notification.permission as PermissionState;
}

export default function FocusSettings() {
  const { settings, saveSetting } = useWorkspace();
  const { toast } = useToast();
  const config = readFocusConfig(settings);
  const committedKey = JSON.stringify({ timer: config.timer, goals: config.goals });

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [timer, setTimer] = useState<TimerSettings>(() => ({ ...config.timer }));
  const timerRef = useRef(timer);
  timerRef.current = timer;
  const [goals, setGoals] = useState(() => ({ ...config.goals }));
  const goalsRef = useRef(goals);
  goalsRef.current = goals;
  const [saving, setSaving] = useState<"timer" | "goals" | null>(null);
  const [permission, setPermission] = useState<PermissionState>(() => readPermission());
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  // Sync from settings when changed outside this page (preset applied, backup imported, reset).
  useEffect(() => {
    const latest = readFocusConfig(settingsRef.current);
    if (JSON.stringify({ timer: timerRef.current, goals: goalsRef.current }) === committedKey) return;
    setTimer({ ...latest.timer });
    timerRef.current = { ...latest.timer };
    setGoals({ ...latest.goals });
    goalsRef.current = { ...latest.goals };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [committedKey]);

  const saveTimer = useCallback(
    async (next: TimerSettings) => {
      setSaving("timer");
      try {
        await patchFocusConfig(saveSetting, settingsRef.current, { timer: next });
      } catch (err) {
        toast(errorMessage(err), "error");
      } finally {
        setSaving(null);
      }
    },
    [toast, saveSetting],
  );

  const updateTimer = (patch: Partial<TimerSettings>) => {
    const next = { ...timerRef.current, ...patch };
    timerRef.current = next;
    setTimer(next);
    void saveTimer(next);
  };

  const numberPatch = (key: "pomodoro" | "short" | "long" | "custom" | "cycles", raw: string, min: number, max: number) => {
    const parsed = Math.round(Number(raw));
    if (!Number.isFinite(parsed)) return;
    const value = Math.min(max, Math.max(min, parsed));
    updateTimer({ [key]: value } as Partial<TimerSettings>);
  };

  const saveGoals = useCallback(
    async (next: { dailyMin: number; weeklyMin: number }) => {
      setSaving("goals");
      try {
        await patchFocusConfig(saveSetting, settingsRef.current, { goals: next });
      } catch (err) {
        toast(errorMessage(err), "error");
      } finally {
        setSaving(null);
      }
    },
    [saveSetting, toast],
  );

  const updateGoal = (key: "dailyMin" | "weeklyMin", raw: string) => {
    const parsed = Math.round(Number(raw));
    if (!Number.isFinite(parsed)) return;
    const value = key === "dailyMin" ? Math.min(960, Math.max(15, parsed)) : Math.min(5000, Math.max(60, parsed));
    const next = { ...goalsRef.current, [key]: value };
    goalsRef.current = next;
    setGoals(next);
    void saveGoals(next);
  };

  const toggleNotifications = async (value: boolean) => {
    if (!value) {
      updateTimer({ notifications: false });
      return;
    }
    if (typeof Notification === "undefined") {
      toast("This browser does not support notifications. In-app alerts still work.", "info");
      setPermission("unsupported");
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setPermission(result as PermissionState);
      if (result === "granted") {
        updateTimer({ notifications: true });
        toast("Browser notifications enabled. A test alert will show when a session ends.");
      } else {
        toast("Notifications were not allowed. You can allow them in your browser settings.", "info");
      }
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const confirmReset = async () => {
    setResetting(true);
    try {
      await saveSetting(FOCUS_SETTINGS_KEY, defaultFocusConfig());
      toast("Focus Studio settings reset. Your session history was not changed.");
      setResetOpen(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setResetting(false);
    }
  };

  const permissionLabel: Record<PermissionState, string> = {
    unsupported: "Notifications are not supported in this browser.",
    default: "Permission not requested yet.",
    granted: "Allowed. Alerts show when a countdown session finishes.",
    denied: "Blocked in browser settings. In-app alerts still work.",
  };

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-[26px] font-bold tracking-[-0.02em] text-ink-50 sm:text-[30px]"><DecodeText text="Focus Studio Settings" /></h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-400">Defaults for new timer sessions, daily and weekly goals, alerts and keyboard shortcuts. Changes save automatically and apply immediately.</p>
      </div>
      <FocusNav className="mb-5" />

      <div className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
        <div className="space-y-5">
          {/* timer defaults */}
          <Card>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-200"><Timer size={15} style={{ color: FOCUS_ACCENT }} /> Timer defaults</h2>
                <p className="mt-0.5 text-[11px] text-ink-500">New timer sessions use these lengths. A running session keeps its own length until you reset it.</p>
              </div>
              <span className={cn("text-[10px] font-semibold uppercase tracking-wider", saving === "timer" ? "text-amber" : "text-ink-600")}>{saving === "timer" ? "Saving…" : "Auto-saved"}</span>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Pomodoro focus (min)" hint="1–180 minutes">
                <Input type="number" min={1} max={180} value={timer.pomodoro} onChange={(e) => numberPatch("pomodoro", e.target.value, 1, 180)} />
              </Field>
              <Field label="Short break (min)" hint="1–60 minutes">
                <Input type="number" min={1} max={60} value={timer.short} onChange={(e) => numberPatch("short", e.target.value, 1, 60)} />
              </Field>
              <Field label="Long break (min)" hint="1–120 minutes">
                <Input type="number" min={1} max={120} value={timer.long} onChange={(e) => numberPatch("long", e.target.value, 1, 120)} />
              </Field>
              <Field label="Custom focus (min)" hint="1–300 minutes">
                <Input type="number" min={1} max={300} value={timer.custom} onChange={(e) => numberPatch("custom", e.target.value, 1, 300)} />
              </Field>
              <Field label="Pomodoros before long break" hint="2–8 cycles">
                <Input type="number" min={2} max={8} value={timer.cycles} onChange={(e) => numberPatch("cycles", e.target.value, 2, 8)} />
              </Field>
              <Field label="End-of-session sound" hint="Plays when a countdown reaches zero.">
                <Select value={timer.sound} onChange={(e) => updateTimer({ sound: e.target.value as EndSound })}>
                  <option value="chime">Soft chime</option>
                  <option value="bell">Bell</option>
                  <option value="none">No sound</option>
                </Select>
              </Field>
            </div>

            <div className="mt-5 grid gap-3 border-t border-white/[0.06] pt-4 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3">
                <div>
                  <p className="text-[13px] font-medium text-ink-100">Auto-start breaks</p>
                  <p className="mt-0.5 text-[11px] leading-snug text-ink-500">Start the break timer as soon as a focus session completes.</p>
                </div>
                <Toggle checked={timer.autoStartBreaks} onChange={(v) => updateTimer({ autoStartBreaks: v })} />
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3">
                <div>
                  <p className="text-[13px] font-medium text-ink-100">Auto-start next focus</p>
                  <p className="mt-0.5 text-[11px] leading-snug text-ink-500">Start the next focus timer as soon as a break completes.</p>
                </div>
                <Toggle checked={timer.autoStartFocus} onChange={(v) => updateTimer({ autoStartFocus: v })} />
              </div>
            </div>
          </Card>

          {/* notifications */}
          <Card>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-200"><Bell size={15} style={{ color: FOCUS_ACCENT }} /> Browser notifications</h2>
            <p className="mt-0.5 text-[11px] leading-relaxed text-ink-500">Get a system alert when a countdown finishes, even while this tab is in the background. Timers always stay accurate without notifications; alerts are only a reminder.</p>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3">
              <div>
                <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink-100">
                  {timer.notifications && permission === "granted" ? <Bell size={14} className="text-teal" /> : <BellOff size={14} className="text-ink-400" />}
                  Allow focus notifications
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-ink-500">{permissionLabel[permission]}</p>
              </div>
              <Toggle checked={timer.notifications && permission === "granted"} onChange={(v) => void toggleNotifications(v)} />
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-ink-500">In-app alerts (a toast at the top corner) always appear when a session completes, even if browser notifications are off. Audio alerts use the end-of-session sound above and follow your system volume.</p>
          </Card>

          {/* goals */}
          <Card>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-200"><Target size={15} style={{ color: FOCUS_ACCENT }} /> Daily &amp; weekly goals</h2>
                <p className="mt-0.5 text-[11px] text-ink-500">Goals appear in the workspace stats widget and as progress bars in History &amp; Analytics. They do not change what is recorded.</p>
              </div>
              <span className={cn("text-[10px] font-semibold uppercase tracking-wider", saving === "goals" ? "text-amber" : "text-ink-600")}>{saving === "goals" ? "Saving…" : "Auto-saved"}</span>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Daily focus goal (minutes)" hint={`15–960 minutes · ${Math.floor(goals.dailyMin / 60)}h ${goals.dailyMin % 60}m`}>
                <Input type="number" min={15} max={960} step={5} value={goals.dailyMin} onChange={(e) => updateGoal("dailyMin", e.target.value)} />
              </Field>
              <Field label="Weekly focus goal (minutes)" hint={`60–5000 minutes · ${Math.floor(goals.weeklyMin / 60)}h ${goals.weeklyMin % 60}m`}>
                <Input type="number" min={60} max={5000} step={15} value={goals.weeklyMin} onChange={(e) => updateGoal("weeklyMin", e.target.value)} />
              </Field>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {[{ label: "Light · 60 / 300", dailyMin: 60, weeklyMin: 300 }, { label: "Balanced · 120 / 600", dailyMin: 120, weeklyMin: 600 }, { label: "Intense · 240 / 1200", dailyMin: 240, weeklyMin: 1200 }].map((preset) => {
                const active = goals.dailyMin === preset.dailyMin && goals.weeklyMin === preset.weeklyMin;
                return (
                  <button
                    key={preset.label}
                    onClick={() => {
                      const next = { dailyMin: preset.dailyMin, weeklyMin: preset.weeklyMin };
                      goalsRef.current = next;
                      setGoals(next);
                      void saveGoals(next);
                    }}
                    className={cn("rounded-full border px-3 py-1.5 text-[11px] font-semibold transition", active ? "border-white/40 bg-white/[0.1] text-ink-50" : "border-white/[0.08] bg-white/[0.02] text-ink-400 hover:border-white/25 hover:text-ink-100")}
                    aria-pressed={active}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          {/* shortcuts */}
          <Card>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-200"><Keyboard size={15} style={{ color: FOCUS_ACCENT }} /> Keyboard shortcuts</h2>
            <p className="mt-0.5 text-[11px] text-ink-500">They work on the Focus workspace when you are not typing in a field.</p>
            <div className="mt-3 space-y-1.5">
              {SHORTCUTS.map(([key, description]) => (
                <div key={key} className="flex items-center gap-3 rounded-lg border border-white/[0.05] bg-white/[0.02] px-3 py-2">
                  <kbd className="min-w-[52px] rounded-lg border border-white/15 bg-white/[0.06] px-2 py-1 text-center font-sans text-[11px] font-bold text-ink-100">{key}</kbd>
                  <span className="text-xs text-ink-300">{description}</span>
                </div>
              ))}
            </div>
          </Card>

          {/* links */}
          <Card>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-200"><Settings2 size={15} style={{ color: FOCUS_ACCENT }} /> Customize your studio</h2>
            <div className="mt-3 space-y-2">
              {LINKS.map((link) => (
                <Link key={link.to} to={link.to} className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3 transition hover:border-white/20 hover:bg-white/[0.05]">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: `${FOCUS_ACCENT}1c`, color: FOCUS_ACCENT }}><link.icon size={16} /></span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold text-ink-100">{link.label}</span>
                    <span className="block truncate text-[11px] text-ink-500">{link.hint}</span>
                  </span>
                </Link>
              ))}
            </div>
          </Card>

          {/* reset */}
          <Card>
            <h2 className="text-sm font-semibold text-ink-200">Reset Focus Studio</h2>
            <p className="mt-1 text-[11px] leading-relaxed text-ink-500">
              Restores the default timer lengths, midnight environment, empty audio mix, goals and clears custom environments, presets and audio mixes. Your recorded session history, tasks and the rest of your planner stay untouched.
            </p>
            <Button variant="secondary" size="sm" className="mt-3" icon={<RotateCcw size={14} />} onClick={() => setResetOpen(true)}>Reset Focus Studio settings…</Button>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={resetOpen}
        title="Reset Focus Studio settings?"
        message={<>This sets timer defaults, visual environment, goals, audio mix, custom environments, custom presets and audio presets back to their defaults. Focus session history is kept. This cannot be undone.</>}
        confirmLabel="Reset settings"
        busy={resetting}
        onCancel={() => setResetOpen(false)}
        onConfirm={() => void confirmReset()}
      />
    </div>
  );
}
