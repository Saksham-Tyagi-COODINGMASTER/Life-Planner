import { useState } from "react";
import { Check, Palette } from "lucide-react";
import { Card } from "./ui";

const PALETTES = [
  { id: "signal", name: "Signal Red", shades: "The original black and red", colors: ["#050505", "#181818", "#e5242a", "#dedede", "#ffffff"] },
  { id: "frost", name: "Frost", shades: "Frost navy, deep winter blue, icy steel, frost mist, snow white", colors: ['#0b1730', '#1e3a6e', '#7d9bb8', '#c9dbe8', '#f8fbff'] },
  { id: "pine", name: "Pine Shadow", shades: "Pine shadow, evergreen, snow sage, pine mist, dark wood", colors: ['#0f1c16', '#2f5d46', '#9db4a0', '#d3ded5', '#3b2a20'] },
  { id: "violet", name: "Night Violet", shades: "Night violet, winter lavender, ice lilac, pale violet, snow white", colors: ['#17102b', '#8f7cc4', '#c9bdea', '#e6e0f5', '#fbfaff'] },
  { id: "cashmere", name: "Cashmere", shades: "Cashmere brown, warm taupe, soft cashmere, cream knit, clean white", colors: ['#3a2a21', '#8a7362', '#bfa993', '#e9dfd0', '#fffdfa'] },
  { id: "terminal", name: "Terminal", shades: "Terminal green, screen black, pixel blue, static gray, system white", colors: ['#33ff66', '#050805', '#2f6bff', '#8a8f94', '#f2f5f2'] },
  { id: "motel", name: "Neon Motel", shades: "Motel pink, space blue, sunset orange, cream sign, night sky", colors: ['#ff6f9f', '#23307a', '#ff8a3d', '#f6e7c1', '#0d1030'] },
  { id: "mars", name: "Mars Base", shades: "Mars rust, dust orange, space cream, alien green, black void", colors: ['#b3471f', '#e08a45', '#f3e3c8', '#7ed957', '#07060a'] },
];

export function PalettePicker() {
  const [active, setActive] = useState(document.documentElement.dataset.palette || "signal");
  const choose = (id: string) => {
    setActive(id);
    if (id === "signal") delete document.documentElement.dataset.palette;
    else document.documentElement.dataset.palette = id;
    try { localStorage.setItem("lp-palette", id); } catch { /* storage unavailable */ }
  };
  return (
    <Card>
      <div className="mb-4 flex items-center gap-2">
        <Palette size={16} className="text-accent-bright" />
        <h2 className="text-sm font-semibold text-ink-200">Colour palette</h2>
        <span className="ml-auto text-[11px] text-ink-500">8 themes</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {PALETTES.map((p) => (
          <button key={p.id} type="button" aria-pressed={active === p.id} onClick={() => choose(p.id)}
            className={`rounded-xl border p-3 text-left ${active === p.id ? "border-accent ring-2 ring-accent/40" : "border-ink-700 hover:border-ink-500"}`}>
            <span className="flex h-8 overflow-hidden rounded-lg">
              {p.colors.map((c) => <span key={c} className="flex-1" style={{ background: c }} />)}
            </span>
            <span className="mt-2 flex items-center justify-between text-sm font-semibold text-ink-100">
              {p.name} {active === p.id && <Check size={15} />}
            </span>
            <span className="block text-xs text-ink-400">{p.shades}</span>
          </button>
        ))}
      </div>
    </Card>
  );
}
