import { DecodeText } from "../../components/effects";
import { useMemo, useState } from "react";
import {
  AudioLines,
  Check,
  Coffee,
  CloudRain,
  ExternalLink,
  Flame,
  Pause,
  Pencil,
  Play,
  Plus,
  Radio,
  Square,
  Trash2,
  Trees,
  Volume2,
  VolumeX,
  Waves,
  Wind,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { AudioPreset } from "../../lib/focus";
import {
  BUILTIN_AUDIO_PRESETS,
  SOUNDS,
  patchFocusConfig,
  readFocusConfig,
} from "../../lib/focus";
import { useWorkspace } from "../../state/WorkspaceContext";
import { useFocusAudio } from "../../state/FocusAudioContext";
import { cn, errorMessage } from "../../lib/format";
import { Button, Card, ConfirmDialog, Field, Input, Modal, useToast } from "../../components/ui";
import FocusNav, { FOCUS_ACCENT } from "../../components/focus/FocusNav";

const SOUND_ICONS: Record<string, LucideIcon> = {
  rain: CloudRain,
  thunder: Zap,
  fireplace: Flame,
  forest: Trees,
  ocean: Waves,
  cafe: Coffee,
  white: Wind,
  brown: AudioLines,
};

function mixSummary(volumes: Record<string, number>): string {
  const active = SOUNDS.filter((s) => (volumes[s.id] ?? 0) > 0).map((s) => `${s.name} ${volumes[s.id]}%`);
  return active.length ? active.join(" · ") : "Silent mix";
}

export default function FocusAudioPage() {
  const { settings, saveSetting } = useWorkspace();
  const { toast } = useToast();
  const audio = useFocusAudio();
  const config = readFocusConfig(settings);

  const [presetName, setPresetName] = useState("");
  const [renameTarget, setRenameTarget] = useState<AudioPreset | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<AudioPreset | null>(null);
  const [spotifyDraft, setSpotifyDraft] = useState(config.spotifyUrl);
  const [savingSpotify, setSavingSpotify] = useState(false);

  const activeCount = audio.playing.length;
  const customPresets = audio.presets;
  const spotifyUrl = config.spotifyUrl;
  const spotifyValid = /^https?:\/\/\S+$/i.test(spotifyUrl.trim());

  const currentMixKey = useMemo(() => JSON.stringify(audio.volumes), [audio.volumes]);

  const createPreset = async () => {
    const name = presetName.trim();
    if (!name) {
      toast("Give the audio preset a name.", "info");
      return;
    }
    if (Object.values(audio.volumes).every((v) => v <= 0)) {
      toast("Set at least one sound volume above zero first.", "info");
      return;
    }
    try {
      await audio.savePreset(name);
      setPresetName("");
      toast(`Audio preset “${name}” saved.`);
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const confirmRename = async () => {
    if (!renameTarget) return;
    const name = renameValue.trim();
    if (!name) return;
    try {
      await audio.renamePreset(renameTarget.id, name);
      setRenameTarget(null);
      toast("Audio preset renamed.");
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await audio.deletePreset(deleteTarget.id);
      toast(`Removed “${deleteTarget.name}”.`);
      setDeleteTarget(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const saveSpotify = async () => {
    const url = spotifyDraft.trim().slice(0, 500);
    if (url && !/^https?:\/\/\S+$/i.test(url)) {
      toast("Enter a full link starting with https://", "error");
      return;
    }
    setSavingSpotify(true);
    try {
      await patchFocusConfig(saveSetting, settings, { spotifyUrl: url });
      toast(url ? "External music link saved." : "External music link removed.");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSavingSpotify(false);
    }
  };

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-[26px] font-bold tracking-[-0.02em] text-ink-50 sm:text-[30px]"><DecodeText text="Audio Control Centre" /></h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-400">Layer ambient sounds under your focus sessions. Each sound has its own level, any number can play together, and audio keeps running while you move around the planner.</p>
      </div>
      <FocusNav className="mb-5" />

      {/* master bar */}
      <Card className="mb-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl" style={{ background: "color-mix(in srgb, var(--color-accent) 12%, transparent)", color: FOCUS_ACCENT }}>
              {activeCount > 0 ? <Volume2 size={20} /> : <AudioLines size={20} />}
            </span>
            <div>
              <p className="text-sm font-semibold text-ink-100">
                {activeCount > 0 ? `${activeCount} ambient ${activeCount === 1 ? "sound" : "sounds"} playing` : "Ambient audio is silent"}
              </p>
              <p className="mt-0.5 text-[11px] text-ink-500">
                {activeCount > 0 ? SOUNDS.filter((s) => audio.playing.includes(s.id)).map((s) => s.name).join(" · ") : "Press play on any sound below, or apply a preset."}
                {audio.muted && activeCount > 0 ? " · muted" : ""}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={audio.toggleMute}
              className={cn("inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition", audio.muted ? "border-rose/40 bg-rose/10 text-rose" : "border-white/[0.1] bg-white/[0.04] text-ink-200 hover:bg-white/[0.08]")}
              aria-pressed={audio.muted}
            >
              {audio.muted ? <VolumeX size={14} /> : <Volume2 size={14} />} {audio.muted ? "Muted" : "Mute all"}
            </button>
            <div className="flex min-w-[190px] flex-1 items-center gap-2.5">
              <span className="text-[11px] text-ink-500">Master</span>
              <input
                type="range"
                min={0}
                max={100}
                value={audio.master}
                onChange={(e) => audio.setMaster(Number(e.target.value))}
                className="focus-range flex-1"
                style={{ ["--range-accent" as string]: FOCUS_ACCENT }}
                aria-label="Master volume"
              />
              <span className="w-9 text-right text-[11px] tabular-nums text-ink-300">{audio.master}%</span>
            </div>
            <Button variant="secondary" size="sm" disabled={activeCount === 0} icon={<Square size={13} />} onClick={audio.stopAll}>Stop all</Button>
          </div>
        </div>
      </Card>

      <div className="grid gap-5 xl:grid-cols-[1.3fr_0.7fr]">
        {/* sound library */}
        <Card>
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-ink-200">Ambient sound library</h2>
              <p className="mt-0.5 text-[11px] text-ink-500">All sounds are generated locally with Web Audio. They need no downloads and work offline.</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {SOUNDS.map((sound) => {
              const Icon = SOUND_ICONS[sound.id] ?? AudioLines;
              const playing = audio.playing.includes(sound.id);
              const volume = audio.volumes[sound.id] ?? 0;
              return (
                <div
                  key={sound.id}
                  className={cn("rounded-2xl border p-4 transition-colors", playing ? "border-white/[0.18] bg-white/[0.05]" : "border-white/[0.06] bg-white/[0.02] hover:border-white/[0.12]")}
                >
                  <div className="flex items-start gap-3">
                    <button
                      onClick={() => audio.toggleSound(sound.id)}
                      aria-label={`${playing ? "Pause" : "Play"} ${sound.name}`}
                      aria-pressed={playing}
                      className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition active:scale-95", playing ? "border-transparent text-ink-950" : "border-white/[0.12] bg-white/[0.04] text-ink-200 hover:bg-white/[0.1]")}
                      style={playing ? { background: FOCUS_ACCENT } : undefined}
                    >
                      {playing ? <Pause size={17} /> : <Play size={17} />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 text-sm font-semibold text-ink-100">
                        <Icon size={14} style={{ color: playing ? FOCUS_ACCENT : undefined }} className={playing ? "" : "text-ink-400"} />
                        {sound.name}
                        {playing && <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-amber/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber">Live</span>}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-ink-500">{sound.description}</p>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center gap-2.5">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={volume}
                      onChange={(e) => audio.setVolume(sound.id, Number(e.target.value))}
                      className="focus-range flex-1"
                      style={{ ["--range-accent" as string]: FOCUS_ACCENT }}
                      aria-label={`${sound.name} volume`}
                    />
                    <span className="w-9 text-right text-[11px] tabular-nums text-ink-400">{volume}%</span>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-4 text-[11px] leading-relaxed text-ink-500">
            Browsers only allow sound after a click or tap, so nothing plays automatically when the page loads. Pressing play on a sound with 0% volume sets it to 55%.
          </p>
        </Card>

        <div className="space-y-5">
          {/* presets */}
          <Card>
            <h2 className="text-sm font-semibold text-ink-200">Audio presets</h2>
            <p className="mt-0.5 text-[11px] text-ink-500">A preset sets every sound level at once and starts the mix.</p>

            <div className="mt-4">
              <p className="section-title mb-2">Built-in mixes</p>
              <div className="grid gap-2">
                {BUILTIN_AUDIO_PRESETS.map((preset) => (
                  <div key={preset.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-ink-100">{preset.name}</p>
                      <p className="truncate text-[11px] text-ink-500">{mixSummary(preset.volumes)}</p>
                    </div>
                    <Button size="sm" variant="secondary" className="shrink-0 px-3 py-1.5 text-[11px]" onClick={() => { audio.applyMix(preset.volumes); toast(`Applied audio preset “${preset.name}”.`); }}>Apply</Button>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-5 border-t border-white/[0.06] pt-4">
              <p className="section-title mb-2">Your mixes</p>
              <div className="flex gap-2">
                <Input value={presetName} onChange={(e) => setPresetName(e.target.value)} placeholder="Save current mix as…" maxLength={60} onKeyDown={(e) => { if (e.key === "Enter") void createPreset(); }} aria-label="New audio preset name" />
                <Button icon={<Plus size={14} />} onClick={() => void createPreset()}>Save</Button>
              </div>
              <p className="mt-1.5 truncate text-[11px] text-ink-500">Current: {mixSummary(audio.volumes)}</p>
              {customPresets.length === 0 ? (
                <p className="mt-3 rounded-xl border border-dashed border-white/[0.08] px-3 py-4 text-center text-[11px] text-ink-500">Your saved mixes appear here.</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {customPresets.map((preset) => {
                    const active = JSON.stringify(preset.volumes) === currentMixKey;
                    return (
                      <div key={preset.id} className={cn("flex items-center gap-2 rounded-xl border px-3 py-2.5", active ? "border-white/25 bg-white/[0.05]" : "border-white/[0.06] bg-white/[0.02]")}>
                        <div className="min-w-0 flex-1">
                          <p className="flex items-center gap-1.5 truncate text-[13px] font-medium text-ink-100">{preset.name}{active && <Check size={12} className="text-teal" />}</p>
                          <p className="truncate text-[11px] text-ink-500">{mixSummary(preset.volumes)}</p>
                        </div>
                        <Button size="sm" variant="secondary" className="shrink-0 px-3 py-1.5 text-[11px]" onClick={() => { audio.applyMix(preset.volumes); toast(`Applied audio preset “${preset.name}”.`); }}>Apply</Button>
                        <button onClick={() => { setRenameTarget(preset); setRenameValue(preset.name); }} className="rounded-lg p-1.5 text-ink-400 transition hover:bg-white/[0.06] hover:text-ink-100" aria-label={`Rename ${preset.name}`} title="Rename"><Pencil size={13} /></button>
                        <button onClick={() => setDeleteTarget(preset)} className="rounded-lg p-1.5 text-ink-400 transition hover:bg-rose/10 hover:text-rose" aria-label={`Delete ${preset.name}`} title="Delete"><Trash2 size={13} /></button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </Card>

          {/* spotify / external music */}
          <Card>
            <div className="flex items-center gap-2">
              <Radio size={15} className="text-teal" />
              <h2 className="text-sm font-semibold text-ink-200">External music (optional)</h2>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-ink-500">
              Focus Studio does not embed Spotify or pretend to control its playback. Spotify playback needs the Spotify Web Playback SDK, a Spotify Premium account and your own Spotify developer credentials; this local build ships without them.
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-ink-500">
              You can still keep a playlist, album or focus track link here and open it in Spotify when you want music with your ambient mix. The link is saved in your workspace settings and travels with backups.
            </p>
            <div className="mt-3 space-y-2.5">
              <Field label="Playlist or album link">
                <Input value={spotifyDraft} onChange={(e) => setSpotifyDraft(e.target.value)} placeholder="https://open.spotify.com/playlist/…" maxLength={500} />
              </Field>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" loading={savingSpotify} onClick={() => void saveSpotify()}>Save link</Button>
                {spotifyValid && (
                  <a href={spotifyUrl} target="_blank" rel="noreferrer" className="btn-secondary px-3 py-1.5 text-xs">
                    <ExternalLink size={13} /> Open in Spotify
                  </a>
                )}
              </div>
            </div>
          </Card>
        </div>
      </div>

      <Modal
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title="Rename audio preset"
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
        title="Delete this audio preset?"
        message={<>“{deleteTarget?.name}” will be removed. Your current sound levels stay as they are.</>}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
