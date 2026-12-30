import type { CSSProperties } from "react";
import { BG_BY_ID, type VisualConfig } from "../../lib/focus";

/**
 * Renders a Focus Studio environment background: built-in gradient, solid or
 * animated scene, custom gradient, uploaded image or uploaded video, followed
 * by brightness, blur and darkness overlay controls.
 */
export default function EnvironmentLayer({ visual, paused = false, still = false }: { visual: VisualConfig; paused?: boolean; still?: boolean }) {
  const bg = visual.background;
  const mediaFilter = `blur(${visual.blur}px) brightness(${visual.brightness}%)`;
  const fullBleed: CSSProperties = { position: "absolute", inset: visual.blur > 0 ? "-6%" : 0 };

  let layer: React.ReactNode;
  if (bg.type === "image" && bg.mediaId) {
    layer = (
      <img
        src={`/api/media/${bg.mediaId}/file`}
        alt=""
        aria-hidden="true"
        draggable={false}
        className={paused ? "h-full w-full object-cover" : "focus-bg-pan h-full w-full object-cover"}
        style={{ ...fullBleed, width: visual.blur > 0 ? "112%" : "100%", height: visual.blur > 0 ? "112%" : "100%", filter: mediaFilter }}
      />
    );
  } else if (bg.type === "video" && bg.mediaId) {
    // Small thumbnails show a poster-like gradient instead of loading the video again.
    layer = still ? (
      <div
        aria-hidden="true"
        className="h-full w-full"
        style={{ ...fullBleed, background: "linear-gradient(140deg, #0a0c12 0%, #1b2238 55%, #2b3554 100%)", filter: `brightness(${visual.brightness}%)` }}
      />
    ) : (
      <video
        key={bg.mediaId}
        src={`/api/media/${bg.mediaId}/file`}
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        aria-hidden="true"
        className="h-full w-full object-cover"
        style={{ ...fullBleed, width: visual.blur > 0 ? "112%" : "100%", height: visual.blur > 0 ? "112%" : "100%", filter: mediaFilter }}
      />
    );
  } else if (bg.type === "solid") {
    layer = <div aria-hidden="true" className="h-full w-full" style={{ ...fullBleed, background: bg.color ?? "#0b0d12", filter: `brightness(${visual.brightness}%)` }} />;
  } else if (bg.type === "gradient") {
    layer = (
      <div
        aria-hidden="true"
        className="h-full w-full"
        style={{
          ...fullBleed,
          background: `linear-gradient(${bg.angle ?? 145}deg, ${bg.from ?? "#0b0d12"}, ${bg.to ?? "#1f2740"})`,
          filter: `brightness(${visual.brightness}%)`,
        }}
      />
    );
  } else {
    const entry = BG_BY_ID[bg.id ?? ""] ?? BG_BY_ID.midnight;
    if (entry.kind === "animated") {
      layer = (
        <div
          aria-hidden="true"
          className={entry.className}
          style={{ ...fullBleed, filter: `brightness(${visual.brightness}%)` }}
        />
      );
    } else {
      layer = (
        <div
          aria-hidden="true"
          className={paused ? "h-full w-full" : "focus-bg-pan h-full w-full"}
          style={{ ...fullBleed, background: entry.css ?? "#0b0d12", filter: `brightness(${visual.brightness}%)` }}
        />
      );
    }
  }

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {layer}
      {/* darkness + vignette overlay */}
      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(120% 90% at 50% 40%, rgba(0,0,0,${(visual.overlay / 100) * 0.72}) 0%, rgba(0,0,0,${visual.overlay / 100}) 100%)`,
        }}
      />
    </div>
  );
}
