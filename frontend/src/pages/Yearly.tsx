import { useMemo, useState } from "react";
import { Award, ChevronLeft, ChevronRight, Flag, Plus, Target, Trash2, Trophy } from "lucide-react";
import { useCollection } from "../lib/hooks";
import { errorMessage, formatDate, formatMonth, todayISO } from "../lib/format";
import type { Achievement, Goal, Reflection, Task } from "../lib/types";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Modal,
  ProgressBar,
  StatCard,
  Textarea,
  useToast,
} from "../components/ui";
import { PageHeader } from "../components/AppLayout";
import GoalsPanel from "../components/GoalsPanel";
import ReflectionEditor from "../components/ReflectionEditor";

interface AchievementForm {
  title: string;
  description: string;
  date: string;
  category: string;
}

const emptyAchievement = (): AchievementForm => ({ title: "", description: "", date: todayISO(), category: "Personal" });

export default function Yearly() {
  const currentYear = String(new Date().getFullYear());
  const [year, setYear] = useState(currentYear);
  const goals = useCollection<Goal>("goals");
  const achievements = useCollection<Achievement>("achievements");
  const reflections = useCollection<Reflection>("reflections");
  const tasks = useCollection<Task>("tasks");
  const { toast } = useToast();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Achievement | null>(null);
  const [form, setForm] = useState<AchievementForm>(emptyAchievement());
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Achievement | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [archiveYear, setArchiveYear] = useState<string | null>(null);

  const yearGoals = useMemo(
    () => goals.items.filter((g) => g.kind === "yearly" && g.period === year),
    [goals.items, year],
  );
  const yearAchievements = useMemo(
    () => achievements.items.filter((a) => a.date?.startsWith(year)).sort((a, b) => (b.date || "").localeCompare(a.date || "")),
    [achievements.items, year],
  );
  const avgProgress = yearGoals.length ? Math.round(yearGoals.reduce((sum, g) => sum + g.progress, 0) / yearGoals.length) : 0;
  const yearCompletedTasks = (y: string) => tasks.items.filter((t) => t.completed && t.completed_at?.startsWith(y)).length;

  const archiveYears = useMemo(() => {
    const years = new Set<string>();
    for (const g of goals.items) if (g.kind === "yearly") years.add(g.period);
    for (const r of reflections.items) if (r.kind === "yearly") years.add(r.period);
    for (const a of achievements.items) if (a.date) years.add(a.date.slice(0, 4));
    for (const t of tasks.items) if (t.completed_at) years.add(t.completed_at.slice(0, 4));
    return [...years].sort().reverse();
  }, [goals.items, reflections.items, achievements.items, tasks.items]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyAchievement());
    setModalOpen(true);
  };

  const openEdit = (item: Achievement) => {
    setEditing(item);
    setForm({ title: item.title, description: item.description, date: item.date || "", category: item.category });
    setModalOpen(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.title.trim()) return;
    setSaving(true);
    try {
      const payload = { ...form, title: form.title.trim(), date: form.date || null };
      if (editing) {
        await achievements.update(editing.id, payload);
        toast("Achievement updated.");
      } else {
        await achievements.create(payload);
        toast("Achievement recorded.");
      }
      setModalOpen(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await achievements.remove(deleteTarget.id);
      toast("Achievement removed.");
      setDeleteTarget(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setDeleting(false);
    }
  };

  const archiveData = useMemo(() => {
    if (!archiveYear) return null;
    return {
      goals: goals.items.filter((g) => g.kind === "yearly" && g.period === archiveYear),
      monthlyGoals: goals.items.filter((g) => g.kind === "monthly" && g.period.startsWith(archiveYear)),
      achievements: achievements.items.filter((a) => a.date?.startsWith(archiveYear)),
      reflection: reflections.items.find((r) => r.kind === "yearly" && r.period === archiveYear),
      completedTasks: yearCompletedTasks(archiveYear),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [archiveYear, goals.items, achievements.items, reflections.items, tasks.items]);

  return (
    <div>
      <PageHeader
        title="Yearly Planner"
        subtitle="Zoom out. Set annual goals, collect achievements, reflect on the year and browse the chapters that came before."
        accent="#fb7185"
        icon={<Target size={20} />}
        actions={
          <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-ink-900/70 p-1">
            <button className="rounded-lg p-1.5 text-ink-300 hover:bg-white/[0.06]" onClick={() => setYear(String(Number(year) - 1))} aria-label="Previous year">
              <ChevronLeft size={16} />
            </button>
            <span className="min-w-[70px] text-center text-sm font-semibold text-ink-50">{year}</span>
            <button className="rounded-lg p-1.5 text-ink-300 hover:bg-white/[0.06]" onClick={() => setYear(String(Number(year) + 1))} aria-label="Next year">
              <ChevronRight size={16} />
            </button>
            {year !== currentYear && (
              <Button size="sm" variant="ghost" onClick={() => setYear(currentYear)}>This year</Button>
            )}
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Annual goals" value={yearGoals.length} hint={`${yearGoals.filter((g) => g.status === "completed").length} completed`} icon={<Target size={16} />} accent="#fb7185" />
        <StatCard label="Average progress" value={`${avgProgress}%`} hint="Across this year's goals" icon={<Flag size={16} />} accent="#7c6cff" />
        <StatCard label="Achievements" value={yearAchievements.length} hint="Moments worth remembering" icon={<Award size={16} />} accent="#ffb86b" />
        <StatCard label="Tasks completed" value={yearCompletedTasks(year)} hint="Tasks and subtasks finished this year" icon={<Trophy size={16} />} accent="#2dd4bf" />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.15fr_1fr]">
        <div className="space-y-5">
          <GoalsPanel kind="yearly" period={year} accent="#fb7185" />
          <ReflectionEditor
            kind="yearly"
            period={year}
            accent="#fb7185"
            title={`Yearly reflection · ${year}`}
            description="Look back on the whole year: what you won, what you survived and what you learned."
          />
        </div>

        <div className="space-y-5">
          <Card>
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-ink-200">Achievements · {year}</h2>
                <p className="mt-0.5 text-[11px] text-ink-500">Awards, milestones, personal wins — anything you want to remember.</p>
              </div>
              <Button size="sm" icon={<Plus size={14} />} onClick={openCreate} style={{ background: "#ffb86b", color: "#1a1206" }}>
                Add achievement
              </Button>
            </div>
            {yearAchievements.length === 0 ? (
              <EmptyState icon={<Award size={20} />} title="No achievements recorded for this year" text="Add one manually, or use the button on a competition to celebrate your result." action={<Button size="sm" variant="secondary" icon={<Plus size={14} />} onClick={openCreate}>Record an achievement</Button>} />
            ) : (
              <div className="space-y-2.5">
                {yearAchievements.map((item) => (
                  <div key={item.id} className="group flex items-start gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber/10 text-amber">
                      <Trophy size={16} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-ink-100">{item.title}</p>
                      {item.description && <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-ink-400">{item.description}</p>}
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Badge tone="amber">{item.category}</Badge>
                        <span className="text-[11px] text-ink-500">{formatDate(item.date)}</span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5 sm:opacity-0 sm:transition sm:group-hover:opacity-100">
                      <button onClick={() => openEdit(item)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Edit achievement">
                        <Flag size={14} />
                      </button>
                      <button onClick={() => setDeleteTarget(item)} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose/10 hover:text-rose" aria-label="Delete achievement">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <div className="mb-4">
              <h2 className="text-sm font-semibold text-ink-200">Previous-year archives</h2>
              <p className="mt-0.5 text-[11px] text-ink-500">Every year with data in your workspace. Nothing is ever deleted automatically.</p>
            </div>
            {archiveYears.length === 0 ? (
              <EmptyState icon={<Trophy size={20} />} title="No archived years yet" text="Once you add goals, achievements or completed tasks, each year appears here as a chapter." />
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {archiveYears.map((y) => {
                  const g = goals.items.filter((goal) => goal.kind === "yearly" && goal.period === y);
                  const a = achievements.items.filter((item) => item.date?.startsWith(y));
                  return (
                    <button key={y} onClick={() => setArchiveYear(y)} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5 text-left transition hover:border-rose/30 hover:bg-white/[0.04]">
                      <div className="flex items-center justify-between">
                        <p className="text-lg font-bold text-ink-50">{y}</p>
                        {y === currentYear && <Badge tone="rose">Current</Badge>}
                      </div>
                      <p className="mt-1 text-[11px] text-ink-400">{g.length} goals · {a.length} achievements · {yearCompletedTasks(y)} tasks done</p>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit achievement" : "New achievement"}
        subtitle="Saved to your yearly achievements timeline."
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" form="achievement-form" loading={saving}>{editing ? "Save changes" : "Add achievement"}</Button>
          </>
        }
      >
        <form id="achievement-form" onSubmit={submit} className="space-y-4">
          <Field label="Title">
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Won first place at Global Hack" autoFocus maxLength={255} required />
          </Field>
          <Field label="Description">
            <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What happened? Who was part of it? Why does it matter to you?" rows={3} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Date">
              <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </Field>
            <Field label="Category">
              <Input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="Personal" maxLength={80} list="achievement-categories" />
              <datalist id="achievement-categories">
                {["Personal", "Academic", "Tech", "Sports", "Career", "Creative"].map((c) => <option key={c} value={c} />)}
              </datalist>
            </Field>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(archiveYear)} onClose={() => setArchiveYear(null)} title={`Archive · ${archiveYear}`} subtitle="A read-only look back at this year." size="lg">
        {archiveData && (
          <div className="space-y-5">
            <div>
              <p className="section-title mb-2">Annual goals</p>
              {archiveData.goals.length === 0 ? (
                <p className="text-xs text-ink-500">No annual goals recorded.</p>
              ) : (
                <div className="space-y-2.5">
                  {archiveData.goals.map((g) => (
                    <div key={g.id} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-medium text-ink-100">{g.title}</p>
                        <span className="text-xs font-semibold text-ink-300">{g.progress}%</span>
                      </div>
                      {g.description && <p className="mt-1 text-xs text-ink-400">{g.description}</p>}
                      <ProgressBar value={g.progress} color={g.status === "completed" ? "#2dd4bf" : "#7c6cff"} className="mt-2" height="h-1.5" />
                    </div>
                  ))}
                </div>
              )}
              {archiveData.monthlyGoals.length > 0 && (
                <p className="mt-2 text-[11px] text-ink-500">
                  Plus {archiveData.monthlyGoals.length} monthly objectives across {new Set(archiveData.monthlyGoals.map((g) => g.period)).size} months · {archiveData.completedTasks} tasks completed.
                </p>
              )}
            </div>
            <div>
              <p className="section-title mb-2">Achievements</p>
              {archiveData.achievements.length === 0 ? (
                <p className="text-xs text-ink-500">No achievements recorded.</p>
              ) : (
                <ul className="space-y-2">
                  {archiveData.achievements.map((a) => (
                    <li key={a.id} className="flex items-start gap-2.5 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 py-2.5">
                      <Trophy size={14} className="mt-0.5 shrink-0 text-amber" />
                      <div>
                        <p className="text-[13px] font-medium text-ink-100">{a.title} <span className="font-normal text-ink-500">· {formatDate(a.date)}</span></p>
                        {a.description && <p className="mt-0.5 text-xs text-ink-400">{a.description}</p>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <p className="section-title mb-2">Reflection</p>
              {!archiveData.reflection ? (
                <p className="text-xs text-ink-500">No yearly reflection written for this year.</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {[
                    ["Wins", archiveData.reflection.wins],
                    ["Challenges", archiveData.reflection.challenges],
                    ["Lessons", archiveData.reflection.lessons],
                    ["Overall", archiveData.reflection.content],
                  ]
                    .filter(([, value]) => value)
                    .map(([label, value]) => (
                      <div key={label} className="rounded-xl border border-white/[0.05] bg-white/[0.02] p-3">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-ink-500">{label}</p>
                        <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-ink-300">{value}</p>
                      </div>
                    ))}
                </div>
              )}
            </div>
            <p className="text-[11px] text-ink-500">
              Viewing {formatMonth(`${archiveYear}-01`, { year: "numeric", month: undefined })}. Archive data comes from your live database and is never modified from this view.
            </p>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this achievement?"
        message={<>“{deleteTarget?.title}” will be permanently removed from your history.</>}
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
