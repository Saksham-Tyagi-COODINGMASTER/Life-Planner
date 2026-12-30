import { useMemo, useState } from "react";
import { CalendarRange, ChevronLeft, ChevronRight, Flag, ListTodo, Target, Trophy } from "lucide-react";
import { useCollection } from "../lib/hooks";
import { addMonths, cn, formatDate, formatMonth, monthKey, toDateInput } from "../lib/format";
import type { CalendarEvent, Goal, Milestone, Task } from "../lib/types";
import { Badge, Button, Card, StatCard } from "../components/ui";
import { PageHeader } from "../components/AppLayout";
import GoalsPanel from "../components/GoalsPanel";
import ReflectionEditor from "../components/ReflectionEditor";

interface DayItem {
  type: "task" | "milestone" | "event";
  label: string;
  done: boolean;
  color: string;
}

export default function Monthly() {
  const [period, setPeriod] = useState(monthKey());
  const goals = useCollection<Goal>("goals");
  const milestones = useCollection<Milestone>("milestones");
  const tasks = useCollection<Task>("tasks");
  const events = useCollection<CalendarEvent>("calendar-events");
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  const [year, monthNumber] = period.split("-").map(Number);

  const monthGoals = useMemo(
    () => goals.items.filter((g) => g.kind === "monthly" && g.period === period),
    [goals.items, period],
  );
  const goalIds = useMemo(() => new Set(monthGoals.map((g) => g.id)), [monthGoals]);
  const monthMilestones = useMemo(
    () => milestones.items.filter((m) => goalIds.has(m.goal_id)),
    [milestones.items, goalIds],
  );
  const avgProgress = monthGoals.length ? Math.round(monthGoals.reduce((sum, g) => sum + g.progress, 0) / monthGoals.length) : 0;
  const milestonesDone = monthMilestones.filter((m) => m.done).length;

  const days = useMemo(() => {
    const first = new Date(year, monthNumber - 1, 1);
    const lastDay = new Date(year, monthNumber, 0).getDate();
    const startOffset = (first.getDay() + 6) % 7; // Monday first
    const cells: Array<{ date: string | null; day: number | null }> = [];
    for (let i = 0; i < startOffset; i += 1) cells.push({ date: null, day: null });
    for (let d = 1; d <= lastDay; d += 1) cells.push({ date: toDateInput(new Date(year, monthNumber - 1, d)), day: d });
    while (cells.length % 7 !== 0) cells.push({ date: null, day: null });
    return cells;
  }, [year, monthNumber]);

  const itemsByDay = useMemo(() => {
    const map = new Map<string, DayItem[]>();
    const push = (date: string | null | undefined, item: DayItem) => {
      if (!date) return;
      const list = map.get(date) ?? [];
      list.push(item);
      map.set(date, list);
    };
    for (const task of tasks.items) {
      if (task.parent_id) continue;
      push(task.due_date?.slice(0, 10), { type: "task", label: task.title, done: task.completed, color: "#38bdf8" });
    }
    for (const m of monthMilestones) {
      push(m.due_date, { type: "milestone", label: m.title, done: m.done, color: "#ffb86b" });
    }
    for (const e of events.items) {
      push(e.start_at.slice(0, 10), { type: "event", label: e.title, done: false, color: "#a3e635" });
    }
    return map;
  }, [tasks.items, monthMilestones, events.items]);

  const selectedItems = selectedDay ? itemsByDay.get(selectedDay) ?? [] : [];
  const todayKey = toDateInput(new Date());

  return (
    <div>
      <PageHeader
        title="Monthly Planner"
        subtitle="Turn each month into a small, deliberate chapter: objectives, milestones, a calendar and an honest reflection."
        accent="#ffb86b"
        icon={<CalendarRange size={20} />}
        actions={
          <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-ink-900/70 p-1">
            <button className="rounded-lg p-1.5 text-ink-300 hover:bg-white/[0.06]" onClick={() => setPeriod(addMonths(period, -1))} aria-label="Previous month">
              <ChevronLeft size={16} />
            </button>
            <span className="min-w-[130px] text-center text-sm font-semibold text-ink-50">{formatMonth(period)}</span>
            <button className="rounded-lg p-1.5 text-ink-300 hover:bg-white/[0.06]" onClick={() => setPeriod(addMonths(period, 1))} aria-label="Next month">
              <ChevronRight size={16} />
            </button>
            {period !== monthKey() && (
              <Button size="sm" variant="ghost" onClick={() => setPeriod(monthKey())}>This month</Button>
            )}
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Objectives" value={monthGoals.length} hint={`${monthGoals.filter((g) => g.status === "completed").length} completed this month`} icon={<Target size={16} />} accent="#ffb86b" />
        <StatCard label="Average progress" value={`${avgProgress}%`} hint="Across this month's objectives" icon={<Flag size={16} />} accent="#7c6cff" />
        <StatCard label="Milestones" value={`${milestonesDone}/${monthMilestones.length}`} hint="Milestones checked off" icon={<Trophy size={16} />} accent="#2dd4bf" />
        <StatCard
          label="Tasks completed"
          value={tasks.items.filter((t) => t.completed && t.completed_at?.slice(0, 7) === period).length}
          hint="Tasks and subtasks checked off this month"
          icon={<ListTodo size={16} />}
          accent="#38bdf8"
        />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.15fr_1fr]">
        <div className="space-y-5">
          <GoalsPanel kind="monthly" period={period} accent="#ffb86b" />
          <ReflectionEditor
            kind="monthly"
            period={period}
            accent="#ffb86b"
            title={`Reflection · ${formatMonth(period)}`}
            description="Wins, challenges, lessons and anything you want to remember about this month."
          />
        </div>

        <div className="space-y-5">
          <Card>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink-200">{formatMonth(period)} at a glance</h2>
              <div className="flex items-center gap-3 text-[10px] text-ink-400">
                <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-sky" /> Tasks</span>
                <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-amber" /> Milestones</span>
                <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-lime" /> Events</span>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase tracking-wider text-ink-500">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                <div key={d} className="py-1">{d}</div>
              ))}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {days.map((cell, index) => {
                if (!cell.date) return <div key={`empty-${index}`} className="min-h-[68px] rounded-lg" />;
                const items = itemsByDay.get(cell.date) ?? [];
                const isToday = cell.date === todayKey;
                const isSelected = cell.date === selectedDay;
                return (
                  <button
                    key={cell.date}
                    onClick={() => setSelectedDay(cell.date === selectedDay ? null : cell.date)}
                    className={cn(
                      "flex min-h-[68px] flex-col items-stretch gap-1 rounded-lg border p-1.5 text-left transition",
                      isSelected
                        ? "border-amber/60 bg-amber/[0.08]"
                        : isToday
                          ? "border-accent/50 bg-accent/[0.06]"
                          : "border-white/[0.05] bg-white/[0.015] hover:border-white/[0.12] hover:bg-white/[0.04]",
                    )}
                  >
                    <span className={cn("text-[11px] font-semibold", isToday ? "text-accent-bright" : "text-ink-300")}>{cell.day}</span>
                    <span className="flex flex-col gap-0.5">
                      {items.slice(0, 2).map((item, i) => (
                        <span key={i} className={cn("flex items-center gap-1 truncate rounded px-1 py-0.5 text-[9px] leading-tight", item.done ? "text-ink-500 line-through" : "text-ink-200")} style={{ background: `${item.color}1a` }}>
                          <span className="h-1 w-1 shrink-0 rounded-full" style={{ background: item.color }} />
                          <span className="truncate">{item.label}</span>
                        </span>
                      ))}
                      {items.length > 2 && <span className="text-[9px] text-ink-500">+{items.length - 2} more</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          </Card>

          <Card>
            <h2 className="mb-3 text-sm font-semibold text-ink-200">
              {selectedDay ? formatDate(selectedDay, { weekday: "long", day: "numeric", month: "long" }) : "Select a day"}
            </h2>
            {!selectedDay ? (
              <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-6 text-center text-xs text-ink-500">
                Click any day in the calendar to see its tasks, milestones and events.
              </p>
            ) : selectedItems.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-6 text-center text-xs text-ink-500">Nothing scheduled on this day.</p>
            ) : (
              <ul className="space-y-2">
                {selectedItems.map((item, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 py-2">
                    <span className="flex min-w-0 items-center gap-2 text-[13px] text-ink-100">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: item.color }} />
                      <span className={cn("truncate", item.done && "text-ink-500 line-through")}>{item.label}</span>
                    </span>
                    <Badge tone={item.type === "task" ? "sky" : item.type === "milestone" ? "amber" : "lime"}>{item.type}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
