import { useEffect, useState } from "react";

/** Sections a person can switch off. Overview and System are always shown. */
export const SECTIONS: Array<[string, string]> = [
  ["Plan", "Daily, monthly, yearly and calendar"],
  ["Growth", "Coding, academics, projects, competitions"],
  ["Life", "Expenses, workout and sports"],
  ["Memories", "World map and photo of the month"],
  ["Studio", "Focus and YouTube"],
];

function read(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem("lp-sections") || "null");
    if (Array.isArray(saved)) return saved;
  } catch { /* storage unavailable or unreadable */ }
  return SECTIONS.map(([name]) => name);
}

export function saveSections(list: string[]) {
  try { localStorage.setItem("lp-sections", JSON.stringify(list)); } catch { /* storage unavailable */ }
  window.dispatchEvent(new Event("lp-sections"));
}

export function useSections() {
  const [chosen, setChosen] = useState(read);
  useEffect(() => {
    const sync = () => setChosen(read());
    window.addEventListener("lp-sections", sync);
    return () => window.removeEventListener("lp-sections", sync);
  }, []);
  const isOn = (name: string) => !["Growth", "Life", "Memories", "Studio"].includes(name) && !SECTIONS.some(([s]) => s === name) || chosen.includes(name);
  return { chosen, isOn };
}
