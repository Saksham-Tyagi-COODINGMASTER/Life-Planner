import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  BellRing,
  CalendarCheck2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  ListTodo,
  Pencil,
  Plus,
  Repeat,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { DailyNote, Project, Task } from "../lib/types";
import { useCollection } from "../lib/hooks";
import {
  cn,
  deadlineLabel,
  errorMessage,
  formatDate,
  formatDateTime,
  formatTime,
  fromDateTimeInput,
  parseDate,
  toDateInput,
  toDateTimeInput,
  todayISO,
} from "../lib/format";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  PageLoader,
  ProgressBar,
  Select,
  StatCard,
  Textarea,
  useToast,
} from "../components/ui";
import { PageHeader } from "../components/AppLayout";
import { SeriesBar } from "../components/charts";

const PRIORITY_TONES: Record<string, "neutral" | "sky" | "amber" | "rose"> = {
  low: "neutral",
  medium: "sky",
  high: "amber",
  urgent: "rose",
};

const PRIORITY_COLORS: Record<string, string> = {
  low: "#6f7a91",
  medium: "#38bdf8",
  high: "#ffb86b",
  urgent: "#fb7185",
};

interface TaskForm {
  title: string;
  notes: string;
  priority: Task["priority"];
  category: string;
  due_date: string;
  reminder_at: string;
  recurrence: Task["recurrence"];
  parent_id: string;
  project_id: string;
}

const emptyForm = (date: string, parentId = ""): TaskForm => ({
  title: "",
  notes: "",
  priority: "medium",
  category: "General",
  due_date: `${date}T09:00`,
  reminder_at: "",
  recurrence: "none",
  parent_id: parentId,
  project_id: "",
});

export default function Daily() {
  const tasks = useCollection<Task>("tasks");
  const notes = useCollection<DailyNote>("daily-notes");
  const projects = useCollection<Project>("projects");
  const { toast } = useToast();

  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [form, setForm] = useState<TaskForm>(emptyForm(todayISO()));
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [noteStatus, setNoteStatus] = useState<"idle" | "saving" | "saved">("idle");
  const noteInitialised = useRef(false);
  const noteTimer = useRef<number | null>(null);

  const childrenByParent = useMemo(() => {
    const map = new Map<number, Task[]>();
    for (const task of tasks.items) {
      if (task.parent_id) {
        const list = map.get(task.parent_id) ?? [];
        list.push(task);
        map.set(task.parent_id, list);
      }
    }
    return map;
  }, [tasks.items]);

  const topLevel = useMemo(() => tasks.items.filter((t) => !t.parent_id), [tasks.items]);
  const forDate = useMemo(
    () => topLevel.filter((t) => t.due_date && t.due_date.slice(0, 10) === selectedDate),
    [topLevel, selectedDate],
  );
  const overdue = useMemo(
    () => topLevel.filter((t) => !t.completed && t.due_date && t.due_date.slice(0, 10) < selectedDate),
    [topLevel, selectedDate],
  );
  const unscheduled = useMemo(() => topLevel.filter((t) => !t.due_date && !t.completed), [topLevel]);

  // ---- daily note ------------------------------------------------------
  const currentNote = useMemo(
    () => notes.items.find((n) => n.date === selectedDate),
    [notes.items, selectedDate],
  );

  useEffect(() => {
    noteInitialised.current = false;
    setNoteDraft(currentNote?.content ?? "");
    setNoteStatus("idle");
    const handle = window.setTimeout(() => {
      noteInitialised.current = true;
    }, 50);
    return () => window.clearTimeout(handle);
  }, [selectedDate, currentNote?.id, currentNote?.content]);

  const saveNote = async (content: string) => {
    if (!noteInitialised.current) return;
    setNoteStatus("saving");
    try {
      if (currentNote) {
        const updated = await notes.update(currentNote.id, { content });
        if (updated.content !== content) {
          // keep draft as the user typed it
        }
      } else if (content.trim()) {
        await notes.create({ date: selectedDate, content });
      }
      setNoteStatus("saved");
    } catch (err) {
      setNoteStatus("idle");
      toast(errorMessage(err), "error");
    }
  };

  const onNoteChange = (value: string) => {
    setNoteDraft(value);
    setNoteStatus("saving");
    if (noteTimer.current) window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => {
      void saveNote(value);
    }, 700);
  };

  // ---- task form -------------------------------------------------------
  const openCreate = (parentId = "") => {
    setEditing(null);
    setForm(emptyForm(selectedDate, parentId));
    setFormOpen(true);
  };

  const openEdit = (task: Task) => {
    setEditing(task);
    setForm({
      title: task.title,
      notes: task.notes,
      priority: task.priority,
      category: task.category,
      due_date: toDateTimeInput(task.due_date),
      reminder_at: toDateTimeInput(task.reminder_at),
      recurrence: task.recurrence,
      parent_id: task.parent_id ? String(task.parent_id) : "",
      project_id: task.project_id ? String(task.project_id) : "",
    });
    setFormOpen(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.title.trim()) return;
    setSaving(true);
    const payload = {
      title: form.title.trim(),
      notes: form.notes,
      priority: form.priority,
      category: form.category.trim() || "General",
      due_date: fromDateTimeInput(form.due_date),
      reminder_at: fromDateTimeInput(form.reminder_at),
      recurrence: form.recurrence,
      parent_id: form.parent_id ? Number(form.parent_id) : null,
      project_id: form.project_id ? Number(form.project_id) : null,
    };
    try {
      if (editing) {
        await tasks.update(editing.id, payload);
        toast("Task updated.");
      } else {
        await tasks.create(payload);
        toast(payload.parent_id ? "Subtask added." : "Task added.");
      }
      setFormOpen(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (task: Task) => {
    const completed = !task.completed;
    const previous = tasks.items;
    // Update the list immediately while the server persists the change.
    tasks.setItems((items) => items.map((item) => item.id === task.id ? { ...item, completed } : item));
    try {
      const updated = await tasks.update(task.id, { completed });
      if (updated.completed && updated.recurrence !== "none") {
        // Recurring completion creates the next occurrence on the server.
        await tasks.reload();
        toast("Task completed. Next occurrence scheduled.");
      }
    } catch (err) {
      tasks.setItems(previous);
      toast(errorMessage(err), "error");
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await tasks.remove(deleteTarget.id);
      const childIds = (childrenByParent.get(deleteTarget.id) ?? []).map((c) => c.id);
      if (childIds.length) await tasks.reload();
      toast(targetSubtaskMessage(deleteTarget, childIds.length));
      setDeleteTarget(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setDeleting(false);
    }
  };

  const targetSubtaskMessage = (_task: Task, subtasks: number) =>
    subtasks > 0 ? `Task deleted with ${subtasks} ${subtasks === 1 ? "subtask" : "subtasks"}.` : "Task deleted.";

  const shiftDate = (days: number) => {
    const date = parseDate(selectedDate) ?? new Date();
    date.setDate(date.getDate() + days);
    setSelectedDate(toDateInput(date));
  };

  const requestReminders = async () => {
    if (typeof Notification === "undefined") {
      toast("This browser does not support desktop notifications. In-app reminders still work while the planner is open.", "info");
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission === "granted") toast("Desktop reminders enabled for this browser.");
    else toast("Notification permission was not granted. In-app reminders still work while the planner is open.", "info");
  };

  // ---- statistics ------------------------------------------------------
  const stats = useMemo(() => {
    const doneOnDate = tasks.items.filter((t) => t.completed && t.completed_at?.slice(0, 10) === selectedDate).length;
    const last7: Array<{ label: string; completed: number; date: string }> = [];
    for (let i = 6; i >= 0; i -= 1) {
      const day = new Date();
      day.setDate(day.getDate() - i);
      const key = toDateInput(day);
      last7.push({
        date: key,
        label: day.toLocaleDateString(undefined, { weekday: "short" }),
        completed: tasks.items.filter((t) => t.completed && t.completed_at?.slice(0, 10) === key).length,
      });
    }
    const scheduled = forDate.length;
    const completedScheduled = forDate.filter((t) => t.completed).length;
    const rate = scheduled ? Math.round((completedScheduled / scheduled) * 100) : 0;
    const weekTotal = last7.reduce((sum, d) => sum + d.completed, 0);
    const byCategory = new Map<string, number>();
    for (const t of tasks.items) {
      if (t.completed) byCategory.set(t.category, (byCategory.get(t.category) ?? 0) + 1);
    }
    return { doneOnDate, last7, rate, weekTotal, byCategory: [...byCategory.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6) };
  }, [tasks.items, selectedDate, forDate]);

  if (tasks.loading && tasks.items.length === 0 && !tasks.error) return <PageLoader label="Loading your tasks…" />;
  if (tasks.error) return <ErrorState message={tasks.error} onRetry={() => void tasks.reload()} />;

  const renderTask = (task: Task, depth = 0) => {
    const subtasks = childrenByParent.get(task.id) ?? [];
    const doneSub = subtasks.filter((s) => s.completed).length;
    const project = projects.items.find((p) => p.id === task.project_id);
    const overdueTask = !task.completed && task.due_date && task.due_date.slice(0, 10) < selectedDate;
    return (
      <div key={task.id}>
        <div
          className={cn(
            "group flex items-start gap-3 rounded-xl border px-3 py-3 transition",
            task.completed ? "border-white/[0.04] bg-white/[0.01]" : "border-white/[0.06] bg-white/[0.025] hover:border-white/[0.12]",
          )}
          style={depth === 0 ? { borderLeft: `3px solid ${PRIORITY_COLORS[task.priority]}` } : undefined}
        >
          <button onClick={() => void toggle(task)} className={cn("mt-0.5 shrink-0 transition", task.completed ? "text-teal" : "text-ink-500 hover:text-accent-bright")} aria-label={task.completed ? "Reopen task" : "Complete task"}>
            {task.completed ? <CheckCircle2 size={19} /> : <Circle size={19} />}
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className={cn("text-sm font-medium", task.completed ? "text-ink-500 line-through" : "text-ink-100")}>{task.title}</p>
              <Badge tone={PRIORITY_TONES[task.priority]}>{task.priority}</Badge>
              <span className="chip">{task.category}</span>
              {task.recurrence !== "none" && (
                <span className="chip"><Repeat size={11} /> {task.recurrence}</span>
              )}
              {project && <span className="chip" style={{ color: project.color }}>{project.name}</span>}
            </div>
            {(task.notes || task.due_date || task.reminder_at || subtasks.length > 0) && (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-400">
                {task.due_date && <span className={overdueTask ? "text-rose" : ""}>{formatDateTime(task.due_date)}</span>}
                {task.reminder_at && (
                  <span className="flex items-center gap-1"><Bell size={11} /> {formatDateTime(task.reminder_at)}</span>
                )}
                {subtasks.length > 0 && <span>{doneSub}/{subtasks.length} subtasks</span>}
                {task.completed_at && <span className="text-teal">Completed {formatDate(task.completed_at)}</span>}
              </div>
            )}
            {task.notes && <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-ink-400">{task.notes}</p>}
            {subtasks.length > 0 && (
              <div className="mt-2">
                <ProgressBar value={subtasks.length ? (doneSub / subtasks.length) * 100 : 0} color="#2dd4bf" height="h-1" />
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-0.5 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100">
            {depth === 0 && (
              <button onClick={() => openCreate(String(task.id))} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-teal" title="Add subtask" aria-label="Add subtask">
                <Plus size={15} />
              </button>
            )}
            <button onClick={() => openEdit(task)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" title="Edit task" aria-label="Edit task">
              <Pencil size={14} />
            </button>
            <button onClick={() => setDeleteTarget(task)} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose/10 hover:text-rose" title="Delete task" aria-label="Delete task">
              <Trash2 size={14} />
            </button>
          </div>
        </div>
        {subtasks.length > 0 && (
          <div className="ml-6 mt-1.5 space-y-1.5 border-l border-white/[0.06] pl-3">
            {subtasks.map((child) => renderTask(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const selectedLabel = formatDate(selectedDate, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const candidatesForParent = topLevel.filter((t) => !t.parent_id && (!editing || t.id !== editing.id));

  return (
    <div>
      <PageHeader
        title="Daily Planner"
        subtitle="Capture what matters today, break it into steps, and build a calm, steady rhythm."
        accent="#38bdf8"
        icon={<ListTodo size={20} />}
        actions={
          <>
            <Button variant="secondary" size="sm" icon={<BellRing size={15} />} onClick={() => void requestReminders()}>
              Enable reminders
            </Button>
            <Button size="sm" icon={<Plus size={15} />} onClick={() => openCreate()}>
              New task
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Completed on this day" value={stats.doneOnDate} hint={`${forDate.filter((t) => t.completed).length}/${forDate.length} scheduled tasks done`} icon={<CheckCircle2 size={16} />} accent="#2dd4bf" />
        <StatCard label="Day completion" value={`${stats.rate}%`} hint="Share of this day's scheduled tasks that are complete" icon={<CalendarCheck2 size={16} />} accent="#38bdf8" />
        <StatCard label="Completed · last 7 days" value={stats.weekTotal} hint="Tasks and subtasks checked off" icon={<Sparkles size={16} />} accent="#7c6cff" />
        <StatCard label="Open tasks" value={tasks.items.filter((t) => !t.completed).length} hint={overdue.length > 0 ? `${overdue.length} overdue before ${formatDate(selectedDate, { year: undefined })}` : "Nothing overdue"} icon={<ListTodo size={16} />} accent={overdue.length > 0 ? "#fb7185" : "#ffb86b"} />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <div className="space-y-5">
          <Card padded={false}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3.5">
              <div className="flex items-center gap-2">
                <button className="rounded-lg border border-white/[0.08] p-1.5 text-ink-300 hover:bg-white/[0.06]" onClick={() => shiftDate(-1)} aria-label="Previous day">
                  <ChevronLeft size={16} />
                </button>
                <div className="px-1">
                  <p className="text-sm font-semibold text-ink-50">{selectedLabel}</p>
                  <p className="text-[11px] text-ink-400">{selectedDate === todayISO() ? "Today" : deadlineLabel(selectedDate)}</p>
                </div>
                <button className="rounded-lg border border-white/[0.08] p-1.5 text-ink-300 hover:bg-white/[0.06]" onClick={() => shiftDate(1)} aria-label="Next day">
                  <ChevronRight size={16} />
                </button>
                {selectedDate !== todayISO() && (
                  <Button variant="ghost" size="sm" onClick={() => setSelectedDate(todayISO())}>Today</Button>
                )}
              </div>
              <Input type="date" value={selectedDate} onChange={(e) => e.target.value && setSelectedDate(e.target.value)} className="w-auto py-1.5 text-xs" />
            </div>

            <div className="space-y-4 p-4">
              {forDate.length === 0 && overdue.length === 0 && unscheduled.length === 0 ? (
                <EmptyState
                  icon={<ListTodo size={20} />}
                  title="A clear day"
                  text="Nothing is scheduled for this date yet. Add your first task and it will appear here instantly."
                  action={<Button size="sm" icon={<Plus size={14} />} onClick={() => openCreate()}>Add a task</Button>}
                />
              ) : (
                <>
                  <div>
                    <p className="section-title mb-2">Scheduled · {forDate.length}</p>
                    {forDate.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-white/[0.07] px-3 py-4 text-center text-xs text-ink-500">No tasks scheduled for this day.</p>
                    ) : (
                      <div className="space-y-2">{forDate.map((t) => renderTask(t))}</div>
                    )}
                  </div>
                  {overdue.length > 0 && (
                    <div>
                      <p className="section-title mb-2 text-rose">Overdue · {overdue.length}</p>
                      <div className="space-y-2">{overdue.map((t) => renderTask(t))}</div>
                    </div>
                  )}
                  {unscheduled.length > 0 && (
                    <div>
                      <p className="section-title mb-2">Someday · no due date · {unscheduled.length}</p>
                      <div className="space-y-2">{unscheduled.map((t) => renderTask(t))}</div>
                    </div>
                  )}
                </>
              )}
            </div>
          </Card>

          <Card>
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-ink-200">Daily note</h2>
                <p className="text-[11px] text-ink-500">Saved automatically for {formatDate(selectedDate)}.</p>
              </div>
              <span className={cn("text-[11px] font-medium", noteStatus === "saved" ? "text-teal" : "text-ink-500")}>
                {noteStatus === "saving" ? "Saving…" : noteStatus === "saved" ? "Saved" : ""}
              </span>
            </div>
            <Textarea
              value={noteDraft}
              onChange={(e) => onNoteChange(e.target.value)}
              placeholder="How did the day go? What mattered? What will you carry into tomorrow?"
              rows={5}
            />
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <h2 className="mb-3 text-sm font-semibold text-ink-200">Productivity · last 7 days</h2>
            <SeriesBar data={stats.last7} xKey="label" series={[{ key: "completed", name: "Completed", color: "#38bdf8" }]} height={190} />
            <p className="mt-2 text-[11px] text-ink-500">Counts every task and subtask completed on each day.</p>
          </Card>

          <Card>
            <h2 className="mb-3 text-sm font-semibold text-ink-200">Completed by category</h2>
            {stats.byCategory.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-5 text-center text-xs text-ink-500">Complete a task to start seeing your category mix.</p>
            ) : (
              <div className="space-y-3">
                {stats.byCategory.map(([category, count], index) => {
                  const max = stats.byCategory[0][1] || 1;
                  const colors = ["#38bdf8", "#7c6cff", "#2dd4bf", "#ffb86b", "#fb7185", "#a3e635"];
                  return (
                    <div key={category}>
                      <div className="mb-1 flex justify-between text-xs">
                        <span className="text-ink-300">{category}</span>
                        <span className="text-ink-400">{count}</span>
                      </div>
                      <ProgressBar value={(count / max) * 100} color={colors[index % colors.length]} height="h-1.5" />
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card className="bg-gradient-to-br from-accent/[0.12] to-transparent">
            <h2 className="text-sm font-semibold text-ink-100">Make routines automatic</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-400">
              Set a task's repeat option to daily, weekdays, weekly or monthly. When you complete it, Lifetime Planner
              schedules the next occurrence for you and keeps the history.
            </p>
            <div className="mt-3 flex items-center gap-2 text-[11px] text-ink-400">
              <Bell size={13} className="text-amber" /> Reminders fire as browser notifications and in-app toasts while the planner is open.
            </div>
          </Card>
        </div>
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? "Edit task" : form.parent_id ? "New subtask" : "New task"}
        subtitle={editing ? `Created ${formatDate(editing.created_at)}` : "Saved to the local database immediately."}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button type="submit" form="task-form" loading={saving}>{editing ? "Save changes" : form.parent_id ? "Add subtask" : "Add task"}</Button>
          </>
        }
      >
        <form id="task-form" onSubmit={submit} className="space-y-4">
          <Field label="Title">
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="What needs to be done?" autoFocus maxLength={255} required />
          </Field>
          <Field label="Notes">
            <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Details, links, context…" rows={3} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Priority">
              <Select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as Task["priority"] })}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </Select>
            </Field>
            <Field label="Category">
              <Input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="General" maxLength={80} list="task-categories" />
              <datalist id="task-categories">
                {["General", "Study", "Work", "Health", "Personal", "Coding", "Finance", "Errands"].map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>
            <Field label="Repeat">
              <Select value={form.recurrence} onChange={(e) => setForm({ ...form, recurrence: e.target.value as Task["recurrence"] })}>
                <option value="none">Does not repeat</option>
                <option value="daily">Every day</option>
                <option value="weekdays">Weekdays (Mon–Fri)</option>
                <option value="weekly">Every week</option>
                <option value="monthly">Every month</option>
              </Select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Due date & time">
              <Input type="datetime-local" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
            </Field>
            <Field label="Reminder">
              <Input type="datetime-local" value={form.reminder_at} onChange={(e) => setForm({ ...form, reminder_at: e.target.value })} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Part of task (subtask)" hint="Leave empty for a top-level task.">
              <Select value={form.parent_id} onChange={(e) => setForm({ ...form, parent_id: e.target.value })}>
                <option value="">None</option>
                {candidatesForParent.map((t) => (
                  <option key={t.id} value={t.id}>{t.title}</option>
                ))}
              </Select>
            </Field>
            <Field label="Linked project" hint="Optional. Shows the task inside that project.">
              <Select value={form.project_id} onChange={(e) => setForm({ ...form, project_id: e.target.value })}>
                <option value="">None</option>
                {projects.items.filter((p) => !p.archived).map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </Select>
            </Field>
          </div>
          {editing && editing.completed && (
            <p className="rounded-xl border border-teal/20 bg-teal/[0.06] px-3 py-2 text-xs text-teal">
              This task is completed{editing.completed_at ? ` (${formatTime(editing.completed_at)})` : ""}. Reopen it from the list to edit completion state.
            </p>
          )}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this task?"
        message={
          <>
            <span className="font-semibold text-ink-100">{deleteTarget?.title}</span> will be permanently removed.
            {deleteTarget && (childrenByParent.get(deleteTarget.id)?.length ?? 0) > 0 && (
              <> Its {childrenByParent.get(deleteTarget.id)?.length} subtasks will be removed too.</>
            )}
          </>
        }
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
