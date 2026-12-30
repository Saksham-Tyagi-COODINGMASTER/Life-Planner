import { Odometer } from "../components/effects";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Camera,
  CheckCircle2,
  Circle,
  Code2,
  DollarSign,
  Dumbbell,
  Flame,
  GraduationCap,
  ListTodo,
  Plus,
  Rocket,
  Sparkles,
  Swords,
  Target,
  Timer,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { api } from "../lib/api";
import { useAsync } from "../lib/hooks";
import { errorMessage, formatDate, formatDateTime, formatMoney, formatTime, deadlineLabel, cn, todayISO } from "../lib/format";
import { useWorkspace } from "../state/WorkspaceContext";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  PageLoader,
  ProgressBar,
  Select,
  SectionTitle,
  StatCard,
  useToast,
} from "../components/ui";
import { PageHeader } from "../components/AppLayout";
import { Donut, SeriesBar, TrendArea } from "../components/charts";
import type { DashboardData } from "../lib/types";

const DEADLINE_META: Record<string, { icon: typeof ListTodo; color: string; label: string }> = {
  task: { icon: ListTodo, color: "#38bdf8", label: "Task" },
  academic: { icon: GraduationCap, color: "#fb923c", label: "Academic" },
  milestone: { icon: Target, color: "#ffb86b", label: "Milestone" },
  project: { icon: Rocket, color: "#7c6cff", label: "Project" },
  competition: { icon: Swords, color: "#fb7185", label: "Competition" },
};

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 5) return "Good night";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export default function Dashboard() {
  const { profile, currency } = useWorkspace();
  const { data, loading, error, reload, setData } = useAsync<DashboardData>(() => api.dashboard(), []);
  const { toast } = useToast();
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickTitle, setQuickTitle] = useState("");
  const [quickPriority, setQuickPriority] = useState("medium");
  const [quickCategory, setQuickCategory] = useState("General");
  const [quickDue, setQuickDue] = useState(`${todayISO()}T18:00`);
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState<number | null>(null);

  const firstName = useMemo(() => profile?.name?.split(/\s+/)[0] || "there", [profile?.name]);

  const addQuickTask = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!quickTitle.trim()) return;
    setSaving(true);
    try {
      await api.post("/tasks", {
        title: quickTitle.trim(),
        priority: quickPriority,
        category: quickCategory.trim() || "General",
        due_date: quickDue ? (quickDue.length === 16 ? `${quickDue}:00` : quickDue) : null,
      });
      toast("Task added to your daily planner.");
      setQuickTitle("");
      setQuickOpen(false);
      reload();
      if (!data?.tasks.today_list.some((t) => t.title === quickTitle.trim())) {
        // dashboard reload picks the new task up through the API
      }
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const toggleTask = async (id: number, completed: boolean) => {
    const previousCompleted = data?.tasks.today_list.find((task) => task.id === id)?.completed;
    if (previousCompleted === undefined || previousCompleted === completed) return;

    // Reflect the change immediately; the API write and aggregate refresh happen in the background.
    const applyCompletion = (nextCompleted: boolean) => {
      setData((current) => {
        if (!current) return current;
        const delta = nextCompleted ? 1 : -1;
        return {
          ...current,
          tasks: {
            ...current.tasks,
            today_done: Math.max(0, current.tasks.today_done + delta),
            open: Math.max(0, current.tasks.open - delta),
            today_list: current.tasks.today_list.map((task) =>
              task.id === id ? { ...task, completed: nextCompleted } : task,
            ),
          },
        };
      });
    };

    applyCompletion(completed);
    setToggling(id);
    try {
      const updated = await api.patch<{ recurrence: string }>(`/tasks/${id}`, { completed });
      // Ordinary completion only changes values already updated optimistically.
      // Recurring completion creates a new server-side task, so refresh that case only.
      if (updated.recurrence !== "none") void reload();
    } catch (err) {
      applyCompletion(previousCompleted);
      toast(errorMessage(err), "error");
    } finally {
      setToggling(null);
    }
  };

  if (loading && !data) return <PageLoader label="Building today's overview…" />;
  if (error && !data) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;

  const { tasks, goals, academics, coding, finance, fitness, focus, projects, calendar, memories, upcoming_deadlines } = data;
  const codingSeries = coding.last_30_days.map((d) => ({ ...d, label: d.date.slice(5) }));
  const goalList = [...goals.monthly, ...goals.yearly].slice(0, 5);
  const monthLabel = formatDate(`${data.month}-01`, { month: "long", year: "numeric", day: undefined });

  return (
    <div>
      <PageHeader
        title={`${greeting()}, ${firstName}.`}
        subtitle={`${formatDate(new Date().toISOString(), { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · Here is your life at a glance.`}
        accent="#7c6cff"
        icon={<Sparkles size={20} />}
        actions={
          <>
            <Button variant="secondary" size="sm" icon={<Plus size={15} />} onClick={() => setQuickOpen(true)}>
              Quick task
            </Button>
            <Link to="/app/focus" className="btn-secondary px-3 py-1.5 text-xs">
              <Timer size={14} className="text-amber" /> Focus
            </Link>
            <Link to="/app/daily" className="btn-primary px-3 py-1.5 text-xs">
              Open daily planner <ArrowRight size={14} />
            </Link>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Today's tasks"
          value={`${tasks.today_done}/${tasks.today_total}`}
          hint={tasks.overdue > 0 ? `${tasks.overdue} overdue · ${tasks.open} open in total` : `${tasks.open} open in total · nothing overdue`}
          icon={<CheckCircle2 size={16} />}
          accent="#38bdf8"
        />
        <StatCard
          label="Goal progress"
          value={`${goals.avg_progress}%`}
          hint={`${goals.active} active · ${goals.completed} completed goals`}
          icon={<Target size={16} />}
          accent="#ffb86b"
        />
        <StatCard
          label="Focus this week"
          value={`${Math.round(focus.minutes_week)}m`}
          hint={`${focus.sessions_week} sessions · ${Math.round(focus.minutes_today)}m today`}
          icon={<Timer size={16} />}
          accent="#fb7185"
        />
        <StatCard
          label="Balance this month"
          value={formatMoney(finance.net, currency)}
          hint={`Income ${formatMoney(finance.income, currency)} · Spent ${formatMoney(finance.expense, currency)}`}
          icon={<Wallet size={16} />}
          accent="#a3e635"
        />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        {/* Today's plan */}
        <Card>
          <SectionTitle
            action={
              <Link to="/app/daily" className="text-xs font-medium text-accent-bright hover:underline">
                Daily planner
              </Link>
            }
          >
            Today's plan
          </SectionTitle>
          {tasks.today_list.length === 0 ? (
            <EmptyState
              icon={<ListTodo size={20} />}
              title="Nothing scheduled for today"
              text="Add a task with today's date and it will appear here."
              action={<Button size="sm" variant="secondary" icon={<Plus size={14} />} onClick={() => setQuickOpen(true)}>Add task</Button>}
            />
          ) : (
            <ul className="space-y-2">
              {tasks.today_list.map((task) => (
                <li key={task.id} className="flex items-start gap-3 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 py-2.5">
                  <button
                    onClick={() => void toggleTask(task.id, !task.completed)}
                    disabled={toggling === task.id}
                    className={cn("mt-0.5 shrink-0 transition", task.completed ? "text-teal" : "text-ink-500 hover:text-accent-bright")}
                    aria-label={task.completed ? "Mark task as open" : "Mark task as complete"}
                  >
                    {task.completed ? <CheckCircle2 size={18} /> : <Circle size={18} />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className={cn("text-sm font-medium", task.completed ? "text-ink-500 line-through" : "text-ink-100")}>{task.title}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-ink-400">
                      <span>{task.category}</span>
                      <span className="text-ink-600">·</span>
                      <span className={cn(task.priority === "urgent" && "text-rose", task.priority === "high" && "text-amber")}>{task.priority}</span>
                      {task.due_date && (
                        <>
                          <span className="text-ink-600">·</span>
                          <span>{formatTime(task.due_date)}</span>
                        </>
                      )}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4">
            <p className="section-title mb-2">Completed · last 7 days</p>
            <SeriesBar data={tasks.productivity} xKey="label" series={[{ key: "completed", name: "Tasks", color: "#38bdf8" }]} height={130} />
          </div>
        </Card>

        {/* Upcoming deadlines */}
        <Card>
          <SectionTitle action={<span className="text-[11px] text-ink-500">{upcoming_deadlines.length} items</span>}>Upcoming deadlines</SectionTitle>
          {upcoming_deadlines.length === 0 ? (
            <EmptyState icon={<CalendarDays size={20} />} title="No upcoming deadlines" text="Deadlines from tasks, academics, milestones and competitions appear here." />
          ) : (
            <ul className="space-y-1.5">
              {upcoming_deadlines.map((item) => {
                const meta = DEADLINE_META[item.type] ?? DEADLINE_META.task;
                const overdue = new Date(item.date.replace("Z", "")).getTime() < Date.now();
                return (
                  <li key={`${item.type}-${item.id}`}>
                    <Link to={item.link} className="group flex items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-white/[0.04]">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: `${meta.color}18`, color: meta.color }}>
                        <meta.icon size={15} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-ink-100 group-hover:text-white">{item.title}</span>
                        <span className="block truncate text-[11px] text-ink-500">{item.meta}</span>
                      </span>
                      <span className={cn("shrink-0 text-right text-[11px] font-medium", overdue ? "text-rose" : "text-ink-300")}>
                        {deadlineLabel(item.date, true)}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {/* Goals */}
        <Card>
          <SectionTitle
            action={
              <Link to="/app/monthly" className="text-xs font-medium text-accent-bright hover:underline">
                Goals
              </Link>
            }
          >
            Goal progress
          </SectionTitle>
          {goalList.length === 0 ? (
            <EmptyState icon={<Target size={20} />} title="No goals for this month or year yet" text="Set monthly objectives and annual goals to see your progress here." action={<Link to="/app/monthly" className="btn-secondary px-3 py-1.5 text-xs">Set a monthly goal</Link>} />
          ) : (
            <div className="space-y-4">
              {goalList.map((goal) => (
                <div key={goal.id}>
                  <div className="mb-1.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-ink-100">{goal.title}</p>
                      <p className="text-[11px] text-ink-500">
                        {goal.kind === "monthly" ? "Monthly" : "Yearly"} · {goal.milestones_done}/{goal.milestones_total} milestones
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-ink-200">{goal.progress}%</span>
                  </div>
                  <ProgressBar value={goal.progress} color={goal.status === "completed" ? "#2dd4bf" : "#7c6cff"} />
                </div>
              ))}
            </div>
          )}
          <div className="mt-5 grid grid-cols-2 gap-3">
            <Link to="/app/monthly" className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 transition hover:bg-white/[0.05]">
              <p className="text-[11px] text-ink-400">This month</p>
              <p className="mt-1 text-sm font-semibold text-ink-100">{goals.monthly.length} objectives</p>
            </Link>
            <Link to="/app/yearly" className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 transition hover:bg-white/[0.05]">
              <p className="text-[11px] text-ink-400">This year</p>
              <p className="mt-1 text-sm font-semibold text-ink-100">{goals.yearly.length} annual goals</p>
            </Link>
          </div>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        {/* Coding */}
        <Card>
          <SectionTitle
            action={
              <Link to="/app/coding" className="flex items-center gap-1 text-xs font-medium text-teal hover:underline">
                Coding progress <ArrowUpRight size={12} />
              </Link>
            }
          >
            <span className="flex items-center gap-2"><Code2 size={15} className="text-teal" /> Coding</span>
          </SectionTitle>
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-white/[0.05] bg-white/[0.02] p-3">
              <p className="text-[10px] uppercase tracking-wider text-ink-500">Solved</p>
              <p className="mt-1 text-xl font-bold text-ink-50">{coding.solved_total}</p>
            </div>
            <div className="rounded-xl border border-white/[0.05] bg-white/[0.02] p-3">
              <p className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-ink-500"><Flame size={11} className="text-amber" /> Streak</p>
              <p className="mt-1 text-xl font-bold text-ink-50">{coding.streak}<span className="ml-1 text-[11px] font-medium text-ink-400">days</span></p>
            </div>
            <div className="rounded-xl border border-white/[0.05] bg-white/[0.02] p-3">
              <p className="text-[10px] uppercase tracking-wider text-ink-500">This week</p>
              <p className="mt-1 text-xl font-bold text-ink-50">{coding.solved_week}</p>
            </div>
          </div>
          {coding.solved_total > 0 ? (
            <>
              <div className="mt-4">
                <TrendArea data={codingSeries} xKey="label" series={[{ key: "solved", name: "Solved", color: "#2dd4bf" }]} height={130} />
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {Object.entries(coding.by_difficulty).map(([level, count]) => (
                  <span key={level} className="chip">
                    <span className={cn("h-1.5 w-1.5 rounded-full", level === "Easy" && "bg-teal", level === "Medium" && "bg-amber", level === "Hard" && "bg-rose")} />
                    {level}: {count}
                  </span>
                ))}
                {coding.top_topics.slice(0, 4).map(([topic, count]) => (
                  <span key={topic} className="chip">{topic} · {count}</span>
                ))}
              </div>
            </>
          ) : (
            <p className="mt-4 rounded-xl border border-dashed border-white/[0.08] px-3 py-4 text-center text-xs text-ink-500">
              No coding problems recorded yet. Sync Codeforces or log problems manually to see real statistics.
            </p>
          )}
        </Card>

        {/* Finance */}
        <Card>
          <SectionTitle
            action={
              <Link to="/app/expenses" className="flex items-center gap-1 text-xs font-medium text-lime hover:underline">
                Expenses <ArrowUpRight size={12} />
              </Link>
            }
          >
            <span className="flex items-center gap-2"><DollarSign size={15} className="text-lime" /> Finance · {monthLabel}</span>
          </SectionTitle>
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-3">
              <div>
                <p className="flex items-center gap-1.5 text-[11px] text-ink-400"><TrendingUp size={12} className="text-teal" /> Income</p>
                <p className="text-lg font-bold text-ink-50">{formatMoney(finance.income, currency)}</p>
              </div>
              <div>
                <p className="flex items-center gap-1.5 text-[11px] text-ink-400"><TrendingDown size={12} className="text-rose" /> Spent</p>
                <p className="text-lg font-bold text-ink-50">{formatMoney(finance.expense, currency)}</p>
              </div>
              <p className="text-[11px] text-ink-500">
                {finance.savings_rate === null ? "Add income to see your savings rate." : `Savings rate ${finance.savings_rate}%`}
              </p>
            </div>
            {finance.categories.length > 0 ? (
              <div className="w-40 shrink-0 sm:w-48">
                <Donut data={finance.categories.slice(0, 6)} height={170} innerRadius={42} outerRadius={64} showLegend={false} />
              </div>
            ) : (
              <div className="flex h-28 w-36 shrink-0 items-center justify-center rounded-full border border-dashed border-white/[0.08] text-center text-[11px] text-ink-500">No spending yet</div>
            )}
          </div>
          {finance.monthly_trend.some((m) => m.income > 0 || m.expense > 0) ? (
            <div className="mt-2">
              <SeriesBar
                data={finance.monthly_trend.map((m) => ({ ...m, label: formatDate(`${m.month}-01`, { month: "short", day: undefined, year: undefined }) }))}
                xKey="label"
                series={[
                  { key: "income", name: "Income", color: "#2dd4bf" },
                  { key: "expense", name: "Expense", color: "#fb7185" },
                ]}
                height={130}
              />
            </div>
          ) : null}
          {finance.budgets.length > 0 && (
            <div className="mt-3 space-y-2.5">
              {finance.budgets.slice(0, 3).map((budget) => {
                const pct = budget.limit > 0 ? (budget.spent / budget.limit) * 100 : 0;
                return (
                  <div key={budget.id}>
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span className="text-ink-300">{budget.category}</span>
                      <span className={pct > 100 ? "text-rose" : "text-ink-400"}>{formatMoney(budget.spent, currency)} / {formatMoney(budget.limit, currency)}</span>
                    </div>
                    <ProgressBar value={pct} color={pct > 100 ? "#fb7185" : pct > 80 ? "#ffb86b" : "#a3e635"} height="h-1.5" />
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {/* Fitness */}
        <Card>
          <SectionTitle
            action={
              <Link to="/app/fitness" className="flex items-center gap-1 text-xs font-medium text-teal hover:underline">
                Workout & sports <ArrowUpRight size={12} />
              </Link>
            }
          >
            <span className="flex items-center gap-2"><Dumbbell size={15} className="text-teal" /> Fitness</span>
          </SectionTitle>
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-white/[0.05] bg-white/[0.02] p-3">
              <p className="text-[10px] uppercase tracking-wider text-ink-500">Workouts</p>
              <p className="mt-1 text-xl font-bold text-ink-50">{fitness.workouts_week}<span className="ml-1 text-[11px] font-medium text-ink-400">this wk</span></p>
            </div>
            <div className="rounded-xl border border-white/[0.05] bg-white/[0.02] p-3">
              <p className="text-[10px] uppercase tracking-wider text-ink-500">Minutes</p>
              <p className="mt-1 text-xl font-bold text-ink-50">{fitness.minutes_week}</p>
            </div>
            <div className="rounded-xl border border-white/[0.05] bg-white/[0.02] p-3">
              <p className="text-[10px] uppercase tracking-wider text-ink-500">Weight</p>
              <p className="mt-1 text-xl font-bold text-ink-50">{fitness.weight_latest !== null ? `${fitness.weight_latest}` : "—"}<span className="ml-1 text-[11px] font-medium text-ink-400">kg</span></p>
            </div>
          </div>
          {fitness.weight_series.length > 1 ? (
            <div className="mt-4">
              <TrendArea data={fitness.weight_series.map((p) => ({ ...p, label: p.date.slice(5) }))} xKey="label" series={[{ key: "weight", name: "Weight (kg)", color: "#2dd4bf" }]} height={130} />
            </div>
          ) : (
            <p className="mt-4 rounded-xl border border-dashed border-white/[0.08] px-3 py-4 text-center text-xs text-ink-500">
              {fitness.last_workout ? `Last workout: ${formatDate(fitness.last_workout)}. Log body metrics to see a trend.` : "No workouts logged yet. Your consistency will show up here."}
            </p>
          )}
          {fitness.goals.length > 0 && (
            <div className="mt-3 space-y-2.5">
              {fitness.goals.slice(0, 3).map((goal) => (
                <div key={goal.id}>
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className="truncate text-ink-300">{goal.title}</span>
                    <span className="text-ink-400">{goal.current} / {goal.target} {goal.unit}</span>
                  </div>
                  <ProgressBar value={goal.target ? (goal.current / goal.target) * 100 : 0} color="#2dd4bf" height="h-1.5" />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        {/* Academics */}
        <Card>
          <SectionTitle
            action={
              <Link to="/app/academics" className="flex items-center gap-1 text-xs font-medium text-orange hover:underline">
                Academics <ArrowUpRight size={12} />
              </Link>
            }
          >
            <span className="flex items-center gap-2"><GraduationCap size={15} className="text-orange" /> Academics</span>
          </SectionTitle>
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-white/[0.05] bg-white/[0.02] p-3">
              <p className="text-[10px] uppercase tracking-wider text-ink-500">Courses</p>
              <p className="mt-1 text-xl font-bold text-ink-50">{academics.courses}</p>
            </div>
            <div className="rounded-xl border border-white/[0.05] bg-white/[0.02] p-3">
              <p className="text-[10px] uppercase tracking-wider text-ink-500">Avg grade</p>
              <p className="mt-1 text-xl font-bold text-ink-50">{academics.avg_grade !== null ? `${academics.avg_grade}%` : "—"}</p>
            </div>
            <div className="rounded-xl border border-white/[0.05] bg-white/[0.02] p-3">
              <p className="text-[10px] uppercase tracking-wider text-ink-500">Attendance</p>
              <p className="mt-1 text-xl font-bold text-ink-50">{academics.attendance_rate !== null ? `${academics.attendance_rate}%` : "—"}</p>
            </div>
          </div>
          {academics.upcoming.length > 0 ? (
            <ul className="mt-4 space-y-2">
              {academics.upcoming.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] text-ink-100">{item.title}</p>
                    <p className="text-[11px] text-ink-500">{item.course} · {item.kind}</p>
                  </div>
                  <span className="shrink-0 text-[11px] text-ink-300">{deadlineLabel(item.due_date, true)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 rounded-xl border border-dashed border-white/[0.08] px-3 py-4 text-center text-xs text-ink-500">
              {academics.courses > 0 ? "No upcoming assignments or exams." : "Add your courses and assignments to track academic performance."}
            </p>
          )}
          <p className="mt-3 text-[11px] text-ink-500">Study time this week: <span className="font-semibold text-ink-300">{academics.study_minutes_week} min</span></p>
        </Card>

        {/* Projects */}
        <Card>
          <SectionTitle
            action={
              <Link to="/app/projects" className="flex items-center gap-1 text-xs font-medium text-accent-bright hover:underline">
                Projects <ArrowUpRight size={12} />
              </Link>
            }
          >
            <span className="flex items-center gap-2"><Rocket size={15} className="text-accent-bright" /> Recent projects</span>
          </SectionTitle>
          {projects.recent.length === 0 ? (
            <EmptyState icon={<Rocket size={20} />} title="No projects yet" text="Start a project, add milestones and watch your progress build up." action={<Link to="/app/projects" className="btn-secondary px-3 py-1.5 text-xs">Create a project</Link>} />
          ) : (
            <div className="space-y-3.5">
              {projects.recent.map((project) => (
                <Link key={project.id} to="/app/projects" className="block rounded-xl border border-white/[0.05] bg-white/[0.02] p-3 transition hover:border-white/[0.12] hover:bg-white/[0.04]">
                  <div className="flex items-center justify-between gap-3">
                    <p className="flex min-w-0 items-center gap-2 text-[13px] font-semibold text-ink-100">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: project.color }} />
                      <span className="truncate">{project.name}</span>
                    </p>
                    <span className="shrink-0 text-[11px] font-medium text-ink-300">{project.progress}%</span>
                  </div>
                  <p className="mt-1 line-clamp-1 text-[11px] text-ink-500">
                    {project.status} · {project.milestones_done}/{project.milestones_total} milestones{project.tech.length > 0 ? ` · ${project.tech.slice(0, 3).join(", ")}` : ""}
                  </p>
                  <ProgressBar value={project.progress} color={project.color} height="h-1.5" className="mt-2" />
                </Link>
              ))}
            </div>
          )}
        </Card>

        {/* Calendar */}
        <Card>
          <SectionTitle
            action={
              <Link to="/app/calendar" className="flex items-center gap-1 text-xs font-medium text-lime hover:underline">
                Calendar <ArrowUpRight size={12} />
              </Link>
            }
          >
            <span className="flex items-center gap-2"><CalendarDays size={15} className="text-lime" /> Next 14 days</span>
          </SectionTitle>
          {calendar.upcoming.length === 0 ? (
            <EmptyState icon={<CalendarDays size={20} />} title="No events coming up" text="Add events in the calendar or connect Google Calendar optionally." action={<Link to="/app/calendar" className="btn-secondary px-3 py-1.5 text-xs">Open calendar</Link>} />
          ) : (
            <ul className="space-y-2">
              {calendar.upcoming.slice(0, 6).map((event) => (
                <li key={event.id} className="flex items-center gap-3 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 py-2.5">
                  <div className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-lg bg-white/[0.04] text-center">
                    <span className="text-[9px] font-bold uppercase text-rose">{formatDate(event.start_at, { month: "short", day: undefined, year: undefined })}</span>
                    <span className="text-sm font-bold leading-none text-ink-100">{formatDate(event.start_at, { day: "numeric", month: undefined, year: undefined })}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-ink-100">{event.title}</p>
                    <p className="truncate text-[11px] text-ink-500">
                      {event.all_day ? "All day" : formatDateTime(event.start_at)}
                      {event.location ? ` · ${event.location}` : ""}
                    </p>
                  </div>
                  {event.source === "google" && <span className="chip shrink-0 text-[10px]">Google</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Memories strip */}
      <div className="mt-5 grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <Link to="/app/memories" className="card card-hover group relative flex min-h-[156px] items-center justify-between gap-4 overflow-hidden p-5">
          <img
            src="https://media4.giphy.com/media/v1.Y2lkPTc5MGI3NjExdW5lNDNhYnpyeWE4OHdqb3VqYmd0NzBwbDJucmZrbjFncXU1NGd3eCZlcD12MV9pbnRlcm5hbF9naWZfYnlfaWQmY3Q9Zw/j9E6whHPamxa5KpDQt/giphy.gif"
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55 transition duration-700 group-hover:scale-[1.03] group-hover:opacity-65"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#080c13]/95 via-[#080c13]/75 to-[#080c13]/25" />
          <div className="relative z-10">
            <p className="section-title text-sky">World memories</p>
            <p className="mt-2 text-2xl font-bold text-ink-50"><Odometer value={memories.count} /> <span className="text-sm font-medium text-ink-400">places remembered</span></p>
            <p className="mt-1 text-xs text-ink-400">
              {memories.countries > 0 ? `Across ${memories.countries} ${memories.countries === 1 ? "country" : "countries"}. ` : ""}
              Pin a place, a date and a story on your personal map.
            </p>
          </div>
          <span className="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/20 bg-black/35 text-white backdrop-blur-sm transition group-hover:scale-105">
            <ArrowUpRight size={20} />
          </span>
        </Link>
        <Link to="/app/photos" className="card card-hover group relative flex items-center gap-4 overflow-hidden p-5">
          {memories.latest_photo ? (
            <>
              <img src={`/api/media/${memories.latest_photo.media_id}/file`} alt={memories.latest_photo.title} className="h-20 w-24 shrink-0 rounded-xl object-cover ring-1 ring-white/10" />
              <div className="min-w-0">
                <p className="section-title text-rose">Photo of the month · {formatDate(`${memories.latest_photo.month}-01`, { month: "long", year: "numeric", day: undefined })}</p>
                <p className="mt-1.5 truncate text-base font-semibold text-ink-50">{memories.latest_photo.title}</p>
                <p className="mt-0.5 line-clamp-2 text-xs text-ink-400">{memories.latest_photo.caption || "A moment worth keeping."}</p>
              </div>
            </>
          ) : (
            <>
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-rose/15 text-rose">
                <Camera size={20} />
              </span>
              <div>
                <p className="section-title text-rose">Photo of the month</p>
                <p className="mt-1.5 text-sm font-semibold text-ink-100">Your monthly gallery starts here</p>
                <p className="mt-0.5 text-xs text-ink-400">Choose one photograph each month and keep its original quality forever.</p>
              </div>
            </>
          )}
        </Link>
      </div>

      <Modal
        open={quickOpen}
        onClose={() => setQuickOpen(false)}
        title="Quick task"
        subtitle="Saved straight to your Daily Planner."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setQuickOpen(false)}>Cancel</Button>
            <Button type="submit" form="quick-task-form" loading={saving}>Add task</Button>
          </>
        }
      >
        <form id="quick-task-form" onSubmit={addQuickTask} className="space-y-4">
          <Field label="Task title">
            <Input value={quickTitle} onChange={(e) => setQuickTitle(e.target.value)} placeholder="What needs to be done?" autoFocus maxLength={255} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Priority">
              <Select value={quickPriority} onChange={(e) => setQuickPriority(e.target.value)}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </Select>
            </Field>
            <Field label="Category">
              <Input value={quickCategory} onChange={(e) => setQuickCategory(e.target.value)} placeholder="General" maxLength={80} />
            </Field>
          </div>
          <Field label="Due">
            <Input type="datetime-local" value={quickDue} onChange={(e) => setQuickDue(e.target.value)} />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
