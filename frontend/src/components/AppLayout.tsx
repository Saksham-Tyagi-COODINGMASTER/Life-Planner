import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Navigate, NavLink, useLocation, useNavigate, useOutlet } from "react-router-dom";
import {
  ArchiveRestore,
  CalendarDays,
  CalendarRange,
  Camera,
  Code2,
  Dumbbell,
  Globe2,
  GraduationCap,
  Heart,
  Images,
  LayoutDashboard,\n  LogOut,
  ListTodo,
  Rocket,
  Settings,
  ShieldCheck,
  Sparkles,
  Swords,
  Target,
  Timer,
  TrendingUp,
  Wallet,
  Youtube,
  type LucideIcon,
} from "lucide-react";
import { useWorkspace } from "../state/WorkspaceContext";\nimport { useAuth } from "../state/AuthContext";
import { useCollection } from "../lib/hooks";
import { useToast, PageLoader } from "./ui";
import { cn, errorMessage, initials, parseDate } from "../lib/format";
import type { Task } from "../lib/types";
import { FocusAudioProvider } from "../state/FocusAudioContext";
import { FocusTimerProvider } from "../state/FocusTimerContext";
import { useSections } from "../lib/sections";
import { CardTilt, DecodeText, ScribbleTransition, ThemeToggle } from "./effects";
import MiniAudioPlayer from "./focus/MiniAudioPlayer";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  color: string;
  end?: boolean;
}

export const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Overview",
    items: [{ to: "/app", label: "Dashboard", icon: LayoutDashboard, color: "#7c6cff", end: true }],
  },
  {
    title: "Plan",
    items: [
      { to: "/app/daily", label: "Daily Planner", icon: ListTodo, color: "#38bdf8" },
      { to: "/app/monthly", label: "Monthly Planner", icon: CalendarRange, color: "#ffb86b" },
      { to: "/app/yearly", label: "Yearly Planner", icon: Target, color: "#fb7185" },
      { to: "/app/calendar", label: "Calendar", icon: CalendarDays, color: "#a3e635" },
    ],
  },
  {
    title: "Growth",
    items: [
      { to: "/app/coding", label: "Coding Progress", icon: Code2, color: "#2dd4bf" },
      { to: "/app/academics", label: "Academics", icon: GraduationCap, color: "#fb923c" },
      { to: "/app/projects", label: "Projects", icon: Rocket, color: "#7c6cff" },
      { to: "/app/competitions", label: "Competitions", icon: Swords, color: "#fb7185" },
    ],
  },
  {
    title: "Life",
    items: [
      { to: "/app/expenses", label: "Expenses", icon: Wallet, color: "#a3e635" },
      { to: "/app/fitness", label: "Workout & Sports", icon: Dumbbell, color: "#2dd4bf" },
    ],
  },
  {
    title: "Memories",
    items: [
      { to: "/app/memories", label: "World Memories", icon: Globe2, color: "#38bdf8" },
      { to: "/app/photos", label: "Photo of the Month", icon: Camera, color: "#fb7185" },
    ],
  },
  {
    title: "Studio",
    items: [
      { to: "/app/focus", label: "Focus Studio", icon: Timer, color: "#ffb86b" },
      { to: "/app/youtube", label: "YouTube Studio", icon: Youtube, color: "#fb7185" },
    ],
  },
  {
    title: "System",
    items: [
      { to: "/app/backup", label: "Backup & Recovery", icon: ArchiveRestore, color: "#2dd4bf" },
      { to: "/app/settings", label: "Settings", icon: Settings, color: "#98a2b6" },
    ],
  },
];

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-amber shadow-[0_8px_24px_-8px_var(--color-accent)]">
        <span className="h-3.5 w-3.5 rotate-45 rounded-[3px] border-[2.5px] border-ink-950" />
      </span>
      {!compact && (
        <div className="leading-tight">
          <p className="text-[15px] font-bold tracking-tight text-ink-50">Lifetime Planner</p>
        </div>
      )}
    </div>
  );
}

/** Shows a browser notification (when allowed) and an in-app toast for due reminders. */
function ReminderWatcher() {
  const { items } = useCollection<Task>("tasks");
  const { toast } = useToast();
  const fired = useRef<Set<string>>(new Set());

  useEffect(() => {
    const check = () => {
      const now = Date.now();
      for (const task of items) {
        if (task.completed || !task.reminder_at) continue;
        const due = parseDate(task.reminder_at)?.getTime();
        if (!due || due > now) continue;
        if (now - due > 24 * 3600 * 1000) continue; // do not replay very old reminders
        const key = `${task.id}:${task.reminder_at}`;
        if (fired.current.has(key)) continue;
        fired.current.add(key);
        try {
          const stored = JSON.parse(localStorage.getItem("lp-fired-reminders") || "[]") as string[];
          if (stored.includes(key)) continue;
          localStorage.setItem("lp-fired-reminders", JSON.stringify([...stored.slice(-200), key]));
        } catch {
          /* ignore storage errors */
        }
        toast(`Reminder: ${task.title}`, "info");
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          try {
            new Notification("Lifetime Planner reminder", { body: task.title });
          } catch {
            /* some browsers block construction without a service worker */
          }
        }
      }
    };
    check();
    const handle = window.setInterval(check, 30000);
    return () => window.clearInterval(handle);
  }, [items, toast]);

  return null;
}

export function PageHeader({
  title,
  subtitle,
  accent = "#7c6cff",
  icon,
  actions,
}: {
  title: string;
  subtitle?: string;
  accent?: string;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="relative mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div
        className="pointer-events-none absolute -left-10 -top-16 h-40 w-72 rounded-full opacity-[0.13] blur-3xl"
        style={{ background: `radial-gradient(closest-side, ${accent}, transparent)` }}
      />
      <div className="relative flex items-start gap-3.5">
        {icon && (
          <span
            className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/[0.08]"
            style={{ background: `${accent}1c`, color: accent }}
          >
            {icon}
          </span>
        )}
        <div>
          <h1 className="text-[26px] font-bold leading-tight tracking-[-0.02em] text-ink-50 sm:text-[30px]"><DecodeText text={title} /></h1>
          {subtitle && <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-400">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="relative flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export default function AppLayout() {
  const { workspace, loading, error, profile } = useWorkspace();\n  const { required: cloudRequired, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { isOn } = useSections();
  const categoryNavRef = useRef<HTMLElement | null>(null);
  const categoryButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [activePill, setActivePill] = useState({ left: 0, width: 0, ready: false });
  const [squashingItem, setSquashingItem] = useState<string | null>(null);
  const dockNavRef = useRef<HTMLElement | null>(null);
  const dockItemRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const [dockPill, setDockPill] = useState({ left: 0, width: 0, ready: false });

  // Keep the old page on screen until the scribble has covered it.
  const outlet = useOutlet();
  const [shownPath, setShownPath] = useState(location.pathname);
  const shownOutlet = useRef(outlet);
  if (shownPath === location.pathname) shownOutlet.current = outlet;

  useEffect(() => {
    if (shownPath === location.pathname) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => {
      setShownPath(location.pathname);
      window.scrollTo({ top: 0 });
    }, still ? 0 : 900);
    return () => window.clearTimeout(timer);
  }, [location.pathname, shownPath]);

  const activeItem = useMemo(() => {
    const all = NAV_GROUPS.flatMap((g) => g.items);
    return [...all].sort((a, b) => b.to.length - a.to.length).find((item) => (item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)));
  }, [location.pathname]);

  const activeGroup = useMemo(() => {
    return NAV_GROUPS.find((group) => group.items.some((item) => (item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)))) ?? NAV_GROUPS[0];
  }, [location.pathname]);

  useLayoutEffect(() => {
    const updatePill = () => {
      const nav = categoryNavRef.current;
      const button = categoryButtonRefs.current[activeGroup.title];
      if (!nav || !button) return;
      setActivePill({ left: button.offsetLeft, width: button.offsetWidth, ready: true });
    };
    updatePill();
    // Re-measure when the buttons change size (web fonts loading, narrow screens).
    const observer = new ResizeObserver(updatePill);
    if (categoryNavRef.current) {
      observer.observe(categoryNavRef.current);
      categoryNavRef.current.querySelectorAll("a").forEach((link) => observer.observe(link));
    }
    window.addEventListener("resize", updatePill);
    return () => { observer.disconnect(); window.removeEventListener("resize", updatePill); };
  }, [activeGroup.title, loading, error, workspace?.profile_exists]);

  useLayoutEffect(() => {
    const updateDockPill = () => {
      const nav = dockNavRef.current;
      const active = activeItem ? dockItemRefs.current[activeItem.to] : null;
      if (!nav || !active) return;
      setDockPill({ left: active.offsetLeft, width: active.offsetWidth, ready: true });
    };
    updateDockPill();
    // Re-measure when the buttons change size (web fonts loading, narrow screens).
    const observer = new ResizeObserver(updateDockPill);
    if (dockNavRef.current) {
      observer.observe(dockNavRef.current);
      dockNavRef.current.querySelectorAll("a").forEach((link) => observer.observe(link));
    }
    window.addEventListener("resize", updateDockPill);
    return () => { observer.disconnect(); window.removeEventListener("resize", updateDockPill); };
  }, [activeItem?.to, activeGroup.title, loading, error, workspace?.profile_exists]);

  const categoryIcons: Record<string, LucideIcon> = {
    Overview: LayoutDashboard,
    Plan: CalendarDays,
    Growth: TrendingUp,
    Life: Heart,
    Memories: Images,
    Studio: Sparkles,
    System: Settings,
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <PageLoader label="Opening your workspace…" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
        <div className="card max-w-md p-6">
          <h1 className="text-lg font-semibold text-ink-50">Lifetime Planner cannot reach its local backend</h1>
          <p className="mt-2 text-sm text-ink-400">{error}</p>
          <p className="mt-3 text-xs text-ink-500">Start the backend from the project folder (see README) and reload this page. Your data stays on this computer.</p>
          <button className="btn-primary mt-4" onClick={() => window.location.reload()}>Reload</button>
        </div>
      </div>
    );
  }

  if (!workspace?.profile_exists) return <Navigate to="/onboarding" replace />;

  return (
    <FocusAudioProvider>
      <FocusTimerProvider>
        <div className="min-h-screen pb-28">
          <header className="lp-topbar sticky top-0 z-40">
            <div className="mx-auto flex w-full max-w-[1600px] items-center justify-between gap-3 px-4 pt-4 sm:px-6 sm:pt-5">
              <NavLink to="/app" className="shrink-0" aria-label="Lifetime Planner home">
                <Brand />
              </NavLink>

              <nav ref={categoryNavRef} className="lp-category-nav" aria-label="Main categories">
                <span className={cn("lp-category-glide", activePill.ready && "is-ready")} style={{ left: activePill.left, width: activePill.width }} aria-hidden="true" />
                {NAV_GROUPS.filter((group) => isOn(group.title)).map((group) => {
                  const Icon = categoryIcons[group.title] ?? LayoutDashboard;
                  const selected = activeGroup.title === group.title;
                  return (
                    <button
                      ref={(node) => { categoryButtonRefs.current[group.title] = node; }}
                      key={group.title}
                      type="button"
                      onClick={() => navigate(group.items[0]?.to ?? "/app")}
                      className={cn("lp-category-button", selected && "is-active")}
                      aria-current={selected ? "page" : undefined}
                    >
                      <Icon size={15} strokeWidth={selected ? 2.3 : 1.8} />
                      <span>{group.title}</span>
                    </button>
                  );
                })}
              </nav>

              <div className="flex shrink-0 items-center gap-2">
                <ThemeToggle />\n                {cloudRequired && <button onClick={() => void signOut().then(() => navigate("/"))} className="lp-header-action" aria-label="Sign out" title="Sign out"><LogOut size={16} /></button>}
                <button onClick={() => navigate("/app/backup")} className="lp-header-action hidden sm:inline-flex" aria-label="Backup and recovery" title="Backup and recovery">
                  <ShieldCheck size={17} />
                </button>
                <button onClick={() => navigate("/app/settings")} className="lp-profile-button" aria-label="Open profile settings" title="Profile and settings">
                  {profile?.photo_media_id ? (
                    <img src={`/api/media/${profile.photo_media_id}/file`} alt="" className="h-8 w-8 rounded-full object-cover" />
                  ) : (
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-accent/80 to-amber/80 text-[10px] font-bold text-white">{initials(profile?.name || "You")}</span>
                  )}
                  <span className="hidden max-w-[110px] truncate pr-1 text-xs font-semibold sm:inline">{profile?.name || "Profile"}</span>
                </button>
              </div>
            </div>
          </header>

          <main className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
            <div key={shownPath} className="animate-fade-in">
              {shownOutlet.current}
            </div>
          </main>

          <nav ref={dockNavRef} className="lp-dock-wrap" aria-label={`${activeGroup.title} sections`}>
            <span className={cn("lp-dock-glide", dockPill.ready && "is-ready")} style={{ left: dockPill.left, width: dockPill.width }} aria-hidden="true" />
            <div className="lp-dock">
              {activeGroup.items.map((item) => (
                <NavLink
                  ref={(node) => { dockItemRefs.current[item.to] = node; }}
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) => cn("lp-dock-item", isActive && "is-active", squashingItem === item.to && "is-squashing")}
                  onClick={() => setSquashingItem(item.to)}
                  onAnimationEnd={() => setSquashingItem((current) => current === item.to ? null : current)}
                  title={item.label}
                  aria-label={item.label}
                >
                  {({ isActive }) => (
                    <>
                      <span className="lp-dock-icon">
                        <item.icon size={22} strokeWidth={isActive ? 2.45 : 1.9} />
                      </span>
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </nav>

          <ScribbleTransition />
          <CardTilt />
          <ReminderWatcher />
          <MiniAudioPlayer />
        </div>
      </FocusTimerProvider>
    </FocusAudioProvider>
  );
}

export { errorMessage };
