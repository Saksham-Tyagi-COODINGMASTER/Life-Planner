import { Check } from "lucide-react";
import { SECTIONS } from "../lib/sections";

export function SectionPicker({ chosen, onChange }: { chosen: string[]; onChange: (next: string[]) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {SECTIONS.map(([name, text]) => {
        const on = chosen.includes(name);
        return (
          <button key={name} type="button" aria-pressed={on}
            onClick={() => onChange(on ? chosen.filter((n) => n !== name) : [...chosen, name])}
            className={`rounded-xl border p-4 text-left ${on ? "border-accent ring-2 ring-accent/40" : "border-ink-700"}`}>
            <span className="flex items-center justify-between font-semibold text-ink-50">{name}{on && <Check size={16} />}</span>
            <span className="mt-1 block text-xs text-ink-400">{text}</span>
          </button>
        );
      })}
    </div>
  );
}
