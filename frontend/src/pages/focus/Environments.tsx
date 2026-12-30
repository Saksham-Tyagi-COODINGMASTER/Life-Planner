import { PageHeader } from "../../components/AppLayout";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Clock3,
  Copy,
  Film,
  Image as ImageIcon,
  Layers,
  Palette,
  Pencil,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Trash2,
  Type,
  Upload,
} from "lucide-react";
import type { MediaItem } from "../../lib/types";
import { api } from "../../lib/api";
import { useWorkspace } from "../../state/WorkspaceContext";
import {
  BG_GALLERY,
  CLOCK_STYLES,
  DEFAULT_VISUAL,
  DEFAULT_WIDGET_RECTS,
  FONT_OPTIONS,
  LAYOUTS,
  bgAccent,
  backgroundLabel,
  cloneVisual,
  newId,
  patchFocusConfig,
  readFocusConfig,
  type ClockStyle,
  type FontKey,
  type LayoutId,
  type SavedEnvironment,
  type VisualConfig,
} from "../../lib/focus";
import { cn, errorMessage } from "../../lib/format";
import { Button, Card, ConfirmDialog, Field, ImageUpload, Input, Modal, useToast } from "../../components/ui";
import EnvironmentLayer from "../../components/focus/EnvironmentLayer";
import ClockDisplay from "../../components/focus/ClockDisplay";
import FocusNav, { FOCUS_ACCENT } from "../../components/focus/FocusNav";

type GalleryTab = "gallery" | "solid" | "gradient" | "upload";
type SaveState = "saved" | "saving";

const ACCENT_SWATCHES = ["#9a8dff", "#ffb86b", "#5eead4", "#7dd3fc", "#f9a8d4", "#bef264", "#fb7185", "#e2e8f0"];
const SOLID_SWATCHES = ["#050506", "#0b0d12", "#101321", "#12100e", "#0d1410", "#1a1024", "#1b1f2a", "#241016"];

/** Clock widget maps the ring style to the digital clock, so previews do the same. */
function clockStyleForWidget(style: ClockStyle): ClockStyle {
  return style === "ring" ? "digital" : style;
}

function visualSignature(visual: VisualConfig): string {
  return JSON.stringify({
    background: visual.background,
    clockStyle: visual.clockStyle,
    fontFamily: visual.fontFamily,
    fontSize: visual.fontSize,
    blur: visual.blur,
    brightness: visual.brightness,
    overlay: visual.overlay,
    layout: visual.layout,
    accent: visual.accent,
  });
}

function secondsNow(): number {
  const d = new Date();
  return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
}

/* ------------------------------------------------------------------ layout mini diagram */

function LayoutMini({ layout }: { layout: LayoutId }) {
  const block = "rounded-[5px] bg-white/15";
  const hot = "rounded-[5px]";
  return (
    <div className="relative h-20 w-full overflow-hidden rounded-xl border border-white/[0.07] bg-[#0b0d14] p-2">
      <div className="absolute inset-0 opacity-60" style={{ background: "radial-gradient(90% 80% at 30% 20%, rgba(229,36,42,0.18), transparent 70%)" }} />
      {layout === "minimal" && (
        <div className="relative flex h-full items-center justify-center">
          <div className={cn(hot, "h-6 w-2/3")} style={{ background: "linear-gradient(90deg, rgba(229,36,42,0.85), rgba(229,36,42,0.35))" }} />
        </div>
      )}
      {layout === "clock" && (
        <div className="relative flex h-full flex-col items-center justify-center gap-1.5">
          <div className={cn(block, "h-3 w-1/3")} />
          <div className={cn(hot, "h-6 w-3/4")} style={{ background: "linear-gradient(90deg, rgba(229,36,42,0.85), rgba(229,36,42,0.35))" }} />
        </div>
      )}
      {layout === "dashboard" && (
        <div className="relative grid h-full grid-cols-5 grid-rows-3 gap-1.5">
          <div className={cn(hot, "col-span-3 row-span-2")} style={{ background: "linear-gradient(90deg, rgba(229,36,42,0.8), rgba(229,36,42,0.3))" }} />
          <div className={cn(block, "col-span-2")} />
          <div className={cn(block, "col-span-2")} />
          <div className={cn(block, "col-span-3")} />
          <div className={cn(block, "col-span-2")} />
        </div>
      )}
      {layout === "ambient" && (
        <div className="relative grid h-full grid-cols-5 grid-rows-3 gap-1.5">
          <div className={cn(hot, "col-span-3 row-span-2")} style={{ background: "linear-gradient(90deg, rgba(229,36,42,0.8), rgba(229,36,42,0.3))" }} />
          <div className={cn(block, "col-span-2")} />
          <div className={cn(block, "col-span-2 row-span-2")} />
          <div className={cn(block, "col-span-3")} />
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ live preview */

function LivePreview({ visual, clockSeconds }: { visual: VisualConfig; clockSeconds: number }) {
  const minimal = visual.layout === "minimal";
  const widgetClock = clockStyleForWidget(visual.clockStyle);
  const timerSize = minimal ? Math.min(96, Math.max(54, Math.round(visual.fontSize * 0.9))) : Math.min(78, Math.max(42, Math.round(visual.fontSize * 0.7)));
  return (
    <div className="relative isolate h-[320px] overflow-hidden rounded-2xl border border-white/[0.08] sm:h-[360px]">
      <EnvironmentLayer visual={visual} paused />
      <div className="relative z-10 flex h-full flex-col items-center justify-center gap-4 px-4 text-white">
        {!minimal && (
          <ClockDisplay
            seconds={clockSeconds}
            mode="clock"
            clockStyle={widgetClock}
            fontFamily={visual.fontFamily}
            size={Math.min(46, Math.max(26, Math.round(visual.fontSize * 0.42)))}
            accent={visual.accent}
            dialMax={168}
            dialMin={120}
          />
        )}
        <ClockDisplay
          seconds={25 * 60}
          mode="timer"
          clockStyle={visual.clockStyle}
          fontFamily={visual.fontFamily}
          size={timerSize}
          accent={visual.accent}
          progress={0.62}
          dialMax={190}
          dialMin={132}
        />
        {!minimal && visual.clockStyle !== "ring" && visual.clockStyle !== "analog" && (
          <div className="h-1 w-40 overflow-hidden rounded-full bg-white/10">
            <div className="h-full w-[62%] rounded-full" style={{ background: visual.accent }} />
          </div>
        )}
        {(visual.layout === "dashboard" || visual.layout === "ambient") && (
          <div className="flex flex-wrap items-center justify-center gap-2 text-[10px] font-medium uppercase tracking-wider text-white/70">
            <span className="rounded-full border border-white/10 bg-black/30 px-2.5 py-1 backdrop-blur-md">Today · sample</span>
            <span className="rounded-full border border-white/10 bg-black/30 px-2.5 py-1 backdrop-blur-md">Streak · sample</span>
            {visual.layout === "ambient" && <span className="rounded-full border border-white/10 bg-black/30 px-2.5 py-1 backdrop-blur-md">Ambient mixer</span>}
          </div>
        )}
      </div>
      <span className="absolute left-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/35 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-white/75 backdrop-blur-md">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ background: visual.accent }} /> Live preview
      </span>
      <span className="absolute right-3 top-3 z-10 max-w-[55%] truncate rounded-full border border-white/10 bg-black/35 px-2.5 py-1 text-[10px] font-medium text-white/70 backdrop-blur-md">
        {backgroundLabel(visual.background)}
      </span>
    </div>
  );
}

function EnvironmentThumb({ env, size = "md" }: { env: SavedEnvironment; size?: "sm" | "md" }) {
  const v = env.visual;
  const style = clockStyleForWidget(v.clockStyle);
  const small = size === "sm";
  return (
    <div className={cn("relative isolate w-full overflow-hidden border border-white/[0.08]", small ? "h-24 rounded-lg" : "h-28 rounded-xl sm:h-32")}>
      <EnvironmentLayer visual={v} paused still />
      <div className="relative z-10 flex h-full flex-col items-center justify-center text-white">
        <ClockDisplay
          seconds={12 * 3600 + 45 * 60}
          mode="clock"
          clockStyle={style}
          fontFamily={v.fontFamily}
          size={small ? 15 : 18}
          accent={v.accent}
          dialMax={small ? 54 : 64}
          dialMin={small ? 40 : 46}
        />
        <span className="mt-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/55">{CLOCK_STYLES.find((s) => s.id === v.clockStyle)?.name}</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ page */

export default function FocusEnvironments() {
  const { settings, saveSetting } = useWorkspace();
  const { toast } = useToast();
  const config = readFocusConfig(settings);
  const committedKey = JSON.stringify(config.visual);
  const environments = config.environments;

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [visual, setVisual] = useState<VisualConfig>(() => cloneVisual(config.visual));
  const visualRef = useRef(visual);
  visualRef.current = visual;
  const lastCommittedRef = useRef(committedKey);
  const pendingRef = useRef(false);
  const saveTimer = useRef<number | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("saved");

  const [galleryTab, setGalleryTab] = useState<GalleryTab>(() => {
    const type = config.visual.background.type;
    return type === "solid" || type === "gradient" || type === "image" || type === "video" ? "upload" : "gallery";
  });
  const [solidColor, setSolidColor] = useState(() => (config.visual.background.type === "solid" ? config.visual.background.color ?? "#101321" : "#101321"));
  const [gradient, setGradient] = useState(() => ({
    from: config.visual.background.type === "gradient" ? config.visual.background.from ?? "#141a34" : "#141a34",
    to: config.visual.background.type === "gradient" ? config.visual.background.to ?? "#3b1f4e" : "#3b1f4e",
    angle: config.visual.background.type === "gradient" ? config.visual.background.angle ?? 145 : 145,
  }));
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const videoInputRef = useRef<HTMLInputElement>(null);

  const [envName, setEnvName] = useState("");
  const [renameTarget, setRenameTarget] = useState<SavedEnvironment | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<SavedEnvironment | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [savingNow, setSavingNow] = useState(false);

  const [clockSeconds, setClockSeconds] = useState(secondsNow);
  useEffect(() => {
    const handle = window.setInterval(() => setClockSeconds(secondsNow()), 1000);
    return () => window.clearInterval(handle);
  }, []);

  // Adopt an outside change (for example a preset applied elsewhere) only when there are no unsaved local edits.
  useEffect(() => {
    if (lastCommittedRef.current === committedKey) return;
    lastCommittedRef.current = committedKey;
    if (JSON.stringify(visualRef.current) === committedKey) return;
    if (pendingRef.current) return;
    const next = cloneVisual(config.visual);
    visualRef.current = next;
    setVisual(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [committedKey]);

  const flush = useCallback(
    async (target?: VisualConfig) => {
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      const value = target ?? visualRef.current;
      pendingRef.current = false;
      try {
        await patchFocusConfig(saveSetting, settingsRef.current, { visual: value });
        lastCommittedRef.current = JSON.stringify(value);
      } catch (err) {
        toast(`Could not save environment: ${errorMessage(err)}`, "error");
      } finally {
        setSaveState("saved");
      }
    },
    [saveSetting, toast],
  );

  const update = useCallback(
    (patch: Partial<VisualConfig>, immediate = false) => {
      const next: VisualConfig = { ...visualRef.current, ...patch };
      visualRef.current = next;
      setVisual(next);
      pendingRef.current = true;
      setSaveState("saving");
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      if (immediate) {
        void flush(next);
      } else {
        saveTimer.current = window.setTimeout(() => void flush(), 400);
      }
    },
    [flush],
  );

  // Flush pending edits when leaving the page.
  useEffect(
    () => () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      if (pendingRef.current) {
        void patchFocusConfig(saveSetting, settingsRef.current, { visual: visualRef.current }).catch(() => undefined);
      }
    },
    [saveSetting],
  );

  const setBackground = (background: VisualConfig["background"], immediate = false) =>
    update({ background, accent: bgAccent(background, visualRef.current.accent) }, immediate);

  const applySolid = (color: string) => {
    setSolidColor(color);
    if (/^#[0-9a-fA-F]{6}$/.test(color)) setBackground({ type: "solid", color }, true);
  };

  const applyGradient = (next: { from: string; to: string; angle: number }) => {
    setGradient(next);
    setBackground({ type: "gradient", from: next.from, to: next.to, angle: next.angle }, false);
  };

  const onImageUploaded = (media: MediaItem) => {
    setBackground({ type: "image", mediaId: media.id }, true);
    toast("Image background applied and saved.");
  };

  const onVideoPicked = async (file: File | undefined) => {
    if (!file) return;
    const looksVideo = file.type === "video/mp4" || file.type === "video/webm" || /\.(mp4|webm)$/i.test(file.name);
    if (!looksVideo) {
      const message = "That file is not an MP4 or WebM video. Choose a video clip.";
      setVideoError(message);
      toast(message, "error");
      return;
    }
    setVideoError(null);
    setUploadingVideo(true);
    try {
      const media = await api.uploadVideo(file);
      setBackground({ type: "video", mediaId: media.id }, true);
      toast("Video background uploaded and applied.");
    } catch (err) {
      const message = errorMessage(err);
      setVideoError(message);
      toast(message, "error");
    } finally {
      setUploadingVideo(false);
      if (videoInputRef.current) videoInputRef.current.value = "";
    }
  };

  const applySavedEnvironment = (env: SavedEnvironment) => {
    const next = cloneVisual(env.visual);
    visualRef.current = next;
    setVisual(next);
    pendingRef.current = true;
    setSaveState("saving");
    void flush(next);
    toast(`Environment “${env.name}” applied.`);
  };

  const saveEnvironment = () => {
    const name = envName.trim().slice(0, 60);
    if (!name) {
      toast("Give the environment a name first.", "info");
      return;
    }
    const entry: SavedEnvironment = { id: newId("env"), name, visual: cloneVisual(visualRef.current), createdAt: new Date().toISOString() };
    void patchFocusConfig(saveSetting, settingsRef.current, { environments: [...environments, entry] })
      .then(() => {
        setEnvName("");
        toast(`Environment “${name}” saved.`);
      })
      .catch((err) => toast(errorMessage(err), "error"));
  };

  const duplicateEnvironment = (env: SavedEnvironment) => {
    const entry: SavedEnvironment = { id: newId("env"), name: `${env.name} copy`.slice(0, 60), visual: cloneVisual(env.visual), createdAt: new Date().toISOString() };
    void patchFocusConfig(saveSetting, settingsRef.current, { environments: [...environments, entry] })
      .then(() => toast(`Duplicated as “${entry.name}”.`))
      .catch((err) => toast(errorMessage(err), "error"));
  };

  const confirmRename = () => {
    if (!renameTarget) return;
    const name = renameValue.trim().slice(0, 60);
    if (!name) return;
    const nextEnvs = environments.map((e) => (e.id === renameTarget.id ? { ...e, name } : e));
    void patchFocusConfig(saveSetting, settingsRef.current, { environments: nextEnvs })
      .then(() => {
        setRenameTarget(null);
        toast("Environment renamed.");
      })
      .catch((err) => toast(errorMessage(err), "error"));
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    const nextEnvs = environments.filter((e) => e.id !== deleteTarget.id);
    void patchFocusConfig(saveSetting, settingsRef.current, { environments: nextEnvs })
      .then(() => {
        toast(`Removed “${deleteTarget.name}”. Your current workspace style is unchanged.`);
        setDeleteTarget(null);
      })
      .catch((err) => toast(errorMessage(err), "error"));
  };

  const resetLook = () => {
    const next = cloneVisual(DEFAULT_VISUAL);
    visualRef.current = next;
    setVisual(next);
    pendingRef.current = true;
    setSaveState("saving");
    void flush(next);
    setResetOpen(false);
    setSolidColor("#101321");
    setGradient({ from: "#141a34", to: "#3b1f4e", angle: 145 });
    toast("Look reset to the default Midnight style.");
  };

  const resetWidgets = () => {
    const layout = visualRef.current.layout;
    if (!DEFAULT_WIDGET_RECTS[layout]) return;
    update({ widgets: { ...visualRef.current.widgets, [layout]: JSON.parse(JSON.stringify(DEFAULT_WIDGET_RECTS[layout])) as Record<string, { x: number; y: number; w: number; h: number }> } }, true);
    toast("Widget positions reset for this layout.");
  };

  const saveCurrentNow = async () => {
    setSavingNow(true);
    await flush(visualRef.current);
    setSavingNow(false);
    toast("Environment saved.");
  };

  const backgroundName = useMemo(() => backgroundLabel(visual.background), [visual.background]);
  const specialWidgetLayout = visual.layout === "dashboard" || visual.layout === "ambient";
  const currentSignature = useMemo(() => visualSignature(visual), [visual]);
  const currentFont = FONT_OPTIONS.find((f) => f.id === visual.fontFamily);
  const currentStyle = CLOCK_STYLES.find((s) => s.id === visual.clockStyle);
  const currentLayout = LAYOUTS.find((l) => l.id === visual.layout);
  const videoInUse = visual.background.type === "video" ? visual.background.mediaId : undefined;

  const steps = [
    { label: "Background", done: Boolean(visual.background) },
    { label: "Style", done: true },
    { label: "Type", done: true },
    { label: "Layout", done: true },
  ];

  return (
    <div>
      <PageHeader
        title="Environments"
        subtitle="Build the look of your focus space in four simple steps. Changes save on their own and appear in the preview and the workspace at once."
        accent="#e5242a"
        icon={<Palette size={20} />}
        actions={
          <>
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold",
              saveState === "saved" ? "border-teal/25 bg-teal/[0.07] text-teal" : "border-amber/25 bg-amber/[0.08] text-amber",
            )}
            role="status"
            aria-live="polite"
          >
            {saveState === "saved" ? <Check size={12} /> : <RefreshCw size={12} className="animate-spin" />}
            {saveState === "saved" ? "All changes saved" : "Saving…"}
          </span>
          <Button size="sm" variant="secondary" icon={<RotateCcw size={13} />} onClick={() => setResetOpen(true)}>Reset look</Button>
          <Button size="sm" loading={savingNow} icon={<Save size={14} />} onClick={() => void saveCurrentNow()}>Save now</Button>
          </>
        }
      />
      <FocusNav className="mb-5" />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
        {/* ---------- Right column (first on phones so changes stay visible): live preview + saved environments */}
        <div className="space-y-5 xl:col-start-2 xl:row-start-1 xl:sticky xl:top-20 xl:self-start">
          <Card>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-ink-200">Live preview</h2>
                <p className="mt-0.5 text-[11px] text-ink-500">Real time, your font and colours. Sample timer shows 25:00.</p>
              </div>
              <span className="hidden rounded-lg border border-white/[0.07] bg-white/[0.02] px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-400 sm:inline-flex">Updates as you edit</span>
            </div>
            <LivePreview visual={visual} clockSeconds={clockSeconds} />
            <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
              <InfoPill label="Background" value={backgroundName} />
              <InfoPill label="Clock" value={`${currentStyle?.name ?? visual.clockStyle}`} />
              <InfoPill label="Typeface" value={`${currentFont?.name ?? visual.fontFamily} · ${visual.fontSize}px`} />
              <InfoPill label="Layout" value={currentLayout?.name ?? visual.layout} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[10px] text-ink-500">
              <span className="rounded-md bg-white/[0.04] px-2 py-1">Blur {visual.blur}px</span>
              <span className="rounded-md bg-white/[0.04] px-2 py-1">Brightness {visual.brightness}%</span>
              <span className="rounded-md bg-white/[0.04] px-2 py-1">Overlay {visual.overlay}%</span>
              <span className="inline-flex items-center gap-1 rounded-md bg-white/[0.04] px-2 py-1"><span className="h-2 w-2 rounded-full" style={{ background: visual.accent }} /> Accent {visual.accent}</span>
            </div>
            {videoInUse && <video key={videoInUse} src={`/api/media/${videoInUse}/file`} muted loop autoPlay playsInline className="mt-3 h-20 w-full rounded-xl border border-white/[0.06] object-cover" aria-label="Current video background" />}
          </Card>

          <Card>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-ink-200">Saved environments</h2>
                <p className="mt-0.5 text-[11px] text-ink-500">Save the current look under a name. Apply it again with one click.</p>
              </div>
              <span className="rounded-full border border-white/[0.07] bg-white/[0.03] px-2 py-0.5 text-[10px] font-semibold text-ink-400">{environments.length}</span>
            </div>
            <div className="mt-3 flex gap-2">
              <Input
                value={envName}
                onChange={(e) => setEnvName(e.target.value)}
                placeholder="Name, e.g. Rainy night study"
                maxLength={60}
                onKeyDown={(e) => { if (e.key === "Enter") saveEnvironment(); }}
                aria-label="New environment name"
              />
              <Button icon={<Save size={14} />} onClick={saveEnvironment} disabled={!envName.trim()}>Save</Button>
            </div>
            {environments.length === 0 ? (
              <div className="mt-3 flex flex-col items-center gap-1.5 rounded-xl border border-dashed border-white/[0.1] bg-white/[0.015] px-4 py-6 text-center">
                <Layers size={18} className="text-ink-500" />
                <p className="text-xs font-semibold text-ink-200">No saved environments yet</p>
                <p className="max-w-[260px] text-[11px] leading-relaxed text-ink-500">Shape a look on the left, type a name above and press Save. It stays in your workspace and in backups.</p>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {environments.map((env) => {
                  const active = visualSignature(env.visual) === currentSignature;
                  return (
                    <div key={env.id} className={cn("overflow-hidden rounded-2xl border transition", active ? "border-amber/40 bg-amber/[0.03]" : "border-white/[0.07] bg-white/[0.02]")}>
                      <div className="relative">
                        <EnvironmentThumb env={env} />
                        {active && (
                          <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full border border-amber/40 bg-ink-950/80 px-2 py-0.5 text-[10px] font-semibold text-amber backdrop-blur-md">
                            <Check size={10} /> In use
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 p-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-semibold text-ink-100">{env.name}</p>
                          <p className="truncate text-[11px] text-ink-500">
                            {backgroundLabel(env.visual.background)} · {CLOCK_STYLES.find((s) => s.id === env.visual.clockStyle)?.name} · {LAYOUTS.find((l) => l.id === env.visual.layout)?.name}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <Button size="sm" variant={active ? "secondary" : "primary"} className="px-2.5 py-1.5 text-[11px]" onClick={() => applySavedEnvironment(env)}>{active ? "Re-apply" : "Apply"}</Button>
                          <button onClick={() => { setRenameTarget(env); setRenameValue(env.name); }} className="rounded-lg p-1.5 text-ink-400 transition hover:bg-white/[0.06] hover:text-ink-100" aria-label={`Rename ${env.name}`} title="Rename"><Pencil size={13} /></button>
                          <button onClick={() => duplicateEnvironment(env)} className="rounded-lg p-1.5 text-ink-400 transition hover:bg-white/[0.06] hover:text-ink-100" aria-label={`Duplicate ${env.name}`} title="Duplicate"><Copy size={13} /></button>
                          <button onClick={() => setDeleteTarget(env)} className="rounded-lg p-1.5 text-ink-400 transition hover:bg-rose/10 hover:text-rose" aria-label={`Delete ${env.name}`} title="Delete"><Trash2 size={13} /></button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <p className="mt-3 text-[11px] leading-relaxed text-ink-500">Saving an environment does not start a session. For timer, look and audio together, use <span className="text-ink-300">Presets</span>.</p>
          </Card>
        </div>

        {/* ---------- Left column: the four steps */}
        <div className="space-y-5 xl:col-start-1 xl:row-start-1">
          {/* quick step index */}
          <div className="hidden flex-wrap items-center gap-2 text-[11px] text-ink-500 xl:flex">
            {steps.map((step, index) => (
              <a key={step.label} href={`#env-step-${index + 1}`} className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.06] bg-white/[0.02] px-3 py-1.5 transition hover:border-white/20 hover:text-ink-200">
                <span className="flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold" style={{ background: "color-mix(in srgb, var(--color-accent) 12%, transparent)", color: FOCUS_ACCENT }}>{index + 1}</span>
                {step.label}
              </a>
            ))}
          </div>

          {/* ---------------- Step 1: Background */}
          <Card>
            <div id="env-step-1" className="scroll-mt-24">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <StepTitle n={1} icon={<Palette size={15} />} title="Choose a background" hint="Pick a built-in scene, make your own colour or gradient, or upload a photo or short video." />
                <span className="rounded-full border border-white/[0.07] bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-ink-300">Now: {backgroundName}</span>
              </div>

              <div className="mt-4 flex flex-wrap gap-1 rounded-xl border border-white/[0.06] bg-ink-900/70 p-1" role="tablist" aria-label="Background source">
                {([
                  ["gallery", "Gallery", <ImageIcon key="i" size={13} />],
                  ["solid", "Solid colour", <span key="c" className="h-3 w-3 rounded-full border border-white/40 bg-gradient-to-br from-white/80 to-white/20" />],
                  ["gradient", "Gradient", <span key="g" className="h-3 w-3 rounded-full border border-white/40 bg-gradient-to-br from-accent to-teal" />],
                  ["upload", "Upload", <Upload key="u" size={13} />],
                ] as Array<[GalleryTab, string, React.ReactNode]>).map(([id, label, icon]) => (
                  <button
                    key={id}
                    role="tab"
                    aria-selected={galleryTab === id}
                    onClick={() => setGalleryTab(id)}
                    className={cn("inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition", galleryTab === id ? "bg-accent text-[#fff]" : "text-ink-400 hover:bg-white/[0.04] hover:text-ink-100")}
                  >
                    {icon} {label}
                  </button>
                ))}
              </div>

              <div className="mt-4">
                {galleryTab === "gallery" && (
                  <div className="space-y-4">
                    <div>
                      <p className="section-title mb-2">Gradients &amp; solids</p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                        {BG_GALLERY.filter((bg) => bg.kind !== "animated").map((bg) => {
                          const active = visual.background.type === "builtin" && visual.background.id === bg.id;
                          return (
                            <button
                              key={bg.id}
                              onClick={() => setBackground({ type: "builtin", id: bg.id }, true)}
                              className={cn("group relative overflow-hidden rounded-xl border text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60", active ? "border-accent ring-1 ring-accent/50" : "border-white/[0.08] hover:border-white/30")}
                              aria-pressed={active}
                              title={bg.description}
                            >
                              <span className="block h-20 w-full transition-transform duration-300 group-hover:scale-[1.04]" style={{ background: bg.css }} />
                              <span className="flex items-center justify-between gap-1 bg-ink-900/60 px-2.5 py-2 text-xs font-medium text-ink-200">
                                <span className="truncate">{bg.name}</span>
                                {active && <Check size={13} style={{ color: FOCUS_ACCENT }} />}
                              </span>
                              {active && <span className="absolute left-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white">Selected</span>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div>
                      <p className="section-title mb-2">Animated scenes</p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                        {BG_GALLERY.filter((bg) => bg.kind === "animated").map((bg) => {
                          const active = visual.background.type === "builtin" && visual.background.id === bg.id;
                          return (
                            <button
                              key={bg.id}
                              onClick={() => setBackground({ type: "builtin", id: bg.id }, true)}
                              className={cn("group relative overflow-hidden rounded-xl border text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60", active ? "border-accent ring-1 ring-accent/50" : "border-white/[0.08] hover:border-white/30")}
                              aria-pressed={active}
                              title={bg.description}
                            >
                              <span className="relative block h-20 w-full overflow-hidden">
                                <span className={cn("absolute inset-0", bg.className)} />
                              </span>
                              <span className="flex items-center justify-between gap-1 bg-ink-900/60 px-2.5 py-2 text-xs font-medium text-ink-200">
                                <span className="truncate">{bg.name}</span>
                                {active && <Check size={13} style={{ color: FOCUS_ACCENT }} />}
                              </span>
                              {active && <span className="absolute left-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white">Selected</span>}
                            </button>
                          );
                        })}
                      </div>
                      <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-500">
                        <Check size={13} className="mt-0.5 shrink-0 text-teal" /> Animated scenes use CSS only and pause automatically when your system asks for reduced motion.
                      </p>
                    </div>
                  </div>
                )}

                {galleryTab === "solid" && (
                  <div className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
                      <Field label="Colour" hint="Click the colour box or type a hex code. The background changes at once.">
                        <div className="flex items-center gap-3">
                          <input type="color" value={solidColor} onChange={(e) => applySolid(e.target.value)} className="focus-color w-20" aria-label="Solid background colour" />
                          <Input value={solidColor} onChange={(e) => applySolid(e.target.value)} maxLength={7} className="font-mono" aria-label="Hex colour code" />
                        </div>
                      </Field>
                      <span className="pb-6 text-[11px] text-ink-500">Deep, dark tones keep the clock easy to read.</span>
                    </div>
                    <div>
                      <p className="section-title mb-2">Quick picks</p>
                      <div className="flex flex-wrap gap-2">
                        {SOLID_SWATCHES.map((color) => {
                          const active = visual.background.type === "solid" && visual.background.color === color;
                          return (
                            <button
                              key={color}
                              onClick={() => applySolid(color)}
                              className={cn("relative h-10 w-10 rounded-xl border transition hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60", active ? "border-accent ring-1 ring-accent/60" : "border-white/15")}
                              style={{ background: color }}
                              aria-label={`Use solid colour ${color}`}
                              aria-pressed={active}
                            >
                              {active && <Check size={14} className="absolute inset-0 m-auto text-white" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {galleryTab === "gradient" && (
                  <div className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-3">
                      <Field label="Start colour">
                        <input type="color" value={gradient.from} onChange={(e) => applyGradient({ ...gradient, from: e.target.value })} className="focus-color" aria-label="Gradient start colour" />
                      </Field>
                      <Field label="End colour">
                        <input type="color" value={gradient.to} onChange={(e) => applyGradient({ ...gradient, to: e.target.value })} className="focus-color" aria-label="Gradient end colour" />
                      </Field>
                      <Field label={`Direction · ${gradient.angle}°`}>
                        <input type="range" min={0} max={360} value={gradient.angle} onChange={(e) => applyGradient({ ...gradient, angle: Number(e.target.value) })} className="focus-range mt-4" aria-label="Gradient angle" />
                      </Field>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="h-10 flex-1 rounded-xl border border-white/10" style={{ background: `linear-gradient(${gradient.angle}deg, ${gradient.from}, ${gradient.to})` }} aria-hidden="true" />
                      <span className="text-[11px] text-ink-500">Saved as you change it</span>
                    </div>
                  </div>
                )}

                {galleryTab === "upload" && (
                  <div className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-ink-200"><ImageIcon size={14} /> Photo background</p>
                        <ImageUpload onUploaded={onImageUploaded} label="Upload a photo" currentUrl={visual.background.type === "image" && visual.background.mediaId ? `/api/media/${visual.background.mediaId}/file` : null} />
                        <p className="mt-2 text-[11px] leading-relaxed text-ink-500">JPEG, PNG, WebP or GIF. Stored with your images and included in backups.</p>
                      </div>
                      <div>
                        <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-ink-200"><Film size={14} /> Video background</p>
                        <input ref={videoInputRef} type="file" accept="video/mp4,video/webm" className="hidden" onChange={(e) => void onVideoPicked(e.target.files?.[0])} />
                        <button
                          type="button"
                          onClick={() => videoInputRef.current?.click()}
                          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                          onDragLeave={() => setDragOver(false)}
                          onDrop={(e) => { e.preventDefault(); setDragOver(false); void onVideoPicked(e.dataTransfer.files?.[0]); }}
                          disabled={uploadingVideo}
                          className={cn(
                            "group relative flex h-40 w-full flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed bg-ink-900/60 transition disabled:opacity-60",
                            dragOver ? "border-amber/70 bg-amber/[0.07]" : "border-white/[0.12] hover:border-accent/50 hover:bg-accent/[0.04]",
                          )}
                        >
                          {visual.background.type === "video" && visual.background.mediaId ? (
                            <>
                              <video src={`/api/media/${visual.background.mediaId}/file`} muted loop autoPlay playsInline className="h-full w-full object-cover" />
                              <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-xs font-semibold text-white opacity-0 transition group-hover:opacity-100">
                                {uploadingVideo ? "Uploading…" : "Click or drop to change video"}
                              </span>
                            </>
                          ) : (
                            <span className="flex flex-col items-center gap-1.5 px-3 text-center text-ink-400">
                              {uploadingVideo ? <RefreshCw size={20} className="animate-spin" /> : <Upload size={20} />}
                              <span className="text-xs font-medium">{uploadingVideo ? "Uploading video…" : dragOver ? "Drop the video here" : "Click or drop an MP4 / WebM"}</span>
                              <span className="text-[10px] text-ink-500">Short looping clips look best · up to 80 MB by default</span>
                            </span>
                          )}
                        </button>
                        {videoError && <p className="mt-1.5 text-[11px] leading-relaxed text-rose">{videoError}</p>}
                        <p className="mt-2 text-[11px] leading-relaxed text-ink-500">Videos play muted on a loop behind the clock and are stored in your workspace and backups.</p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* adjustments */}
              <div className="mt-5 border-t border-white/[0.06] pt-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-ink-200"><SlidersHorizontal size={14} /> Fine-tune the mood</p>
                  <button
                    type="button"
                    onClick={() => update({ blur: DEFAULT_VISUAL.blur, brightness: DEFAULT_VISUAL.brightness, overlay: DEFAULT_VISUAL.overlay }, true)}
                    className="text-[11px] font-medium text-ink-400 underline decoration-white/15 underline-offset-2 transition hover:text-ink-100"
                  >
                    Reset sliders
                  </button>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <SliderRow label="Blur" value={visual.blur} min={0} max={30} suffix="px" onChange={(v) => update({ blur: v })} />
                  <SliderRow label="Brightness" value={visual.brightness} min={40} max={140} suffix="%" onChange={(v) => update({ brightness: v })} />
                  <SliderRow label="Dark overlay" value={visual.overlay} min={0} max={85} suffix="%" onChange={(v) => update({ overlay: v })} />
                </div>
              </div>
            </div>
          </Card>

          {/* ---------------- Step 2: Clock style */}
          <Card>
            <div id="env-step-2" className="scroll-mt-24">
              <StepTitle n={2} icon={<Clock3 size={15} />} title="Pick a clock style" hint="This style is used by the clock and the timer. Click one to see it in the preview." />
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {CLOCK_STYLES.map((style) => {
                  const active = visual.clockStyle === style.id;
                  return (
                    <button
                      key={style.id}
                      onClick={() => update({ clockStyle: style.id as ClockStyle })}
                      className={cn("group relative flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60", active ? "border-accent bg-accent/10" : "border-white/[0.07] bg-white/[0.02] hover:border-white/25 hover:bg-white/[0.04]")}
                      aria-pressed={active}
                      title={style.description}
                    >
                      <span className="flex h-16 w-full items-center justify-center overflow-hidden" style={{ background: "rgba(0,0,0,0.22)", borderRadius: 10 }}>
                        <ClockDisplay
                          seconds={10 * 3600 + 9 * 60}
                          mode="clock"
                          clockStyle={style.id}
                          fontFamily={visual.fontFamily}
                          size={style.id === "analog" || style.id === "ring" ? 17 : 24}
                          accent={visual.accent}
                          progress={0.65}
                          dialMax={66}
                          dialMin={44}
                        />
                      </span>
                      <span className={cn("text-[12px] font-semibold", active ? "text-ink-50" : "text-ink-200")}>{style.name}</span>
                      <span className="text-center text-[10px] leading-snug text-ink-500">{style.description}</span>
                      {active && <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full text-[#fff]" style={{ background: FOCUS_ACCENT }}><Check size={10} /></span>}
                    </button>
                  );
                })}
              </div>

              <div className="mt-6 border-t border-white/[0.06] pt-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-ink-200"><Type size={14} /> Typeface</p>
                  <span className="text-[11px] text-ink-500">{currentFont?.note ?? "Choose a font"} · 8 bundled, 4 system</span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                  {FONT_OPTIONS.map((font) => {
                    const active = visual.fontFamily === font.id;
                    return (
                      <button
                        key={font.id}
                        onClick={() => update({ fontFamily: font.id as FontKey })}
                        className={cn("relative rounded-xl border px-3 py-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60", active ? "border-accent bg-accent/10" : "border-white/[0.07] bg-white/[0.02] hover:border-white/25 hover:bg-white/[0.04]")}
                        aria-pressed={active}
                        title={font.note}
                      >
                        <span className="block text-2xl leading-none text-white/90 tabular-nums" style={{ fontFamily: font.stack }}>12:45</span>
                        <span className="mt-2 flex items-center justify-between gap-1">
                          <span className={cn("truncate text-[11px] font-semibold", active ? "text-ink-50" : "text-ink-300")}>{font.name}</span>
                          {active && <Check size={12} style={{ color: FOCUS_ACCENT }} />}
                        </span>
                        <span className="mt-0.5 block text-[9px] uppercase tracking-wider text-ink-600">{font.group === "bundled" ? "Bundled" : "System"}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <SliderRow label="Timer size" value={visual.fontSize} min={40} max={150} suffix="px" onChange={(v) => update({ fontSize: v })} />
                  <div>
                    <p className="label">Accent colour</p>
                    <div className="flex flex-wrap items-center gap-2">
                      {ACCENT_SWATCHES.map((color) => {
                        const active = visual.accent.toLowerCase() === color.toLowerCase();
                        return (
                          <button
                            key={color}
                            type="button"
                            onClick={() => update({ accent: color }, true)}
                            className={cn("h-8 w-8 rounded-full border transition hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60", active ? "border-accent ring-2 ring-accent/60" : "border-white/15")}
                            style={{ background: color }}
                            aria-label={`Use accent colour ${color}`}
                            aria-pressed={active}
                          />
                        );
                      })}
                      <label className="relative inline-flex h-8 w-8 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-white/25 text-[10px] text-ink-400 transition hover:border-white/50 hover:text-ink-100" title="Custom accent colour">
                        +
                        <input type="color" value={visual.accent} onChange={(e) => update({ accent: e.target.value }, true)} className="absolute inset-0 cursor-pointer opacity-0" aria-label="Custom accent colour" />
                      </label>
                      <span className="font-mono text-[11px] text-ink-400">{visual.accent}</span>
                    </div>
                    <p className="mt-1.5 text-[11px] text-ink-500">Used for the timer ring, active buttons and progress bars.</p>
                  </div>
                </div>
              </div>
            </div>
          </Card>

          {/* ---------------- Step 3: Layout */}
          <Card>
            <div id="env-step-3" className="scroll-mt-24">
              <StepTitle n={3} icon={<Layers size={15} />} title="Choose a layout" hint="From a quiet timer-only screen to a full dashboard with stats and an audio mixer." />
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {LAYOUTS.map((layout) => {
                  const active = visual.layout === layout.id;
                  return (
                    <button
                      key={layout.id}
                      onClick={() => update({ layout: layout.id as LayoutId }, true)}
                      className={cn("relative rounded-2xl border p-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60", active ? "border-accent bg-accent/10" : "border-white/[0.07] bg-white/[0.02] hover:border-white/25 hover:bg-white/[0.04]")}
                      aria-pressed={active}
                    >
                      <LayoutMini layout={layout.id} />
                      <span className="mt-2.5 flex items-center justify-between gap-2 text-[13px] font-semibold text-ink-100">
                        {layout.name}
                        {active && <span className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[#fff]" style={{ background: FOCUS_ACCENT }}><Check size={10} /></span>}
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-relaxed text-ink-500">{layout.description}</span>
                    </button>
                  );
                })}
              </div>
              {specialWidgetLayout && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3">
                  <p className="flex-1 text-[11px] leading-relaxed text-ink-400">
                    In the workspace on a large screen, press <span className="font-semibold text-ink-200">Arrange</span>. Drag the handle on top of a widget to move it, or the corner to resize it. Positions save with this look.
                  </p>
                  <Button variant="ghost" size="sm" icon={<RefreshCw size={13} />} onClick={resetWidgets}>Reset positions</Button>
                </div>
              )}
            </div>
          </Card>

          <p className="pb-2 text-center text-[11px] leading-relaxed text-ink-500 xl:text-left">
            Want timer, look, layout and audio as one bundle? Save it on the <span className="text-ink-300">Presets</span> page. Every change here is stored in your workspace and in full backups.
          </p>
        </div>
      </div>

      <Modal
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title="Rename environment"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRenameTarget(null)}>Cancel</Button>
            <Button onClick={confirmRename} disabled={!renameValue.trim()}>Save name</Button>
          </>
        }
      >
        <Field label="Name">
          <Input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} maxLength={60} autoFocus onKeyDown={(e) => { if (e.key === "Enter") confirmRename(); }} />
        </Field>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this saved environment?"
        message={<>“{deleteTarget?.name}” will be removed from your saved environments. The current workspace look does not change.</>}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />

      <ConfirmDialog
        open={resetOpen}
        title="Reset the current look?"
        message={<>Background, clock style, typeface, size, accent, sliders and layout go back to the default Midnight setup. Your saved environments and presets stay.</>}
        confirmLabel="Reset look"
        onCancel={() => setResetOpen(false)}
        onConfirm={resetLook}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ small parts */

function StepTitle({ n, icon, title, hint }: { n: number; icon: React.ReactNode; title: string; hint: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-xl text-xs font-bold" style={{ background: "color-mix(in srgb, var(--color-accent) 12%, transparent)", color: FOCUS_ACCENT }}>{n}</span>
      <div>
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-100">{icon} {title}</h2>
        <p className="mt-0.5 max-w-xl text-[11px] leading-relaxed text-ink-500">{hint}</p>
      </div>
    </div>
  );
}

function SliderRow({ label, value, min, max, suffix, onChange }: { label: string; value: number; min: number; max: number; suffix: string; onChange: (value: number) => void }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="label mb-0">{label}</span>
        <span className="rounded-md border border-white/[0.07] bg-white/[0.03] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-ink-200">{value}{suffix}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="focus-range"
        style={{ ["--range-accent" as string]: FOCUS_ACCENT }}
        aria-label={label}
      />
    </div>
  );
}

function InfoPill({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-white/[0.05] bg-white/[0.02] px-2.5 py-2">
      <p className="text-[10px] uppercase tracking-wider text-ink-500">{label}</p>
      <p className="mt-0.5 truncate font-medium text-ink-200">{value}</p>
    </div>
  );
}
