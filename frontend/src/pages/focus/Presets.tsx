import { DecodeText } from "../../components/effects";
import { useMemo, useState } from "react";
import {
  Bookmark,
  Check,
  Clock3,
  Copy,
  Coffee,
  Layers,
  Music,
  Palette,
  Pencil,
  Play,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import type { FocusPreset, TimerSettings } from "../../lib/focus";
import {
  BUILTIN_PRESETS,
  CLOCK_STYLES,
  DEFAULT_WIDGET_RECTS,
  LAYOUTS,
  SOUNDS,
  backgroundLabel,
  cloneVisual,
  newId,
  patchFocusConfig,
  readFocusConfig,
} from "../../lib/focus";
import { useWorkspace } from "../../state/WorkspaceContext";
import { useFocusAudio } from "../../state/FocusAudioContext";
import { cn, errorMessage } from "../../lib/format";
import { Badge, Button, Card, ConfirmDialog, Field, Input, Modal, Textarea, useToast } from "../../components/ui";
import EnvironmentLayer from "../../components/focus/EnvironmentLayer";
import FocusNav, { FOCUS_ACCENT } from "../../components/focus/FocusNav";

function PresetSwatch({ preset }: { preset: FocusPreset }) {
  return (
    <div className="relative isolate h-24 w-full overflow-hidden rounded-xl border border-white/[0.08]">
      <EnvironmentLayer visual={preset.visual} paused />
      <div className="relative z-10 flex h-full flex-col items-center justify-center text-white">
        <span className="text-[10px] font-semibold uppercase tracking-[0.24em] text-white/55">{preset.timer.pomodoro} min focus</span>
        <span className="mt-1 font-mono text-xl font-bold tabular-nums" style={{ color: "#fff" }}>25:00</span>
        <span className="mt-1 h-1 w-16 overflow-hidden rounded-full bg-white/10"><span className="block h-full w-2/3 rounded-full" style={{ background: preset.visual.accent }} /></span>
      </div>
    </div>
  );
}

function soundsOf(volumes: Record<string, number>): string {
  const names = SOUNDS.filter((s) => (volumes[s.id] ?? 0) > 0).map((s) => s.name);
  return names.length ? names.join(" + ") : "Silent";
}

export default function FocusPresets() {
  const { settings, saveSetting } = useWorkspace();
  const { toast } = useToast();
  const audio = useFocusAudio();
  const config = readFocusConfig(settings);

  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<FocusPreset | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<FocusPreset | null>(null);
  const [applyingId, setApplyingId] = useState<string | null>(null);

  const customPresets = config.presets;

  const currentSignature = useMemo(
    () =>
      JSON.stringify({
        timer: config.timer,
        bg: config.visual.background,
        style: config.visual.clockStyle,
        font: config.visual.fontFamily,
        size: config.visual.fontSize,
        layout: config.visual.layout,
        accent: config.visual.accent,
        overlay: config.visual.overlay,
        volumes: config.audio.volumes,
      }),
    [config],
  );

  const signatureOf = (preset: FocusPreset) =>
    JSON.stringify({
      timer: preset.timer,
      bg: preset.visual.background,
      style: preset.visual.clockStyle,
      font: preset.visual.fontFamily,
      size: preset.visual.fontSize,
      layout: preset.visual.layout,
      accent: preset.visual.accent,
      overlay: preset.visual.overlay,
      volumes: { ...Object.fromEntries(SOUNDS.map((s) => [s.id, 0])), ...preset.audioVolumes },
    });

  const applyPreset = async (preset: FocusPreset) => {
    setApplyingId(preset.id);
    try {
      const volumes: Record<string, number> = Object.fromEntries(SOUNDS.map((s) => [s.id, 0]));
      for (const sound of SOUNDS) {
        const v = Number(preset.audioVolumes[sound.id]);
        if (Number.isFinite(v)) volumes[sound.id] = Math.min(100, Math.max(0, Math.round(v)));
      }
      const visual = cloneVisual(preset.visual);
      visual.widgets = JSON.parse(JSON.stringify(DEFAULT_WIDGET_RECTS)) as typeof visual.widgets;
      await patchFocusConfig(saveSetting, settings, {
        timer: { ...preset.timer },
        visual,
        audio: { ...config.audio, volumes },
      });
      audio.startMix(volumes);
      const hasSounds = Object.values(volumes).some((v) => v > 0);
      toast(`Preset “${preset.name}” applied${hasSounds ? " with its ambient mix" : ""}. Open Focus to start.`);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setApplyingId(null);
    }
  };

  const saveCurrent = async () => {
    const trimmed = name.trim().slice(0, 60);
    if (!trimmed) {
      toast("Give the preset a name.", "info");
      return;
    }
    const preset: FocusPreset = {
      id: newId("preset"),
      name: trimmed,
      description: note.trim().slice(0, 160),
      timer: { ...config.timer } as TimerSettings,
      visual: cloneVisual(config.visual),
      audioVolumes: { ...config.audio.volumes },
    };
    try {
      await patchFocusConfig(saveSetting, settings, { presets: [...customPresets, preset] });
      setName("");
      setNote("");
      setModalOpen(false);
      toast(`Preset “${trimmed}” saved.`);
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const duplicatePreset = async (preset: FocusPreset) => {
    const copy: FocusPreset = {
      id: newId("preset"),
      name: `${preset.name} copy`.slice(0, 60),
      description: preset.description ?? "",
      timer: { ...preset.timer },
      visual: cloneVisual(preset.visual),
      audioVolumes: { ...preset.audioVolumes },
    };
    try {
      await patchFocusConfig(saveSetting, settings, { presets: [...customPresets, copy] });
      toast(`Duplicated as “${copy.name}”. Edit its settings in Focus Studio, then save again if you like.`);
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const confirmRename = async () => {
    if (!renameTarget) return;
    const trimmed = renameValue.trim().slice(0, 60);
    if (!trimmed) return;
    try {
      await patchFocusConfig(saveSetting, settings, {
        presets: customPresets.map((p) => (p.id === renameTarget.id ? { ...p, name: trimmed } : p)),
      });
      setRenameTarget(null);
      toast("Preset renamed.");
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await patchFocusConfig(saveSetting, settings, { presets: customPresets.filter((p) => p.id !== deleteTarget.id) });
      toast(`Removed “${deleteTarget.name}”. Your current setup is unchanged.`);
      setDeleteTarget(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold tracking-[-0.02em] text-ink-50 sm:text-[30px]"><DecodeText text="Presets" /></h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-400">A preset captures everything at once: timer lengths, background, clock style, typography, layout and ambient mix. Apply one and the whole environment switches instantly.</p>
        </div>
        <Button icon={<Save size={15} />} onClick={() => setModalOpen(true)}>Save current setup</Button>
      </div>
      <FocusNav className="mb-5" />

      {/* current setup */}
      <Card className="mb-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl" style={{ background: `${FOCUS_ACCENT}1c`, color: FOCUS_ACCENT }}><Bookmark size={19} /></span>
            <div>
              <p className="text-sm font-semibold text-ink-100">Your current setup</p>
              <p className="mt-0.5 text-[11px] text-ink-500">Change any of this in Focus, Environments, Audio or Settings, then save it here as a reusable preset.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            <Badge tone="amber">{config.timer.pomodoro}m focus</Badge>
            <Badge>{config.timer.short}m / {config.timer.long}m breaks</Badge>
            <Badge>{backgroundLabel(config.visual.background)}</Badge>
            <Badge>{CLOCK_STYLES.find((s) => s.id === config.visual.clockStyle)?.name}</Badge>
            <Badge>{LAYOUTS.find((l) => l.id === config.visual.layout)?.name}</Badge>
            <Badge tone="teal">{soundsOf(config.audio.volumes)}</Badge>
          </div>
        </div>
      </Card>

      {/* built-in presets */}
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink-200">Built-in presets</h2>
        <span className="text-[11px] text-ink-500">Apply or duplicate them to make your own</span>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {BUILTIN_PRESETS.map((preset) => {
          const active = signatureOf(preset) === currentSignature;
          return (
            <Card key={preset.id} className={cn("flex flex-col p-4 transition-colors", active && "border-amber/40")}>
              <PresetSwatch preset={preset} />
              <div className="mt-3 flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-ink-50">{preset.name}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-ink-400">{preset.description}</p>
                </div>
                {active && <Badge tone="amber"><Check size={10} /> Active</Badge>}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-1.5 text-[11px] text-ink-400">
                <span className="flex items-center gap-1.5"><Clock3 size={12} /> {preset.timer.pomodoro}m focus · {preset.timer.short}/{preset.timer.long}m breaks</span>
                <span className="flex items-center gap-1.5"><Palette size={12} /> {backgroundLabel(preset.visual.background)}</span>
                <span className="flex items-center gap-1.5"><Layers size={12} /> {LAYOUTS.find((l) => l.id === preset.visual.layout)?.name}</span>
                <span className="flex items-center gap-1.5"><Music size={12} /> {soundsOf(preset.audioVolumes)}</span>
                <span className="flex items-center gap-1.5"><Coffee size={12} /> {CLOCK_STYLES.find((s) => s.id === preset.visual.clockStyle)?.name} clock</span>
                <span className="flex items-center gap-1.5"><Check size={12} /> {preset.timer.autoStartBreaks ? "Auto-start breaks" : "Manual breaks"}</span>
              </div>
              <div className="mt-4 flex items-center gap-2 border-t border-white/[0.05] pt-3">
                <Button size="sm" loading={applyingId === preset.id} icon={<Play size={13} />} onClick={() => void applyPreset(preset)}>{active ? "Re-apply" : "Apply preset"}</Button>
                <Button size="sm" variant="ghost" icon={<Copy size={13} />} onClick={() => void duplicatePreset(preset)}>Duplicate</Button>
              </div>
            </Card>
          );
        })}
      </div>

      {/* custom presets */}
      <div className="mb-2 mt-7 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink-200">Your presets {customPresets.length > 0 && <span className="ml-1 text-ink-500">· {customPresets.length}</span>}</h2>
      </div>
      {customPresets.length === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-2 py-10 text-center">
          <Bookmark size={22} className="text-ink-500" />
          <p className="text-sm font-medium text-ink-200">No custom presets yet</p>
          <p className="max-w-md text-xs leading-relaxed text-ink-500">Set up a timer, environment and audio mix you love, then press <span className="text-ink-300">Save current setup</span>. You can rename, duplicate or delete presets anytime.</p>
          <Button size="sm" variant="secondary" className="mt-1" icon={<Plus size={14} />} onClick={() => setModalOpen(true)}>Save current setup</Button>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {customPresets.map((preset) => {
            const active = signatureOf(preset) === currentSignature;
            return (
              <Card key={preset.id} className={cn("flex flex-col p-4 transition-colors", active && "border-amber/40")}>
                <PresetSwatch preset={preset} />
                <div className="mt-3 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink-50">{preset.name}</p>
                    {preset.description ? <p className="mt-0.5 text-[11px] leading-relaxed text-ink-400">{preset.description}</p> : null}
                  </div>
                  {active && <Badge tone="amber"><Check size={10} /> Active</Badge>}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-1.5 text-[11px] text-ink-400">
                  <span className="flex items-center gap-1.5"><Clock3 size={12} /> {preset.timer.pomodoro}m focus · {preset.timer.custom}m custom</span>
                  <span className="flex items-center gap-1.5"><Palette size={12} /> {backgroundLabel(preset.visual.background)}</span>
                  <span className="flex items-center gap-1.5"><Layers size={12} /> {LAYOUTS.find((l) => l.id === preset.visual.layout)?.name}</span>
                  <span className="flex items-center gap-1.5"><Music size={12} /> {soundsOf(preset.audioVolumes)}</span>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.05] pt-3">
                  <Button size="sm" loading={applyingId === preset.id} icon={<Play size={13} />} onClick={() => void applyPreset(preset)}>{active ? "Re-apply" : "Apply preset"}</Button>
                  <div className="ml-auto flex items-center gap-0.5">
                    <button onClick={() => { setRenameTarget(preset); setRenameValue(preset.name); }} className="rounded-lg p-1.5 text-ink-400 transition hover:bg-white/[0.06] hover:text-ink-100" aria-label={`Rename ${preset.name}`} title="Rename"><Pencil size={14} /></button>
                    <button onClick={() => void duplicatePreset(preset)} className="rounded-lg p-1.5 text-ink-400 transition hover:bg-white/[0.06] hover:text-ink-100" aria-label={`Duplicate ${preset.name}`} title="Duplicate"><Copy size={14} /></button>
                    <button onClick={() => setDeleteTarget(preset)} className="rounded-lg p-1.5 text-ink-400 transition hover:bg-rose/10 hover:text-rose" aria-label={`Delete ${preset.name}`} title="Delete"><Trash2 size={14} /></button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <p className="mt-4 flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-500">
        <Check size={13} className="mt-0.5 shrink-0 text-teal" />
        Applying a preset does not start the timer. It switches your timer lengths, environment, layout and audio mix; ambient sounds start immediately at the preset levels.
      </p>

      {/* save current modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Save current setup as a preset"
        subtitle="Captures timer lengths, environment, layout and audio mix."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button icon={<Save size={14} />} onClick={() => void saveCurrent()} disabled={!name.trim()}>Save preset</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Preset name">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Thesis sprint" maxLength={60} autoFocus onKeyDown={(e) => { if (e.key === "Enter") void saveCurrent(); }} />
          </Field>
          <Field label="Short note (optional)">
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={160} placeholder="When is this setup useful?" />
          </Field>
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5 text-[11px] leading-relaxed text-ink-400">
            <p className="mb-1.5 font-semibold text-ink-200">What will be saved</p>
            <p>Timer: {config.timer.pomodoro}m focus · {config.timer.short}m short · {config.timer.long}m long · {config.timer.custom}m custom · {config.timer.cycles} cycles · sound {config.timer.sound}</p>
            <p>Look: {backgroundLabel(config.visual.background)} · {CLOCK_STYLES.find((s) => s.id === config.visual.clockStyle)?.name} · {LAYOUTS.find((l) => l.id === config.visual.layout)?.name} · font {config.visual.fontSize}px</p>
            <p>Audio: {soundsOf(config.audio.volumes)}</p>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title="Rename preset"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRenameTarget(null)}>Cancel</Button>
            <Button onClick={() => void confirmRename()} disabled={!renameValue.trim()}>Save name</Button>
          </>
        }
      >
        <Field label="Name">
          <Input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} maxLength={60} autoFocus onKeyDown={(e) => { if (e.key === "Enter") void confirmRename(); }} />
        </Field>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this preset?"
        message={<>“{deleteTarget?.name}” will be removed from your presets. Your current timer, environment and audio mix stay as they are.</>}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
