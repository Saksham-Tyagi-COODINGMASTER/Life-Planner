/**
 * Focus Studio configuration model.
 *
 * All Focus Studio preferences (visual environment, timer defaults, audio mix,
 * saved environments and presets) live in one versioned workspace setting,
 * `focus_studio`, stored in SQLite and carried by full backups. Session history
 * lives in the `focus_sessions` table. The browser keeps only the running timer
 * draft (IndexedDB) so a refresh does not interrupt an active session.
 */

export const FOCUS_SETTINGS_KEY = "focus_studio";
export const FOCUS_CONFIG_VERSION = 2;

export type ClockStyle = "digital" | "minimal" | "flip" | "analog" | "ring";
export type FontKey =
  | "mono"
  | "sans"
  | "serif"
  | "display"
  | "jetbrains"
  | "space"
  | "orbitron"
  | "rajdhani"
  | "bebas"
  | "sharetech"
  | "playfair"
  | "cinzel";
export type LayoutId = "minimal" | "clock" | "dashboard" | "ambient";
export type EndSound = "chime" | "bell" | "none";

export interface BackgroundConfig {
  type: "builtin" | "solid" | "gradient" | "image" | "video";
  /** Built-in gallery id when type is "builtin". */
  id?: string;
  /** Solid colour (#rrggbb). */
  color?: string;
  from?: string;
  to?: string;
  angle?: number;
  /** Media row id for uploaded image or video backgrounds. */
  mediaId?: number;
}

export interface WidgetRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface VisualConfig {
  background: BackgroundConfig;
  clockStyle: ClockStyle;
  fontFamily: FontKey;
  fontSize: number;
  blur: number;
  brightness: number;
  overlay: number;
  layout: LayoutId;
  /** Widget rectangles per layout, in percent of the stage. */
  widgets: Record<string, Record<string, WidgetRect>>;
  accent: string;
}

export interface TimerSettings {
  pomodoro: number;
  short: number;
  long: number;
  custom: number;
  cycles: number;
  autoStartBreaks: boolean;
  autoStartFocus: boolean;
  sound: EndSound;
  notifications: boolean;
}

export interface AudioPreset {
  id: string;
  name: string;
  volumes: Record<string, number>;
}

export interface AudioConfig {
  master: number;
  muted: boolean;
  /** Per-sound levels 0-100. A sound plays only when it is switched on. */
  volumes: Record<string, number>;
  presets: AudioPreset[];
}

export interface SavedEnvironment {
  id: string;
  name: string;
  visual: VisualConfig;
  createdAt: string;
}

export interface FocusPreset {
  id: string;
  name: string;
  builtin?: boolean;
  description?: string;
  timer: TimerSettings;
  visual: VisualConfig;
  audioVolumes: Record<string, number>;
}

export interface FocusConfig {
  version: number;
  visual: VisualConfig;
  timer: TimerSettings;
  goals: { dailyMin: number; weeklyMin: number };
  audio: AudioConfig;
  environments: SavedEnvironment[];
  presets: FocusPreset[];
  spotifyUrl: string;
}

/* ------------------------------------------------------------------ backgrounds */

export interface BuiltinBackground {
  id: string;
  name: string;
  kind: "gradient" | "solid" | "animated";
  accent: string;
  description: string;
  /** CSS background for gradient/solid entries. */
  css?: string;
  /** CSS class for animated entries (defined in index.css). */
  className?: string;
}

export const BG_GALLERY: BuiltinBackground[] = [
  {
    id: "midnight",
    name: "Midnight",
    kind: "gradient",
    accent: "#c3cad8",
    description: "Quiet near-black with a soft slate glow.",
    css: "linear-gradient(160deg, #0a0c12 0%, #141a28 55%, #1f2740 100%)",
  },
  {
    id: "aurora",
    name: "Aurora",
    kind: "gradient",
    accent: "#9a8dff",
    description: "Violet and teal ribbons over deep charcoal.",
    css: "linear-gradient(135deg, #0b0d16 0%, #3a2f7a 38%, #14706f 78%, #0b0d12 100%)",
  },
  {
    id: "ember",
    name: "Ember",
    kind: "gradient",
    accent: "#ffb86b",
    description: "Warm amber and rose for late-night work.",
    css: "linear-gradient(140deg, #120c0a 0%, #5a2a1c 45%, #8a3b46 78%, #120c0a 100%)",
  },
  {
    id: "ocean",
    name: "Ocean",
    kind: "gradient",
    accent: "#7dd3fc",
    description: "Cool blue depth with a cyan horizon.",
    css: "linear-gradient(150deg, #060b14 0%, #123a63 50%, #1f7a8c 85%, #060b14 100%)",
  },
  {
    id: "forest",
    name: "Forest",
    kind: "gradient",
    accent: "#5eead4",
    description: "Deep pine greens and a soft moss light.",
    css: "linear-gradient(155deg, #08110d 0%, #123a2c 50%, #2f6b3a 85%, #08110d 100%)",
  },
  {
    id: "dusk",
    name: "Rose Dusk",
    kind: "gradient",
    accent: "#f9a8d4",
    description: "Muted plum and dusty rose.",
    css: "linear-gradient(150deg, #0e0a12 0%, #3d2140 48%, #7c3f5c 82%, #0e0a12 100%)",
  },
  {
    id: "lavender",
    name: "Lavender Haze",
    kind: "gradient",
    accent: "#c4b5fd",
    description: "Soft lilac haze on dark indigo.",
    css: "linear-gradient(145deg, #0c0b16 0%, #2e2a5c 48%, #5b4b8a 82%, #0c0b16 100%)",
  },
  {
    id: "graphite",
    name: "Graphite",
    kind: "gradient",
    accent: "#e2e8f0",
    description: "Neutral studio grey, low and even.",
    css: "linear-gradient(160deg, #0b0c0f 0%, #1c1f26 55%, #2b303b 100%)",
  },
  {
    id: "moss",
    name: "Moss",
    kind: "gradient",
    accent: "#bef264",
    description: "Olive greens with a hint of chartreuse.",
    css: "linear-gradient(150deg, #0b0f0a 0%, #27351f 52%, #4a5a2c 85%, #0b0f0a 100%)",
  },
  {
    id: "void",
    name: "Pure Black",
    kind: "solid",
    accent: "#e5e7eb",
    description: "Nothing but the timer. OLED friendly.",
    css: "#050506",
  },
  {
    id: "anim-aurora",
    name: "Aurora Flow",
    kind: "animated",
    accent: "#9a8dff",
    description: "Slow drifting violet and teal light.",
    className: "focus-bg-aurora",
  },
  {
    id: "anim-lights",
    name: "Northern Lights",
    kind: "animated",
    accent: "#5eead4",
    description: "Three coloured light sources moving behind the clock.",
    className: "focus-bg-lights",
  },
  {
    id: "anim-ember",
    name: "Ember Pulse",
    kind: "animated",
    accent: "#ffb86b",
    description: "A warm breathing glow.",
    className: "focus-bg-ember",
  },
  {
    id: "anim-current",
    name: "Deep Current",
    kind: "animated",
    accent: "#7dd3fc",
    description: "A slow rotating colour current.",
    className: "focus-bg-current",
  },
  {
    id: "anim-stars",
    name: "Starfield",
    kind: "animated",
    accent: "#c7d2fe",
    description: "Tiny drifting stars on a night sky.",
    className: "focus-bg-stars",
  },
];

export const BG_BY_ID: Record<string, BuiltinBackground> = Object.fromEntries(BG_GALLERY.map((bg) => [bg.id, bg]));

export const CLOCK_STYLES: Array<{ id: ClockStyle; name: string; description: string }> = [
  { id: "digital", name: "Digital", description: "Clean tabular digits." },
  { id: "minimal", name: "Minimal type", description: "Light, wide typography." },
  { id: "flip", name: "Flip clock", description: "Split-flap style tiles." },
  { id: "analog", name: "Analog", description: "Classic dial with hands." },
  { id: "ring", name: "Circular", description: "Progress ring around the time." },
];

export interface FontOption {
  id: FontKey;
  name: string;
  /** CSS font-family stack applied to the clock and timer. */
  stack: string;
  /** "bundled" fonts ship with the app (work offline); "system" fonts come from the device. */
  group: "bundled" | "system";
  note: string;
}

export const FONT_OPTIONS: FontOption[] = [
  // Bundled with the app as local font files (latin subset), so they work offline.
  { id: "orbitron", name: "Orbitron", stack: '"Orbitron", "Space Grotesk", system-ui, sans-serif', group: "bundled", note: "Futuristic, wide and geometric" },
  { id: "rajdhani", name: "Rajdhani", stack: '"Rajdhani", "Barlow Condensed", "Arial Narrow", sans-serif', group: "bundled", note: "Sporty condensed digits" },
  { id: "space", name: "Space Grotesk", stack: '"Space Grotesk", "Inter", "Segoe UI", system-ui, sans-serif', group: "bundled", note: "Modern geometric sans" },
  { id: "jetbrains", name: "JetBrains Mono", stack: '"JetBrains Mono", ui-monospace, "Cascadia Mono", Consolas, monospace', group: "bundled", note: "Clean coding monospace" },
  { id: "sharetech", name: "Share Tech Mono", stack: '"Share Tech Mono", ui-monospace, Menlo, Consolas, monospace', group: "bundled", note: "Terminal and LCD look" },
  { id: "bebas", name: "Bebas Neue", stack: '"Bebas Neue", "Arial Narrow", Impact, sans-serif', group: "bundled", note: "Tall poster-style display" },
  { id: "playfair", name: "Playfair Display", stack: '"Playfair Display", Georgia, "Times New Roman", serif', group: "bundled", note: "High-contrast editorial serif" },
  { id: "cinzel", name: "Cinzel", stack: '"Cinzel", "Trajan Pro", Georgia, serif', group: "bundled", note: "Classical carved capitals" },
  // Always available from the operating system, no download.
  { id: "mono", name: "System Mono", stack: 'ui-monospace, "SFMono-Regular", "Cascadia Mono", Menlo, Consolas, monospace', group: "system", note: "Device monospace font" },
  { id: "sans", name: "System Sans", stack: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif', group: "system", note: "Device sans-serif font" },
  { id: "serif", name: "System Serif", stack: 'Georgia, "Iowan Old Style", "Times New Roman", serif', group: "system", note: "Device serif font" },
  { id: "display", name: "System Display", stack: '"Trebuchet MS", "Avenir Next", "Segoe UI", sans-serif', group: "system", note: "Device display sans" },
];

export const FONT_STACK: Record<FontKey, string> = Object.fromEntries(FONT_OPTIONS.map((f) => [f.id, f.stack])) as Record<FontKey, string>;
const FONT_IDS = FONT_OPTIONS.map((f) => f.id);

export const LAYOUTS: Array<{ id: LayoutId; name: string; description: string }> = [
  { id: "minimal", name: "Minimal", description: "Timer only. Nothing else on screen." },
  { id: "clock", name: "Clock + timer", description: "A large clock above the timer." },
  { id: "dashboard", name: "Productivity dashboard", description: "Timer, clock, today's stats and audio." },
  { id: "ambient", name: "Ambient workspace", description: "Timer, clock, audio mixer and session notes." },
];

/* ------------------------------------------------------------------ audio */

export interface SoundDef {
  id: string;
  name: string;
  description: string;
}

export const SOUNDS: SoundDef[] = [
  { id: "rain", name: "Rain", description: "Steady rainfall on a window." },
  { id: "thunder", name: "Thunder", description: "Distant rolling thunder." },
  { id: "fireplace", name: "Fireplace", description: "Low fire with soft crackles." },
  { id: "forest", name: "Forest", description: "Leaves in the breeze and birds." },
  { id: "ocean", name: "Ocean", description: "Slow waves on a shore." },
  { id: "cafe", name: "Café", description: "Warm room murmur and cups." },
  { id: "white", name: "White noise", description: "Even broadband hiss." },
  { id: "brown", name: "Brown noise", description: "Deep, soft rumble." },
];

export const SOUND_IDS = SOUNDS.map((s) => s.id);

export const BUILTIN_AUDIO_PRESETS: Array<{ id: string; name: string; volumes: Record<string, number> }> = [
  { id: "builtin-rainstorm", name: "Rainstorm", volumes: { rain: 72, thunder: 42 } },
  { id: "builtin-cabin", name: "Cabin evening", volumes: { fireplace: 68, forest: 28 } },
  { id: "builtin-seaside", name: "Seaside", volumes: { ocean: 70, forest: 18 } },
  { id: "builtin-cafe", name: "Café morning", volumes: { cafe: 60, rain: 28 } },
  { id: "builtin-white", name: "Deep white", volumes: { white: 34 } },
  { id: "builtin-brown", name: "Brown focus", volumes: { brown: 56 } },
];

const EMPTY_VOLUMES: Record<string, number> = Object.fromEntries(SOUND_IDS.map((id) => [id, 0]));

/* ------------------------------------------------------------------ defaults */

export const DEFAULT_WIDGET_RECTS: Record<string, Record<string, WidgetRect>> = {
  dashboard: {
    timer: { x: 3, y: 5, w: 55, h: 62 },
    clock: { x: 61, y: 5, w: 36, h: 26 },
    stats: { x: 61, y: 34, w: 36, h: 33 },
    sessions: { x: 3, y: 70, w: 55, h: 26 },
    audio: { x: 61, y: 70, w: 36, h: 26 },
  },
  ambient: {
    timer: { x: 3, y: 6, w: 52, h: 64 },
    clock: { x: 58, y: 6, w: 39, h: 25 },
    audio: { x: 58, y: 34, w: 39, h: 36 },
    session: { x: 3, y: 73, w: 52, h: 23 },
  },
};

export const DEFAULT_VISUAL: VisualConfig = {
  background: { type: "builtin", id: "midnight" },
  clockStyle: "minimal",
  fontFamily: "mono",
  fontSize: 84,
  blur: 0,
  brightness: 100,
  overlay: 30,
  layout: "clock",
  widgets: DEFAULT_WIDGET_RECTS,
  accent: "#9a8dff",
};

export const DEFAULT_TIMER: TimerSettings = {
  pomodoro: 25,
  short: 5,
  long: 15,
  custom: 45,
  cycles: 4,
  autoStartBreaks: false,
  autoStartFocus: false,
  sound: "chime",
  notifications: false,
};

export const DEFAULT_AUDIO: AudioConfig = {
  master: 70,
  muted: false,
  volumes: { ...EMPTY_VOLUMES },
  presets: [],
};

export const DEFAULT_GOALS = { dailyMin: 120, weeklyMin: 600 };

export function defaultFocusConfig(): FocusConfig {
  return {
    version: FOCUS_CONFIG_VERSION,
    visual: cloneVisual(DEFAULT_VISUAL),
    timer: { ...DEFAULT_TIMER },
    goals: { ...DEFAULT_GOALS },
    audio: { ...DEFAULT_AUDIO, volumes: { ...EMPTY_VOLUMES }, presets: [] },
    environments: [],
    presets: [],
    spotifyUrl: "",
  };
}

export function cloneVisual(visual: VisualConfig): VisualConfig {
  return JSON.parse(JSON.stringify(visual)) as VisualConfig;
}

export function bgAccent(background: BackgroundConfig, fallback = "#9a8dff"): string {
  if (background.type === "builtin" && background.id) return BG_BY_ID[background.id]?.accent ?? fallback;
  return fallback;
}

export function backgroundLabel(background: BackgroundConfig): string {
  if (background.type === "builtin") return BG_BY_ID[background.id ?? ""]?.name ?? "Custom";
  if (background.type === "solid") return "Solid colour";
  if (background.type === "gradient") return "Custom gradient";
  if (background.type === "image") return "Uploaded image";
  return "Uploaded video";
}

/* ------------------------------------------------------------------ presets */

function preset(id: string, name: string, description: string, patch: Partial<TimerSettings>, visual: Partial<VisualConfig>, audioVolumes: Record<string, number>): FocusPreset {
  return {
    id,
    name,
    description,
    builtin: true,
    timer: { ...DEFAULT_TIMER, ...patch },
    visual: { ...cloneVisual(DEFAULT_VISUAL), ...visual, background: visual.background ?? { type: "builtin", id: "midnight" } },
    audioVolumes,
  };
}

export const BUILTIN_PRESETS: FocusPreset[] = [
  preset(
    "builtin-deep-work",
    "Deep Work",
    "50 minute focus blocks, long breaks, minimal typography on Midnight.",
    { pomodoro: 50, short: 10, long: 25, custom: 50, cycles: 3, autoStartBreaks: true, autoStartFocus: false, sound: "chime" },
    { background: { type: "builtin", id: "midnight" }, clockStyle: "minimal", layout: "minimal", accent: "#9a8dff", overlay: 35, fontFamily: "sans", fontSize: 96 },
    { rain: 55, brown: 30 },
  ),
  preset(
    "builtin-quick-sprint",
    "Quick Sprint",
    "15 minute sprints with short 3 minute breaks on Ember.",
    { pomodoro: 15, short: 3, long: 12, custom: 20, cycles: 4, autoStartBreaks: false, autoStartFocus: false, sound: "bell" },
    { background: { type: "builtin", id: "ember" }, clockStyle: "digital", layout: "clock", accent: "#ffb86b", overlay: 25, fontFamily: "mono", fontSize: 80 },
    { cafe: 45 },
  ),
  preset(
    "builtin-study",
    "Study Session",
    "Clock, timer and a quiet forest with a 30 minute custom block.",
    { pomodoro: 30, short: 6, long: 20, custom: 45, cycles: 4, autoStartBreaks: false, autoStartFocus: false, sound: "chime" },
    { background: { type: "builtin", id: "forest" }, clockStyle: "flip", layout: "clock", accent: "#5eead4", overlay: 30, fontFamily: "mono", fontSize: 78 },
    { forest: 50, rain: 25 },
  ),
  preset(
    "builtin-flow",
    "Creative Flow",
    "Ambient workspace with the audio mixer and an ocean backdrop.",
    { pomodoro: 45, short: 8, long: 20, custom: 60, cycles: 3, autoStartBreaks: true, autoStartFocus: false, sound: "chime" },
    { background: { type: "builtin", id: "anim-aurora" }, clockStyle: "ring", layout: "ambient", accent: "#7dd3fc", overlay: 30, fontFamily: "sans", fontSize: 76 },
    { ocean: 55, forest: 20 },
  ),
  preset(
    "builtin-dashboard",
    "Command Centre",
    "Dashboard layout with stats, clock, audio and sessions on Graphite.",
    { pomodoro: 25, short: 5, long: 15, custom: 40, cycles: 4, autoStartBreaks: false, autoStartFocus: false, sound: "chime" },
    { background: { type: "builtin", id: "graphite" }, clockStyle: "analog", layout: "dashboard", accent: "#e2e8f0", overlay: 25, fontFamily: "mono", fontSize: 76 },
    { brown: 35 },
  ),
];

/* ------------------------------------------------------------------ normalise */

function num(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function str(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function normalizeBackground(raw: unknown): BackgroundConfig {
  const bg = (raw && typeof raw === "object" ? raw : {}) as Partial<BackgroundConfig>;
  const allowed: BackgroundConfig["type"][] = ["builtin", "solid", "gradient", "image", "video"];
  const type = allowed.includes(bg.type as BackgroundConfig["type"]) ? (bg.type as BackgroundConfig["type"]) : "builtin";
  if (type === "builtin") {
    const id = typeof bg.id === "string" && BG_BY_ID[bg.id] ? bg.id : "midnight";
    return { type, id };
  }
  if (type === "solid") return { type, color: /^#[0-9a-fA-F]{6}$/.test(bg.color ?? "") ? bg.color : "#0b0d12" };
  if (type === "gradient") {
    return {
      type,
      from: /^#[0-9a-fA-F]{6}$/.test(bg.from ?? "") ? bg.from : "#0b0d12",
      to: /^#[0-9a-fA-F]{6}$/.test(bg.to ?? "") ? bg.to : "#1f2740",
      angle: num(bg.angle, 145, 0, 360),
    };
  }
  return { type, mediaId: typeof bg.mediaId === "number" ? bg.mediaId : undefined };
}

function normalizeVisual(raw: unknown): VisualConfig {
  const v = (raw && typeof raw === "object" ? raw : {}) as Partial<VisualConfig>;
  const styles: ClockStyle[] = ["digital", "minimal", "flip", "analog", "ring"];
  const fonts: FontKey[] = FONT_IDS;
  const layouts: LayoutId[] = ["minimal", "clock", "dashboard", "ambient"];
  const bg = normalizeBackground(v.background);
  const defaultAccent = bgAccent(bg, "#9a8dff");
  const widgets: Record<string, Record<string, WidgetRect>> = JSON.parse(JSON.stringify(DEFAULT_WIDGET_RECTS)) as Record<string, Record<string, WidgetRect>>;
  if (v.widgets && typeof v.widgets === "object") {
    for (const [layout, rects] of Object.entries(v.widgets)) {
      if (!widgets[layout] || !rects || typeof rects !== "object") continue;
      for (const [widgetId, rect] of Object.entries(rects)) {
        if (!widgets[layout][widgetId] || !rect || typeof rect !== "object") continue;
        widgets[layout][widgetId] = {
          x: num(rect.x, widgets[layout][widgetId].x, 0, 99),
          y: num(rect.y, widgets[layout][widgetId].y, 0, 99),
          w: num(rect.w, widgets[layout][widgetId].w, 10, 100),
          h: num(rect.h, widgets[layout][widgetId].h, 8, 100),
        };
      }
    }
  }
  return {
    background: bg,
    clockStyle: styles.includes(v.clockStyle as ClockStyle) ? (v.clockStyle as ClockStyle) : "minimal",
    fontFamily: fonts.includes(v.fontFamily as FontKey) ? (v.fontFamily as FontKey) : "mono",
    fontSize: num(v.fontSize, 84, 36, 160),
    blur: num(v.blur, 0, 0, 40),
    brightness: num(v.brightness, 100, 30, 150),
    overlay: num(v.overlay, 30, 0, 90),
    layout: layouts.includes(v.layout as LayoutId) ? (v.layout as LayoutId) : "clock",
    widgets,
    accent: textColor(v.accent) ?? defaultAccent,
  };
}

function textColor(value: unknown): string | null {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : null;
}

function normalizeTimer(raw: unknown): TimerSettings {
  const t = (raw && typeof raw === "object" ? raw : {}) as Partial<TimerSettings>;
  const sounds: EndSound[] = ["chime", "bell", "none"];
  return {
    pomodoro: Math.round(num(t.pomodoro, DEFAULT_TIMER.pomodoro, 1, 180)),
    short: Math.round(num(t.short, DEFAULT_TIMER.short, 1, 60)),
    long: Math.round(num(t.long, DEFAULT_TIMER.long, 1, 120)),
    custom: Math.round(num(t.custom, DEFAULT_TIMER.custom, 1, 300)),
    cycles: Math.round(num(t.cycles, DEFAULT_TIMER.cycles, 2, 8)),
    autoStartBreaks: bool(t.autoStartBreaks, false),
    autoStartFocus: bool(t.autoStartFocus, false),
    sound: sounds.includes(t.sound as EndSound) ? (t.sound as EndSound) : "chime",
    notifications: bool(t.notifications, false),
  };
}

function normalizeVolumes(raw: unknown): Record<string, number> {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: Record<string, number> = { ...EMPTY_VOLUMES };
  for (const id of SOUND_IDS) out[id] = Math.round(num(src[id], 0, 0, 100));
  return out;
}

function normalizeAudio(raw: unknown): AudioConfig {
  const a = (raw && typeof raw === "object" ? raw : {}) as Partial<AudioConfig>;
  const presets: AudioPreset[] = [];
  if (Array.isArray(a.presets)) {
    for (const p of a.presets) {
      if (p && typeof p === "object" && typeof p.name === "string" && p.name.trim()) {
        presets.push({
          id: str(p.id, `audio-${Math.random().toString(36).slice(2, 9)}`),
          name: p.name.trim().slice(0, 60),
          volumes: normalizeVolumes(p.volumes),
        });
      }
    }
  }
  return {
    master: Math.round(num(a.master, 70, 0, 100)),
    muted: bool(a.muted, false),
    volumes: normalizeVolumes(a.volumes),
    presets,
  };
}

export function normalizeFocusConfig(raw: unknown, legacyFocus?: unknown): FocusConfig {
  const base = defaultFocusConfig();
  if (!raw || typeof raw !== "object") {
    // Migrate old Focus settings { pomodoro, short, long, custom, sound, bg }.
    const legacy = (legacyFocus && typeof legacyFocus === "object" ? legacyFocus : null) as Record<string, unknown> | null;
    if (legacy) {
      const legacyBg: Record<string, string> = { aurora: "aurora", ember: "ember", ocean: "ocean", forest: "forest", midnight: "midnight" };
      const timer = normalizeTimer({ ...legacy, notifications: false });
      const bgId = typeof legacy.bg === "string" && legacyBg[legacy.bg] ? legacyBg[legacy.bg] : "midnight";
      return { ...base, timer, visual: { ...base.visual, background: { type: "builtin", id: bgId }, accent: BG_BY_ID[bgId].accent } };
    }
    return base;
  }
  const data = raw as Partial<FocusConfig>;
  const visual = normalizeVisual(data.visual);
  const environments: SavedEnvironment[] = [];
  if (Array.isArray(data.environments)) {
    for (const env of data.environments) {
      if (env && typeof env === "object" && typeof env.name === "string" && env.name.trim()) {
        environments.push({
          id: str(env.id, `env-${Math.random().toString(36).slice(2, 9)}`),
          name: env.name.trim().slice(0, 60),
          visual: normalizeVisual(env.visual),
          createdAt: str(env.createdAt, new Date().toISOString()),
        });
      }
    }
  }
  const presets: FocusPreset[] = [];
  if (Array.isArray(data.presets)) {
    for (const p of data.presets) {
      if (p && typeof p === "object" && typeof p.name === "string" && p.name.trim()) {
        presets.push({
          id: str(p.id, `preset-${Math.random().toString(36).slice(2, 9)}`),
          name: p.name.trim().slice(0, 60),
          builtin: false,
          timer: normalizeTimer(p.timer),
          visual: normalizeVisual(p.visual),
          audioVolumes: normalizeVolumes(p.audioVolumes),
        });
      }
    }
  }
  const goals = (data.goals && typeof data.goals === "object" ? data.goals : {}) as Partial<FocusConfig["goals"]>;
  return {
    version: FOCUS_CONFIG_VERSION,
    visual,
    timer: normalizeTimer(data.timer),
    goals: {
      dailyMin: Math.round(num(goals.dailyMin, DEFAULT_GOALS.dailyMin, 15, 960)),
      weeklyMin: Math.round(num(goals.weeklyMin, DEFAULT_GOALS.weeklyMin, 60, 5000)),
    },
    audio: normalizeAudio(data.audio),
    environments,
    presets,
    spotifyUrl: str(data.spotifyUrl, "").slice(0, 500),
  };
}

/** Read the Focus Studio configuration from workspace settings (with legacy migration). */
export function readFocusConfig(settings: Record<string, unknown>): FocusConfig {
  return normalizeFocusConfig(settings[FOCUS_SETTINGS_KEY], settings.focus);
}

type SaveSetting = (key: string, value: unknown) => Promise<void>;

/** Merge a partial change into the stored Focus Studio setting. */
export async function patchFocusConfig(
  saveSetting: SaveSetting,
  settings: Record<string, unknown>,
  patch: Partial<FocusConfig>,
): Promise<FocusConfig> {
  const base = readFocusConfig(settings);
  const next: FocusConfig = { ...base, ...patch };
  await saveSetting(FOCUS_SETTINGS_KEY, next);
  return next;
}

/** Small id helper that works without crypto.randomUUID on older browsers. */
export function newId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${random}`;
}

/* ------------------------------------------------------------------ formatting */

export function pad2(value: number): string {
  return String(Math.floor(value)).padStart(2, "0");
}

/** Format seconds for a timer (rounded up) or a clock (rounded down). */
export function formatSeconds(totalSeconds: number, opts: { round?: "up" | "down"; forceHours?: boolean; hideHours?: boolean } = {}): string {
  const round = opts.round ?? "up";
  const safe = Math.max(0, totalSeconds);
  const total = Math.floor(round === "up" ? Math.ceil(safe - 1e-6) : safe);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (opts.hideHours) return `${pad2(minutes + hours * 60)}:${pad2(seconds)}`;
  if (hours > 0 || opts.forceHours) return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
  return `${pad2(minutes)}:${pad2(seconds)}`;
}

export function formatStopwatch(ms: number): string {
  const total = Math.max(0, ms);
  const hours = Math.floor(total / 3600000);
  const minutes = Math.floor((total % 3600000) / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const tenths = Math.floor((total % 1000) / 100);
  if (hours > 0) return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
  return `${pad2(minutes)}:${pad2(seconds)}.${tenths}`;
}

/** Simple end-of-session chime synthesised with WebAudio (no external files). */
export function playChime(kind: EndSound | string): void {
  if (kind === "none" || typeof window === "undefined") return;
  try {
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    const ctx = new AudioCtor();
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
    window.setTimeout(() => void ctx.close().catch(() => undefined), 2600);
  } catch {
    /* audio alerts are optional */
  }
}

export function todayKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Monday-based start of week. */
export function weekStart(date: Date = new Date()): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const offset = (copy.getDay() + 6) % 7;
  copy.setDate(copy.getDate() - offset);
  return copy;
}

export function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  copy.setDate(copy.getDate() + days);
  return copy;
}

/** Parse a naive UTC timestamp from the API (no timezone suffix) as UTC. */
export function parseServerDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const text = iso.trim();
  if (!text) return null;
  const hasZone = /[zZ]$|[+-]\d\d:?\d\d$/.test(text);
  const date = new Date(hasZone ? text : `${text.replace(" ", "T")}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Local calendar day key (YYYY-MM-DD) for a timeline moment. */
export function dayKeyOf(date: Date): string {
  return todayKey(date);
}

/** Local day key for a stored UTC timestamp. */
export function localDayKey(iso: string | null | undefined): string {
  const date = parseServerDate(iso);
  return date ? todayKey(date) : "";
}

/** Longest run of consecutive days (ending today or yesterday) with recorded activity. */
export function currentStreak(activeDays: Set<string>, today: Date = new Date()): number {
  let cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!activeDays.has(todayKey(cursor))) {
    cursor = addDays(cursor, -1);
    if (!activeDays.has(todayKey(cursor))) return 0;
  }
  let streak = 0;
  while (activeDays.has(todayKey(cursor))) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}
