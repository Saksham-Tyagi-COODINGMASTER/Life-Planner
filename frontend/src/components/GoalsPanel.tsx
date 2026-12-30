import { useMemo, useState } from "react";
import { CheckCircle2, Circle, Flag, Pencil, Plus, Target, Trash2 } from "lucide-react";
import type { Goal, Milestone } from "../lib/types";
import { useCollection } from "../lib/hooks";
import { cn, errorMessage, formatDate, todayISO } from "../lib/format";
import { Badge, Button, Card, ConfirmDialog, EmptyState, Field, Input, Modal, ProgressBar, Select, Textarea, useToast } from "./ui";

interface GoalForm {
  title: string;
  description: string;
  progress: number;
  status: Goal["status"];
}

const emptyGoal: GoalForm = { title: "", description: "", progress: 0, status: "active" };

export default function GoalsPanel({ kind, period, accent }: { kind: "monthly" | "yearly"; period: string; accent: string }) {
  const goals = useCollection<Goal>("goals");
  const milestones = useCollection<Milestone>("milestones");
  const { toast } = useToast();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Goal | null>(null);
  const [form, setForm] = useState<GoalForm>(emptyGoal);
  const [saving, setSaving] = useState(false);
  const [deleteGoal, setDeleteGoal] = useState<Goal | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [milestoneDrafts, setMilestoneDrafts] = useState<Record<number, { title: string; due: string }>>({});

  const periodGoals = useMemo(
    () => goals.items.filter((g) => g.kind === kind && g.period === period),
    [goals.items, kind, period],
  );
  const milestonesByGoal = useMemo(() => {
    const map = new Map<number, Milestone[]>();
    for (const m of milestones.items) {
      const list = map.get(m.goal_id) ?? [];
      list.push(m);
      map.set(m.goal_id, list);
    }
    return map;
  }, [milestones.items]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyGoal);
    setModalOpen(true);
  };

  const openEdit = (goal: Goal) => {
    setEditing(goal);
    setForm({ title: goal.title, description: goal.description, progress: goal.progress, status: goal.status });
    setModalOpen(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.title.trim()) return;
    setSaving(true);
    try {
      if (editing) {
        await goals.update(editing.id, form);
        toast("Goal updated.");
      } else {
        await goals.create({ ...form, kind, period });
        toast(kind === "monthly" ? "Monthly objective added." : "Annual goal added.");
      }
      setModalOpen(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const setProgress = async (goal: Goal, value: number) => {
    try {
      await goals.update(goal.id, { progress: value });
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const toggleMilestone = async (milestone: Milestone) => {
    try {
      await milestones.update(milestone.id, { done: !milestone.done });
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const addMilestone = async (goal: Goal) => {
    const draft = milestoneDrafts[goal.id] ?? { title: "", due: "" };
    if (!draft.title.trim()) return;
    try {
      await milestones.create({ goal_id: goal.id, title: draft.title.trim(), due_date: draft.due || null });
      setMilestoneDrafts((prev) => ({ ...prev, [goal.id]: { title: "", due: "" } }));
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const confirmDelete = async () => {
    if (!deleteGoal) return;
    setDeleting(true);
    try {
      await goals.remove(deleteGoal.id);
      await milestones.reload();
      toast("Goal deleted.");
      setDeleteGoal(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Card>
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-ink-200">
            {kind === "monthly" ? "Monthly objectives" : "Annual goals"} · {periodGoals.length}
          </h2>
          <p className="mt-0.5 text-[11px] text-ink-500">
            {kind === "monthly" ? "What do you want this month to stand for?" : "The big things you are building this year."}
          </p>
        </div>
        <Button size="sm" icon={<Plus size={14} />} onClick={openCreate} style={{ background: accent }}>
          {kind === "monthly" ? "Add objective" : "Add goal"}
        </Button>
      </div>

      {goals.error && <p className="mb-3 text-xs text-rose">{goals.error}</p>}

      {periodGoals.length === 0 ? (
        <EmptyState
          icon={<Target size={20} />}
          title={kind === "monthly" ? "No objectives for this month yet" : "No annual goals for this year yet"}
          text={kind === "monthly" ? "Pick two or three outcomes that would make this month feel complete." : "Write down the long-term milestones you want to reach by the end of the year."}
          action={<Button size="sm" variant="secondary" icon={<Plus size={14} />} onClick={openCreate}>Set your first one</Button>}
        />
      ) : (
        <div className="space-y-4">
          {periodGoals.map((goal) => {
            const items = milestonesByGoal.get(goal.id) ?? [];
            const done = items.filter((m) => m.done).length;
            const draft = milestoneDrafts[goal.id] ?? { title: "", due: "" };
            return (
              <div key={goal.id} className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-ink-50">{goal.title}</h3>
                      <Badge tone={goal.status === "completed" ? "teal" : goal.status === "archived" ? "neutral" : "accent"}>
                        {goal.status}
                      </Badge>
                    </div>
                    {goal.description && <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-ink-400">{goal.description}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button onClick={() => openEdit(goal)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Edit goal">
                      <Pencil size={14} />
                    </button>
                    <button onClick={() => setDeleteGoal(goal)} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose/10 hover:text-rose" aria-label="Delete goal">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <ProgressBar value={goal.progress} color={goal.status === "completed" ? "#2dd4bf" : accent} className="min-w-[140px] flex-1" />
                  <span className="w-10 text-right text-xs font-semibold text-ink-200">{goal.progress}%</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={goal.progress}
                    onChange={(e) => void setProgress(goal, Number(e.target.value))}
                    className="h-1.5 w-32 cursor-pointer accent-[#7c6cff]"
                    aria-label={`Progress for ${goal.title}`}
                  />
                </div>

                <div className="mt-4">
                  <p className="section-title mb-2 flex items-center gap-1.5">
                    <Flag size={12} /> Milestones · {done}/{items.length}
                  </p>
                  {items.length > 0 && (
                    <ul className="mb-2.5 space-y-1.5">
                      {items.map((m) => (
                        <li key={m.id} className="group flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition hover:bg-white/[0.03]">
                          <button onClick={() => void toggleMilestone(m)} className={cn("shrink-0 transition", m.done ? "text-teal" : "text-ink-500 hover:text-accent-bright")} aria-label={m.done ? "Mark milestone open" : "Mark milestone done"}>
                            {m.done ? <CheckCircle2 size={16} /> : <Circle size={16} />}
                          </button>
                          <span className={cn("flex-1 text-[13px]", m.done ? "text-ink-500 line-through" : "text-ink-200")}>{m.title}</span>
                          {m.due_date && <span className="text-[11px] text-ink-500">{formatDate(m.due_date, { year: undefined })}</span>}
                          <button
                            onClick={async () => {
                              try {
                                await milestones.remove(m.id);
                              } catch (err) {
                                toast(errorMessage(err), "error");
                              }
                            }}
                            className="rounded p-1 text-ink-500 opacity-0 transition hover:text-rose group-hover:opacity-100"
                            aria-label="Delete milestone"
                          >
                            <Trash2 size={12} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Input
                      value={draft.title}
                      onChange={(e) => setMilestoneDrafts((prev) => ({ ...prev, [goal.id]: { ...draft, title: e.target.value } }))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void addMilestone(goal);
                        }
                      }}
                      placeholder="Add a milestone…"
                      className="min-w-[160px] flex-1 py-2 text-xs"
                      maxLength={255}
                    />
                    <Input
                      type="date"
                      value={draft.due}
                      onChange={(e) => setMilestoneDrafts((prev) => ({ ...prev, [goal.id]: { ...draft, due: e.target.value } }))}
                      className="w-auto py-2 text-xs"
                      aria-label="Milestone due date"
                    />
                    <Button size="sm" variant="secondary" icon={<Plus size={13} />} onClick={() => void addMilestone(goal)}>
                      Add
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit goal" : kind === "monthly" ? "New monthly objective" : "New annual goal"}
        subtitle={kind === "monthly" ? `For ${period}` : `For ${period}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" form="goal-form" loading={saving}>{editing ? "Save changes" : "Add goal"}</Button>
          </>
        }
      >
        <form id="goal-form" onSubmit={submit} className="space-y-4">
          <Field label="Title">
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={kind === "monthly" ? "e.g. Finish the algorithms course" : "e.g. Launch three side projects"} autoFocus maxLength={255} required />
          </Field>
          <Field label="Why it matters">
            <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Describe the outcome and how you will know you reached it." rows={3} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label={`Progress · ${form.progress}%`}>
              <input type="range" min={0} max={100} step={5} value={form.progress} onChange={(e) => setForm({ ...form, progress: Number(e.target.value) })} className="mt-2 w-full accent-[#7c6cff]" />
            </Field>
            <Field label="Status">
              <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Goal["status"] })}>
                <option value="active">Active</option>
                <option value="completed">Completed</option>
                <option value="archived">Archived</option>
              </Select>
            </Field>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteGoal)}
        title="Delete this goal?"
        message={
          <>
            <span className="font-semibold text-ink-100">{deleteGoal?.title}</span> and its milestones will be permanently removed. This cannot be undone.
          </>
        }
        busy={deleting}
        onCancel={() => setDeleteGoal(null)}
        onConfirm={() => void confirmDelete()}
      />
    </Card>
  );
}

export { todayISO };
