import { NavLink } from "react-router-dom";
import { AudioLines, BarChart3, Bookmark, Palette, Settings2, Timer } from "lucide-react";
import { cn } from "../../lib/format";

export const FOCUS_TABS = [
  { to: "/app/focus", label: "Focus", icon: Timer, end: true },
  { to: "/app/focus/environments", label: "Environments", icon: Palette },
  { to: "/app/focus/audio", label: "Audio", icon: AudioLines },
  { to: "/app/focus/presets", label: "Presets", icon: Bookmark },
  { to: "/app/focus/history", label: "History & Analytics", icon: BarChart3 },
  { to: "/app/focus/settings", label: "Settings", icon: Settings2 },
];

export const FOCUS_ACCENT = "var(--color-accent)";

/** Section navigation for Focus Studio (workspace, environments, audio, presets, history, settings). */
export default function FocusNav({ className }: { className?: string }) {
  return (
    <nav aria-label="Focus Studio sections" className={cn("no-scrollbar flex w-full gap-1 overflow-x-auto rounded-2xl border border-white/[0.06] bg-ink-900/70 p-1 xl:w-fit", className)}>
      {FOCUS_TABS.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end={tab.end}
          className={({ isActive }) =>
            cn(
              "flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all",
              isActive ? "text-[#fff] shadow-[0_8px_22px_-10px_var(--color-accent)]" : "text-ink-400 hover:bg-white/[0.05] hover:text-ink-100",
            )
          }
          style={({ isActive }) => (isActive ? { background: FOCUS_ACCENT } : undefined)}
        >
          <tab.icon size={14} />
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}
