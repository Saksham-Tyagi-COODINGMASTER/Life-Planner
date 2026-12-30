import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ThemeToggle } from "../components/effects";
import { useWorkspace } from "../state/WorkspaceContext";
import { useAuth } from "../state/AuthContext";

const CHAPTERS: Array<{ id: string; name: string; headline: string; about: string; items: Array<[string, string]> }> = [
  { id: "overview", name: "Overview", headline: "See where you stand.", about: "The home screen. Today’s tasks, deadlines, goals, projects and coming events sit together, so you know what to do next.", items: [
    ["Dashboard", "Your day at a glance, with a quick box to add a task."],
  ] },
  { id: "plan", name: "Plan", headline: "From today to the whole year.", about: "Write down what needs doing, give it a date, and zoom out whenever you want the bigger picture.", items: [
    ["Daily planner", "Tasks with priorities, due times and reminders."],
    ["Monthly planner", "Goals and reflections for the month."],
    ["Yearly planner", "The long view of your year."],
    ["Calendar", "Your events in one place, with optional Google Calendar sync."],
  ] },
  { id: "growth", name: "Growth", headline: "Proof that you are getting better.", about: "Track the work that compounds: code, classes, things you build and contests you enter.", items: [
    ["Coding progress", "LeetCode and Codeforces analytics, ratings and streaks."],
    ["Academics", "Courses, assignments, attendance and study hours."],
    ["Projects", "Milestones and deadlines."],
    ["Competitions", "Dates and results."],
  ] },
  { id: "life", name: "Life", headline: "The everyday numbers.", about: "Keep an eye on your money and your body without separate apps.", items: [
    ["Expenses", "Spending, budgets and savings goals."],
    ["Workout and sports", "Workouts, sets, body metrics and fitness goals."],
  ] },
  { id: "memories", name: "Memories", headline: "What you want to keep.", about: "Save the places and pictures that made the year yours, and write about them.", items: [
    ["World memories", "Places you have been, pinned on a map."],
    ["Photo of the month", "A gallery you can open month by month."],
  ] },
  { id: "studio", name: "Studio", headline: "Room to do the work.", about: "A place to concentrate, and another to follow your videos.", items: [
    ["Focus studio", "Timers, environments, ambient sound and session history."],
    ["YouTube studio", "Track channels and videos once you connect YouTube."],
  ] },
  { id: "system", name: "System", headline: "Your data stays yours.", about: "Everything runs on your own computer, and you decide how it looks.", items: [
    ["Backup and recovery", "Export the whole workspace and restore it elsewhere."],
    ["Settings", "Your profile, currency, colour theme and preferences."],
  ] },
];

const ROUTES: Record<string, string> = { overview: "/app", plan: "/app/daily", growth: "/app/coding", life: "/app/expenses", memories: "/app/memories", studio: "/app/focus", system: "/app/settings" };

type Chapter = (typeof CHAPTERS)[number];

/** Text cover, with /covers/<id>.jpg drawn on top once that file exists. */
function Cover({ c, i }: { c: Chapter; i: number }) {
  const [missing, setMissing] = useState(false);
  return (
    <span className="lp-cover" data-tone={i % 3}>
      <span className="lp-cover-title">{c.name}</span>
      <span className="lp-cover-line">{c.headline}</span>
      {!missing && <img src={`/covers/${c.id}.jpg`} alt="" onError={() => setMissing(true)} />}
    </span>
  );
}

export default function Landing() {
  const { workspace } = useWorkspace();
  const { required, session } = useAuth();
  const returning = Boolean(workspace?.profile_exists);
  const startPath = required ? (session ? "/onboarding" : "/login?mode=signup") : "/onboarding";
  const [open, setOpen] = useState<number | null>(null);
  const from = useRef<DOMRect | null>(null);
  const big = useRef<HTMLDivElement | null>(null);
  const openLink = useRef<HTMLAnchorElement | null>(null);
  const items = useRef<Array<HTMLButtonElement | null>>([]);
  const target = (id: string) => (returning ? ROUTES[id] : startPath);

  const show = (i: number) => {
    from.current = items.current[i]?.getBoundingClientRect() ?? null;
    setOpen(i);
  };
  const close = () => {
    if (open !== null) items.current[open]?.focus();
    setOpen(null);
  };

  // The chosen cover flies from its place on the shelf to the middle.
  useLayoutEffect(() => {
    const el = big.current;
    const start = from.current;
    if (open === null || !el || !start) return;
    openLink.current?.focus();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const end = el.getBoundingClientRect();
    el.animate(
      [{ transform: `translate(${start.left - end.left}px, ${start.top - end.top}px) scale(${start.width / end.width})` }, { transform: "none" }],
      { duration: 550, easing: "cubic-bezier(.22,1,.36,1)" },
    );
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const chosen = open === null ? null : CHAPTERS[open];

  return (
    <div className="lp-gallery">
      <header className="flex items-center justify-between px-5 py-5 sm:px-10">
        <p className="text-[15px] font-bold tracking-tight text-ink-50">Lifetime Planner</p>
        <div className="flex items-center gap-3">
          <ThemeToggle />
          {required && !session && <Link to="/login" className="text-xs font-semibold text-ink-400 hover:text-ink-50">Sign in</Link>}
          <Link to={returning ? "/app" : startPath} className="btn-primary rounded-full">{returning ? "Open my planner" : required ? "Create account" : "Get started"}</Link>
        </div>
      </header>

      <div className={`lp-room ${chosen ? "is-dimmed" : ""}`} aria-hidden={chosen ? true : undefined}>
        <h1 className="mb-10 text-center text-3xl font-bold tracking-tight text-ink-50 sm:text-5xl">Your whole life, one planner.</h1>
        {[[0, 4], [4, 7]].map(([a, b]) => (
          <div key={a} className="lp-shelf">
            {CHAPTERS.slice(a, b).map((c, n) => (
              <div key={c.id} className="lp-slot">
                <button type="button" ref={(node) => { items.current[a + n] = node; }} onClick={() => show(a + n)}
                  tabIndex={chosen ? -1 : 0} aria-label={`${c.name}: details`} className={open === a + n ? "invisible" : ""}>
                  <Cover c={c} i={a + n} />
                </button>
                <span className="lp-slot-actions">
                  {(returning || required) && <Link to={target(c.id)} tabIndex={chosen ? -1 : 0}>{returning ? "Open" : "Get started"}</Link>}
                  <button type="button" onClick={() => show(a + n)} tabIndex={-1}>Details</button>
                </span>
              </div>
            ))}
          </div>
        ))}
        <nav aria-label="Sections" className="flex flex-wrap justify-center gap-x-10 gap-y-3 px-5 py-8">
          {CHAPTERS.map((c, i) => (
            <button key={c.id} type="button" onClick={() => show(i)} tabIndex={chosen ? -1 : 0} className="text-left text-xs text-ink-400 hover:text-ink-50">
              <span className="block font-semibold">{c.name}</span>{c.items.length} {c.items.length === 1 ? "tool" : "tools"}
            </button>
          ))}
        </nav>
      </div>
      <footer className="px-6 pb-8 text-center text-xs text-ink-500"><Link to="/privacy" className="transition hover:text-ink-200">Privacy Policy</Link><span className="mx-3 text-ink-700">·</span><span>© {new Date().getFullYear()} Lifetime Planner</span></footer>

      {chosen && open !== null && (
        <div className="lp-detail" role="dialog" aria-modal="true" aria-label={chosen.name} onClick={close}>
          <div className="lp-detail-text" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-4xl font-bold tracking-tight">{chosen.name}</h2>
            <p className="mt-2 text-lg">{chosen.headline}</p>
            <p className="mt-3 text-sm text-white/75">{chosen.about}</p>
            <dl className="mt-6 space-y-3 text-sm">
              {chosen.items.map(([name, text]) => (
                <div key={name}><dt className="font-semibold">{name}</dt><dd className="text-white/70">{text}</dd></div>
              ))}
            </dl>
          </div>
          <div className="lp-detail-cover" onClick={(e) => e.stopPropagation()}>
            <div ref={big} className="w-full origin-top-left"><Cover key={chosen.id} c={chosen} i={open} /></div>
            <div className="flex gap-3">
              {(returning || required) && <Link ref={openLink} to={target(chosen.id)} className="lp-pill">{returning ? "Open" : "Get started"}</Link>}
              <button type="button" onClick={close} className="lp-pill">Back to shelf</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
