import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ambientEngine } from "../lib/ambient";
import {
  SOUND_IDS,
  newId,
  patchFocusConfig,
  readFocusConfig,
  type AudioConfig,
  type AudioPreset,
} from "../lib/focus";
import { useWorkspace } from "./WorkspaceContext";

interface FocusAudioValue {
  /** Per-sound levels 0-100. */
  volumes: Record<string, number>;
  master: number;
  muted: boolean;
  /** Sound ids currently playing. */
  playing: string[];
  presets: AudioPreset[];
  toggleSound: (id: string) => void;
  stopAll: () => void;
  toggleMute: () => void;
  setMaster: (value: number) => void;
  setVolume: (id: string, value: number) => void;
  applyMix: (volumes: Record<string, number>) => void;
  /** Start/stop sounds to match the given volumes without saving them (used by presets). */
  startMix: (volumes: Record<string, number>) => void;
  savePreset: (name: string) => Promise<void>;
  renamePreset: (id: string, name: string) => Promise<void>;
  deletePreset: (id: string) => Promise<void>;
}

const FocusAudioContext = createContext<FocusAudioValue | null>(null);

function normalizeMix(raw: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of SOUND_IDS) {
    const value = Number(raw[id]);
    out[id] = Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : 0;
  }
  return out;
}

/**
 * Owns ambient audio playback for the whole app. Levels and presets are stored
 * in the `focus_studio` workspace setting; which sounds are currently playing
 * is session state (browsers block autoplay after a reload).
 */
export function FocusAudioProvider({ children }: { children: ReactNode }) {
  const { settings, saveSetting } = useWorkspace();
  const config = readFocusConfig(settings);
  const audio = config.audio;

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [playing, setPlaying] = useState<string[]>([]);
  const playingRef = useRef<string[]>([]);
  playingRef.current = playing;

  const [volumes, setVolumesState] = useState<Record<string, number>>(audio.volumes);
  const [master, setMasterState] = useState<number>(audio.master);
  const [muted, setMutedState] = useState<boolean>(audio.muted);
  const [presets, setPresets] = useState<AudioPreset[]>(audio.presets);

  // Keep local controls in sync when settings change (preset applied, backup import, another page).
  const audioKey = JSON.stringify(audio);
  useEffect(() => {
    const latest = readFocusConfig(settingsRef.current).audio;
    setVolumesState(latest.volumes);
    setMasterState(latest.master);
    setMutedState(latest.muted);
    setPresets(latest.presets);
    volumesRef.current = latest.volumes;
    mutedRef.current = latest.muted;
  }, [audioKey]);

  // Push master/mute to the engine.
  useEffect(() => {
    ambientEngine.setMaster(master / 100);
    ambientEngine.setMuted(muted);
  }, [master, muted]);

  // Push per-sound levels for sounds that are playing.
  const volumesKey = JSON.stringify(volumes);
  useEffect(() => {
    for (const id of playingRef.current) ambientEngine.setVolume(id, (volumes[id] ?? 0) / 100);
  }, [volumesKey, playing]);

  // Stop everything when the provider unmounts.
  useEffect(() => () => ambientEngine.stopAll(), []);

  const pendingRef = useRef<Partial<AudioConfig>>({});
  const saveTimer = useRef<number | null>(null);

  const commit = useCallback(
    async (patch: Partial<AudioConfig>) => {
      const base = readFocusConfig(settingsRef.current);
      const nextAudio: AudioConfig = { ...base.audio, ...patch };
      try {
        await patchFocusConfig(saveSetting, settingsRef.current, { audio: nextAudio });
      } catch {
        /* the next successful change retries the save */
      }
    },
    [saveSetting],
  );

  const persist = useCallback(
    (patch: Partial<AudioConfig>, immediate = false) => {
      pendingRef.current = { ...pendingRef.current, ...patch };
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      if (immediate) {
        const merged = pendingRef.current;
        pendingRef.current = {};
        saveTimer.current = null;
        void commit(merged);
      } else {
        saveTimer.current = window.setTimeout(() => {
          const merged = pendingRef.current;
          pendingRef.current = {};
          saveTimer.current = null;
          void commit(merged);
        }, 450);
      }
    },
    [commit],
  );

  const volumesRef = useRef(volumes);
  volumesRef.current = volumes;

  const setVolume = useCallback(
    (id: string, value: number) => {
      const level = Math.min(100, Math.max(0, Math.round(value)));
      const next = { ...volumesRef.current, [id]: level };
      volumesRef.current = next;
      setVolumesState(next);
      persist({ volumes: next });
    },
    [persist],
  );

  const setMaster = useCallback(
    (value: number) => {
      const level = Math.min(100, Math.max(0, Math.round(value)));
      setMasterState(level);
      persist({ master: level, muted: level === 0 ? true : false });
      if (level > 0) persist({ muted: false });
    },
    [persist],
  );

  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const toggleMute = useCallback(() => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMutedState(next);
    persist({ muted: next }, true);
  }, [persist]);

  const play = useCallback(
    (id: string) => {
      if (playingRef.current.includes(id)) return;
      let level = volumes[id] ?? 0;
      if (level <= 0) {
        level = 55;
        setVolume(id, level);
      }
      const ok = ambientEngine.start(id, level / 100);
      if (!ok) return;
      setPlaying((prev) => (prev.includes(id) ? prev : [...prev, id]));
    },
    [setVolume, volumes],
  );

  const stop = useCallback((id: string) => {
    ambientEngine.stop(id);
    setPlaying((prev) => prev.filter((item) => item !== id));
  }, []);

  const toggleSound = useCallback(
    (id: string) => {
      if (playingRef.current.includes(id)) stop(id);
      else play(id);
    },
    [play, stop],
  );

  const stopAll = useCallback(() => {
    ambientEngine.stopAll();
    setPlaying([]);
  }, []);

  const applyMix = useCallback(
    (raw: Record<string, number>) => {
      const next = normalizeMix(raw);
      setVolumesState(next);
      persist({ volumes: next }, true);
      // Stop sounds that are not part of the mix, start the ones that are.
      for (const id of playingRef.current) {
        if (!next[id]) {
          ambientEngine.stop(id);
        }
      }
      const nextPlaying: string[] = [];
      for (const id of SOUND_IDS) {
        if (next[id] > 0) {
          if (playingRef.current.includes(id)) {
            ambientEngine.setVolume(id, next[id] / 100);
            nextPlaying.push(id);
          } else if (ambientEngine.start(id, next[id] / 100)) {
            nextPlaying.push(id);
          }
        }
      }
      setPlaying(nextPlaying);
    },
    [persist],
  );

  const startMix = useCallback((raw: Record<string, number>) => {
    const mix = normalizeMix(raw);
    for (const id of playingRef.current) {
      if (!mix[id]) ambientEngine.stop(id);
    }
    const nextPlaying: string[] = [];
    for (const id of SOUND_IDS) {
      if (mix[id] > 0) {
        if (playingRef.current.includes(id) || ambientEngine.start(id, mix[id] / 100)) nextPlaying.push(id);
      }
    }
    playingRef.current = nextPlaying;
    setPlaying(nextPlaying);
  }, []);

  const savePreset = useCallback(
    async (name: string) => {
      const trimmed = name.trim().slice(0, 60);
      if (!trimmed) return;
      const base = readFocusConfig(settingsRef.current).audio;
      const nextPresets = [...base.presets, { id: newId("audio"), name: trimmed, volumes: normalizeMix(volumes) }];
      setPresets(nextPresets);
      await commit({ presets: nextPresets });
    },
    [commit, volumes],
  );

  const renamePreset = useCallback(
    async (id: string, name: string) => {
      const trimmed = name.trim().slice(0, 60);
      if (!trimmed) return;
      const nextPresets = presets.map((p) => (p.id === id ? { ...p, name: trimmed } : p));
      setPresets(nextPresets);
      await commit({ presets: nextPresets });
    },
    [commit, presets],
  );

  const deletePreset = useCallback(
    async (id: string) => {
      const nextPresets = presets.filter((p) => p.id !== id);
      setPresets(nextPresets);
      await commit({ presets: nextPresets });
    },
    [commit, presets],
  );

  const value = useMemo<FocusAudioValue>(
    () => ({
      volumes,
      master,
      muted,
      playing,
      presets,
      toggleSound,
      stopAll,
      toggleMute,
      setMaster,
      setVolume,
      applyMix,
      startMix,
      savePreset,
      renamePreset,
      deletePreset,
    }),
    [volumes, master, muted, playing, presets, toggleSound, stopAll, toggleMute, setMaster, setVolume, applyMix, startMix, savePreset, renamePreset, deletePreset],
  );

  return <FocusAudioContext.Provider value={value}>{children}</FocusAudioContext.Provider>;
}

export function useFocusAudio(): FocusAudioValue {
  const ctx = useContext(FocusAudioContext);
  if (!ctx) throw new Error("useFocusAudio must be used inside FocusAudioProvider");
  return ctx;
}
