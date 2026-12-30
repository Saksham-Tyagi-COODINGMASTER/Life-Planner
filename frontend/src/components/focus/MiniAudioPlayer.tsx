import { Link } from "react-router-dom";
import { SlidersHorizontal, Square, Volume2, VolumeX } from "lucide-react";
import { useFocusAudio } from "../../state/FocusAudioContext";
import { SOUNDS } from "../../lib/focus";

/**
 * Persistent ambient audio mini-player. It stays visible in the bottom-right
 * corner of every planner page while at least one ambient sound is playing,
 * so background audio is always one click from pause or mute.
 */
export default function MiniAudioPlayer() {
  const { playing, muted, toggleMute, stopAll, master } = useFocusAudio();
  if (playing.length === 0) return null;
  const names = SOUNDS.filter((s) => playing.includes(s.id)).map((s) => s.name);
  const label = names.length <= 3 ? names.join(" · ") : `${names.slice(0, 2).join(" · ")} +${names.length - 2}`;
  return (
    <div
      className="fixed bottom-4 right-4 z-[60] flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-2xl border border-white/[0.09] bg-ink-900/95 py-2.5 pl-3.5 pr-2.5 shadow-[0_20px_50px_rgba(0,0,0,0.6)] backdrop-blur-xl animate-fade-up"
      role="region"
      aria-label="Ambient audio mini player"
    >
      <span className="flex h-5 w-6 shrink-0 items-end justify-center gap-[3px]" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className={muted ? "h-3 w-[3px] rounded-full bg-ink-500" : "focus-audio-bar w-[3px] rounded-full bg-amber"}
            style={muted ? undefined : { height: `${[14, 20, 11, 17][i]}px`, animationDelay: `${i * 0.16}s`, background: "#ffb86b" }}
          />
        ))}
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs font-semibold text-ink-100">Ambient · {playing.length} {playing.length === 1 ? "sound" : "sounds"}</p>
        <p className="max-w-[170px] truncate text-[11px] text-ink-500">{muted ? "Muted" : `${label} · volume ${master}%`}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <button
          onClick={toggleMute}
          className="rounded-lg p-2 text-ink-300 transition hover:bg-white/[0.07] hover:text-ink-50"
          aria-label={muted ? "Unmute ambient audio" : "Mute ambient audio"}
          title={muted ? "Unmute" : "Mute"}
        >
          {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>
        <button
          onClick={stopAll}
          className="rounded-lg p-2 text-ink-300 transition hover:bg-rose/15 hover:text-rose"
          aria-label="Stop all ambient sounds"
          title="Stop all sounds"
        >
          <Square size={15} />
        </button>
        <Link
          to="/app/focus/audio"
          className="rounded-lg p-2 text-ink-300 transition hover:bg-white/[0.07] hover:text-ink-50"
          aria-label="Open the audio control centre"
          title="Audio control centre"
        >
          <SlidersHorizontal size={16} />
        </Link>
      </div>
    </div>
  );
}
