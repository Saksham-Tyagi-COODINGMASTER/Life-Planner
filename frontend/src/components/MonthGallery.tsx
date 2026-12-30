import { useEffect, useRef, useState } from "react";
import type * as T from "../lib/types";
import { useCollection } from "../lib/hooks";
import { formatMonth, monthKey, parseDate } from "../lib/format";
import { AuthenticatedImage } from "./ui";

const GAP = 10;
const mod = (n: number, m: number) => ((n % m) + m) % m;

export interface Tile { month: string; src?: string; title?: string; count: number }

/** Full-bleed canvas with momentum: drag or scroll any way, Home returns to the start. */
export function EndlessWall({ tiles, onPick }: { tiles: Tile[]; onPick: (month: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ x: 40, y: 20, speed: 0 });
  const [size, setSize] = useState({ w: 1200, h: 800 });
  const target = useRef({ x: 40, y: 20 });
  const drag = useRef({ x: 0, y: 0, vx: 0, vy: 0, moved: 0 });
  // About three tiles across, like the reference.
  const tileW = Math.round(Math.min(560, Math.max(250, size.w / 3)));
  const tileH = Math.round(tileW * 1.08);
  const W = tileW + GAP;
  const H = tileH + GAP;
  const push = (dx: number, dy: number) => { target.current.x += dx; target.current.y += dy; };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    const wheel = (e: WheelEvent) => { e.preventDefault(); push(-e.deltaX, -e.deltaY); };
    el.addEventListener("wheel", wheel, { passive: false });
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const tick = () => {
      setView((v) => {
        const dx = target.current.x - v.x;
        const dy = target.current.y - v.y;
        if (Math.abs(dx) + Math.abs(dy) < 0.4) return v.speed ? { ...v, speed: 0 } : v;
        const ease = still ? 1 : 0.09;
        return { x: v.x + dx * ease, y: v.y + dy * ease, speed: still ? 0 : Math.min(1, Math.hypot(dx, dy) / 500) };
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); el.removeEventListener("wheel", wheel); };
  }, []);

  const cols = Math.ceil(size.w / W) + 2;
  const rows = Math.ceil(size.h / H) + 2;
  const firstCol = Math.floor(-view.x / W) - 1;
  const firstRow = Math.floor(-view.y / H) - 1;
  const cells = Array.from({ length: cols * rows }, (_, i) => ({ c: firstCol + (i % cols), r: firstRow + Math.floor(i / cols) }));

  return (
    <div
      ref={ref}
      className="lp-wall"
      tabIndex={0}
      aria-label="Photo gallery. Drag or scroll in any direction. Arrow keys move, Home resets."
      onPointerDown={(e) => {
        drag.current = { x: e.clientX, y: e.clientY, vx: 0, vy: 0, moved: 0 };
        target.current = { x: view.x, y: view.y };
      }}
      onPointerMove={(e) => {
        if (!e.buttons) return;
        const d = drag.current;
        const vx = e.clientX - d.x;
        const vy = e.clientY - d.y;
        drag.current = { x: e.clientX, y: e.clientY, vx, vy, moved: d.moved + Math.abs(vx) + Math.abs(vy) };
        push(vx * 1.3, vy * 1.3);
      }}
      onPointerUp={() => push(drag.current.vx * 12, drag.current.vy * 12)}
      onKeyDown={(e) => {
        if (e.key === "Home") target.current = { x: 40, y: 20 };
        else if (e.key === "ArrowLeft") push(W, 0);
        else if (e.key === "ArrowRight") push(-W, 0);
        else if (e.key === "ArrowUp") push(0, H);
        else if (e.key === "ArrowDown") push(0, -H);
        else return;
        e.preventDefault();
      }}
    >
      <div className="absolute inset-0" style={{ transform: `scale(${1 - view.speed * 0.1})` }}>
        {cells.map(({ c, r }) => {
          const tile = tiles[mod(c + r * 5, tiles.length)];
          const left = c * W + view.x;
          const top = r * H + view.y;
          // Distance from the screen centre bends each tile, giving a curved wall.
          const nx = (left + tileW / 2 - size.w / 2) / size.w;
          const ny = (top + tileH / 2 - size.h / 2) / size.h;
          return (
            <button
              key={`${c}:${r}`}
              type="button"
              style={{ left, top, width: tileW, height: tileH, transform: `perspective(1400px) translateZ(${(nx * nx + ny * ny) * 70}px) rotateY(${-nx * 14}deg) rotateX(${ny * 14}deg)` }}
              onClick={(e) => { if (e.detail === 0 || drag.current.moved < 6) onPick(tile.month); }}
            >
              {tile.src ? <AuthenticatedImage src={tile.src} alt="" draggable={false} /> : <span className="lp-wall-blank">{formatMonth(tile.month, { month: "short" })}</span>}
              <span className="lp-wall-caption">
                <span className="truncate text-xl font-semibold">{formatMonth(tile.month)}</span>
                <span className="shrink-0 text-right text-[10px] uppercase leading-snug tracking-wider opacity-70">
                  <span className="block max-w-[150px] truncate">{tile.title ?? "No photo yet"}</span>
                  {tile.count > 1 && <span className="block">{tile.count} photos</span>}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Everything recorded in one month, gathered from the other modules. */
export function MonthActivity({ month }: { month: string }) {
  const tasks = useCollection<T.Task>("tasks");
  const focus = useCollection<T.FocusSession>("focus-sessions");
  const workouts = useCollection<T.Workout>("workouts");
  const problems = useCollection<T.CodingProblem>("coding-problems");
  const contests = useCollection<T.CodingContest>("coding-contests");
  const study = useCollection<T.StudySession>("study-sessions");
  const memories = useCollection<T.Memory>("memories");
  const money = useCollection<T.Transaction>("transactions");
  const competitions = useCollection<T.Competition>("competitions");
  const achievements = useCollection<T.Achievement>("achievements");
  const milestones = useCollection<T.Milestone>("milestones");

  const inMonth = (value: string | null | undefined) => {
    if (!value) return false;
    if (value.length === 10) return value.startsWith(month);
    const date = parseDate(value);
    return Boolean(date) && monthKey(date!) === month;
  };
  const studyMinutes = study.items.filter((s) => inMonth(s.date)).reduce((sum, s) => sum + s.minutes, 0);
  const spent = money.items.filter((t) => t.kind === "expense" && inMonth(t.date)).reduce((sum, t) => sum + t.amount, 0);
  const groups: Array<[string, string[]]> = [
    ["Tasks completed", tasks.items.filter((t) => t.completed && inMonth(t.completed_at)).map((t) => t.title)],
    ["Workouts", workouts.items.filter((w) => inMonth(w.date)).map((w) => w.name)],
    ["Problems solved", problems.items.filter((p) => p.status === "solved" && inMonth(p.date_solved)).map((p) => `${p.title} (${p.platform})`)],
    ["Contests", contests.items.filter((c) => inMonth(c.date)).map((c) => c.name)],
    ["Competitions", competitions.items.filter((c) => inMonth(c.start_date)).map((c) => c.name)],
    ["Achievements", achievements.items.filter((a) => inMonth(a.date)).map((a) => a.title)],
    ["Milestones done", milestones.items.filter((m) => inMonth(m.done_at)).map((m) => m.title)],
    ["Memories", memories.items.filter((m) => inMonth(m.date)).map((m) => m.title)],
  ];
  const sessions = focus.items.filter((s) => s.completed && inMonth(s.started_at)).length;
  const totals = [
    sessions && `${sessions} focus sessions`,
    studyMinutes && `${Math.round(studyMinutes / 6) / 10} study hours`,
    spent && `${spent.toLocaleString()} spent`,
  ].filter(Boolean);
  const all = [tasks, focus, workouts, problems, contests, study, memories, money, competitions, achievements, milestones];
  const loading = all.some((c) => c.loading);
  const failed = all.some((c) => c.error);
  const filled = groups.filter(([, list]) => list.length);

  return (
    <div className="space-y-3 text-sm">
      {loading && <p className="text-ink-400">Gathering this month…</p>}
      {failed && <p className="text-rose">Some records could not be loaded, so this list may be incomplete.</p>}
      {!loading && !failed && !filled.length && !totals.length && <p className="text-ink-400">Nothing else was recorded this month.</p>}
      {totals.length > 0 && <p className="text-ink-200">{totals.join(", ")}</p>}
      {filled.map(([label, list]) => (
        <details key={label} className="rounded-xl border border-white/[0.08] px-3 py-2">
          <summary className="cursor-pointer font-semibold text-ink-100">{label}: {list.length}</summary>
          <ul className="mt-2 space-y-1 text-ink-300">{list.map((item, i) => <li key={i}>{item}</li>)}</ul>
        </details>
      ))}
    </div>
  );
}
