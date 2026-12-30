import { useEffect, useState } from "react";
import { FONT_STACK, formatSeconds, pad2, type ClockStyle, type FontKey, type VisualConfig } from "../../lib/focus";

interface ClockDisplayProps {
  /** Whole seconds to display (clock: seconds since midnight; timer: remaining; stopwatch: elapsed). */
  seconds: number;
  /** Optional text override (for stopwatch tenths). */
  text?: string;
  mode: "clock" | "timer" | "stopwatch";
  clockStyle: ClockStyle;
  fontFamily: FontKey;
  /** Base font size in px. */
  size: number;
  accent: string;
  /** Countdown progress 0..1, used by the ring style. */
  progress?: number;
  showHours?: boolean;
  /** Cap for the analog/ring dial size in px (used by small thumbnails). */
  dialMax?: number;
  /** Minimum for the analog/ring dial size in px. */
  dialMin?: number;
  className?: string;
}

function dialAngles(seconds: number, mode: ClockDisplayProps["mode"]): { hour: number; minute: number; second: number } {
  const s = Math.max(0, seconds);
  if (mode === "clock") {
    return {
      hour: ((s % 43200) / 43200) * 360,
      minute: ((s % 3600) / 3600) * 360,
      second: ((s % 60) / 60) * 360,
    };
  }
  // Timer / stopwatch: one full dial every 60 minutes, like a mechanical timer.
  return {
    hour: ((s % 43200) / 43200) * 360,
    minute: ((s % 3600) / 3600) * 360,
    second: ((s % 60) / 60) * 360,
  };
}

function AnalogDial({ seconds, mode, accent, px }: { seconds: number; mode: ClockDisplayProps["mode"]; accent: string; px: number }) {
  const { hour, minute, second } = dialAngles(seconds, mode);
  const ticks = [];
  for (let i = 0; i < 60; i += 1) {
    const major = i % 5 === 0;
    const angle = (i / 60) * Math.PI * 2;
    const outer = 88;
    const inner = major ? 78 : 82.5;
    ticks.push(
      <line
        key={i}
        x1={100 + Math.sin(angle) * inner}
        y1={100 - Math.cos(angle) * inner}
        x2={100 + Math.sin(angle) * outer}
        y2={100 - Math.cos(angle) * outer}
        stroke={major ? "rgba(255,255,255,0.55)" : "rgba(255,255,255,0.22)"}
        strokeWidth={major ? 2.2 : 1}
        strokeLinecap="round"
      />,
    );
  }
  return (
    <svg viewBox="0 0 200 200" style={{ width: px, height: px }} role="img" aria-label={`Analog ${mode === "clock" ? "clock" : "timer"}`}>
      <circle cx="100" cy="100" r="92" fill="rgba(8,10,18,0.42)" stroke="rgba(255,255,255,0.12)" strokeWidth="1.5" />
      {ticks}
      <g transform={`rotate(${hour} 100 100)`}>
        <line x1="100" y1="108" x2="100" y2="56" stroke="rgba(255,255,255,0.92)" strokeWidth="5.2" strokeLinecap="round" />
      </g>
      <g transform={`rotate(${minute} 100 100)`}>
        <line x1="100" y1="112" x2="100" y2="34" stroke="rgba(255,255,255,0.92)" strokeWidth="3.4" strokeLinecap="round" />
      </g>
      <g transform={`rotate(${second} 100 100)`}>
        <line x1="100" y1="118" x2="100" y2="28" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
      </g>
      <circle cx="100" cy="100" r="4.6" fill={accent} />
      <circle cx="100" cy="100" r="1.8" fill="#0b0d12" />
    </svg>
  );
}

function FlipTiles({ text, size, fontFamily }: { text: string; size: number; fontFamily: FontKey }) {
  const chars = Array.from(text);
  return (
    <div className="flex items-center justify-center" style={{ gap: size * 0.06, fontFamily: FONT_STACK[fontFamily] }} aria-label={text}>
      {chars.map((char, index) =>
        char === ":" || char === "." ? (
          <span
            key={`${char}-${index}`}
            className="inline-flex flex-col items-center justify-center font-bold text-white/80"
            style={{ fontSize: size * 0.7, lineHeight: 1, width: size * 0.24 }}
            aria-hidden="true"
          >
            {char === "." ? "·" : ":"}
          </span>
        ) : (
          <span
            key={`${char}-${index}`}
            className="focus-flip-tile font-bold tabular-nums text-white/95"
            style={{ fontSize: size, lineHeight: 1, padding: `${size * 0.12}px ${size * 0.16}px`, minWidth: size * 0.72 }}
            aria-hidden="true"
          >
            {char}
          </span>
        ),
      )}
    </div>
  );
}

export default function ClockDisplay({
  seconds,
  text,
  mode,
  clockStyle,
  fontFamily,
  size,
  accent,
  progress = 0,
  showHours = false,
  dialMax = 420,
  dialMin,
  className,
}: ClockDisplayProps) {
  const safeSeconds = Math.max(0, seconds);
  const defaultText =
    mode === "clock"
      ? `${pad2(Math.floor(safeSeconds / 3600) % 24)}:${pad2(Math.floor((safeSeconds % 3600) / 60))}:${pad2(safeSeconds % 60)}`
      : formatSeconds(safeSeconds, { round: mode === "timer" ? "up" : "down", forceHours: showHours });
  const display = text ?? defaultText;

  if (clockStyle === "analog") {
    const px = Math.min(dialMax, Math.max(dialMin ?? 170, Math.round(size * 3.1)));
    return (
      <div className={className}>
        <AnalogDial seconds={safeSeconds} mode={mode} accent={accent} px={px} />
      </div>
    );
  }

  if (clockStyle === "ring") {
    const px = Math.min(dialMax, Math.max(dialMin ?? 190, Math.round(size * 3.3)));
    const r = 86;
    const circumference = 2 * Math.PI * r;
    const clamped = Math.max(0, Math.min(1, progress));
    return (
      <div className={`relative inline-flex items-center justify-center ${className ?? ""}`} style={{ width: px, height: px }}>
        <svg viewBox="0 0 200 200" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden="true">
          <circle cx="100" cy="100" r={r} fill="rgba(8,10,18,0.4)" stroke="rgba(255,255,255,0.09)" strokeWidth="5.5" />
          <circle
            cx="100"
            cy="100"
            r={r}
            fill="none"
            stroke={accent}
            strokeWidth="5.5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - clamped)}
            style={{ transition: "stroke-dashoffset 0.3s linear" }}
          />
        </svg>
        <span
          className="relative font-bold tabular-nums leading-none text-white/95"
          style={{ fontFamily: FONT_STACK[fontFamily], fontSize: Math.max(22, size * 0.44), letterSpacing: "-0.02em", textShadow: "0 2px 24px rgba(0,0,0,0.5)" }}
        >
          {display}
        </span>
      </div>
    );
  }

  if (clockStyle === "flip") {
    const text2 = mode === "clock" && !text ? `${pad2(Math.floor(safeSeconds / 3600) % 24)}:${pad2(Math.floor((safeSeconds % 3600) / 60))}` : display;
    return (
      <div className={className}>
        <FlipTiles text={text2} size={size * 0.82} fontFamily={fontFamily} />
      </div>
    );
  }

  if (clockStyle === "minimal") {
    return (
      <div
        className={`tabular-nums leading-none text-white/95 ${className ?? ""}`}
        style={{
          fontFamily: FONT_STACK[fontFamily],
          fontSize: size,
          fontWeight: 200,
          letterSpacing: "0.035em",
          textShadow: "0 4px 40px rgba(0,0,0,0.45)",
        }}
      >
        {display}
      </div>
    );
  }

  // digital
  return (
    <div
      className={`tabular-nums leading-none text-white/95 ${className ?? ""}`}
      style={{
        fontFamily: FONT_STACK[fontFamily],
        fontSize: size,
        fontWeight: 700,
        letterSpacing: "-0.03em",
        textShadow: "0 4px 40px rgba(0,0,0,0.5)",
      }}
    >
      {display}
    </div>
  );
}

/** Live local clock using the chosen clock style. */
export function ClockWidget({ visual, size, showDate = true }: { visual: VisualConfig; size?: number; showDate?: boolean }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const handle = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(handle);
  }, []);
  const seconds = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  const style: ClockStyle = visual.clockStyle === "ring" ? "digital" : visual.clockStyle;
  const px = size ?? Math.max(34, Math.min(92, Math.round(visual.fontSize * 0.78)));
  return (
    <div className="flex flex-col items-center gap-2">
      <ClockDisplay seconds={seconds} mode="clock" clockStyle={style} fontFamily={visual.fontFamily} size={px} accent={visual.accent} />
      {showDate && (
        <p className="text-[11px] font-medium uppercase tracking-[0.22em] text-white/55">
          {now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
        </p>
      )}
    </div>
  );
}
