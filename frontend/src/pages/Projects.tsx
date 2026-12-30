import { useMemo, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  CheckCircle2,
  Circle,
  ExternalLink,
  FolderKanban,
  Github,
  Pencil,
  Plus,
  Rocket,
  Trash2,
} from "lucide-react";
import type { Project, ProjectMilestone, Task } from "../lib/types";
import { useCollection } from "../lib/hooks";
import { cn, errorMessage, formatDate, parseTech, todayISO } from "../lib/format";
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
  Tabs,
  Textarea,
  Toggle,
  useToast,
} from "../components/ui";
import { PageHeader } from "../components/AppLayout";

const PROJECT_COLORS = ["#7c6cff", "#38bdf8", "#2dd4bf", "#ffb86b", "#fb7185", "#fb923c", "#a3e635", "#c084fc"];

const STATUS_TONE: Record<string, "accent" | "teal" | "amber" | "neutral" | "sky"> = {
  idea: "amber",
  active: "accent",
  paused: "amber",
  completed: "teal",
  archived: "neutral",
};

interface ProjectForm {
  name: string;
  description: string;
  tech: string;
  status: Project["status"];
  github_url: string;
  docs_url: string;
  start_date: string;
  end_date: string;
  archived: boolean;
  color: string;
}

const emptyForm = (): ProjectForm => ({
  name: "",
  description: "",
  tech: "",
  status: "active",
  github_url: "",
  docs_url: "",
  start_date: todayISO(),
  end_date: "",
  archived: false,
  color: PROJECT_COLORS[0],
});

export default function Projects() {
  const projects = useCollection<Project>("projects");
  const milestones = useCollection<ProjectMilestone>("project-milestones");
  const tasks = useCollection<Task>("tasks");
  const { toast } = useToast();

  const [tab, setTab] = useState<"active" | "archived" | "all">("active");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [form, setForm] = useState<ProjectForm>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [milestoneDraft, setMilestoneDraft] = useState({ title: "", due: "" });
  const [taskDraft, setTaskDraft] = useState("");

  const milestonesByProject = useMemo(() => {
    const map = new Map<number, ProjectMilestone[]>();
    for (const m of milestones.items) {
      const list = map.get(m.project_id) ?? [];
      list.push(m);
      map.set(m.project_id, list);
    }
    return map;
  }, [milestones.items]);

  const tasksByProject = useMemo(() => {
    const map = new Map<number, Task[]>();
    for (const t of tasks.items) {
      if (!t.project_id) continue;
      const list = map.get(t.project_id) ?? [];
      list.push(t);
      map.set(t.project_id, list);
    }
    return map;
  }, [tasks.items]);

  const progressFor = (project: Project) => {
    const ms = milestonesByProject.get(project.id) ?? [];
    if (ms.length === 0) return project.status === "completed" ? 100 : 0;
    return Math.round((ms.filter((m) => m.done).length / ms.length) * 100);
  };

  const filtered = useMemo(() => {
    let list = projects.items;
    if (tab === "active") list = list.filter((p) => !p.archived);
    if (tab === "archived") list = list.filter((p) => p.archived);
    return [...list].sort((a, b) => Number(a.archived) - Number(b.archived) || b.updated_at.localeCompare(a.updated_at));
  }, [projects.items, tab]);

  const detail = detailId !== null ? projects.items.find((p) => p.id === detailId) ?? null : null;

  const openForm = (project?: Project) => {
    if (project) {
      setEditing(project);
      setForm({
        name: project.name,
        description: project.description,
        tech: project.tech.join(", "),
        status: project.status,
        github_url: project.github_url,
        docs_url: project.docs_url,
        start_date: project.start_date || "",
        end_date: project.end_date || "",
        archived: project.archived,
        color: project.color,
      });
    } else {
      setEditing(null);
      setForm({ ...emptyForm(), color: PROJECT_COLORS[projects.items.length % PROJECT_COLORS.length] });
    }
    setModalOpen(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description,
        tech: parseTech(form.tech),
        status: form.status,
        github_url: form.github_url.trim(),
        docs_url: form.docs_url.trim(),
        start_date: form.start_date || null,
        end_date: form.end_date || null,
        archived: form.archived,
        color: form.color,
      };
      if (editing) {
        await projects.update(editing.id, payload);
        toast("Project updated.");
      } else {
        await projects.create(payload);
        toast("Project created.");
      }
      setModalOpen(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const toggleArchive = async (project: Project) => {
    try {
      await projects.update(project.id, { archived: !project.archived });
      toast(project.archived ? "Project restored to active list." : "Project archived. You can restore it anytime.");
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await projects.remove(deleteTarget.id);
      await Promise.all([milestones.reload(), tasks.reload()]);
      toast("Project deleted.");
      if (detailId === deleteTarget.id) setDetailId(null);
      setDeleteTarget(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setDeleting(false);
    }
  };

  const addMilestone = async () => {
    if (!detail || !milestoneDraft.title.trim()) return;
    try {
      await milestones.create({ project_id: detail.id, title: milestoneDraft.title.trim(), due_date: milestoneDraft.due || null });
      setMilestoneDraft({ title: "", due: "" });
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const addTask = async () => {
    if (!detail || !taskDraft.trim()) return;
    try {
      await tasks.create({ title: taskDraft.trim(), project_id: detail.id, due_date: `${todayISO()}T18:00`, category: "Project" });
      setTaskDraft("");
      toast("Task linked to this project.");
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  if (projects.loading && projects.items.length === 0 && !projects.error) return <PageLoader label="Loading projects…" />;
  if (projects.error) return <ErrorState message={projects.error} onRetry={() => void projects.reload()} />;

  const activeCount = projects.items.filter((p) => !p.archived).length;
  const archivedCount = projects.items.filter((p) => p.archived).length;
  const completedCount = projects.items.filter((p) => p.status === "completed").length;

  return (
    <div>
      <PageHeader
        title="Projects"
        subtitle="Everything you are building: descriptions, tech stacks, milestones, linked tasks, GitHub links and documentation."
        accent="#7c6cff"
        icon={<Rocket size={20} />}
        actions={
          <Button size="sm" icon={<Plus size={15} />} onClick={() => openForm()}>
            New project
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Active projects" value={activeCount} hint="Projects in your current focus" icon={<FolderKanban size={16} />} accent="#7c6cff" />
        <StatCard label="Completed" value={completedCount} hint="Finished projects" icon={<CheckCircle2 size={16} />} accent="#2dd4bf" />
        <StatCard label="Archived" value={archivedCount} hint="Kept safely, out of the way" icon={<Archive size={16} />} accent="#ffb86b" />
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "active", label: "Active", count: activeCount },
            { id: "archived", label: "Archived", count: archivedCount },
            { id: "all", label: "All", count: projects.items.length },
          ]}
        />
      </div>

      {filtered.length === 0 ? (
        <div className="mt-5">
          <EmptyState
            icon={<Rocket size={22} />}
            title={tab === "archived" ? "No archived projects" : "No projects yet"}
            text={tab === "archived" ? "Archived projects stay here forever so you can revisit them." : "Create a project, add milestones and connect your tasks to it."}
            action={tab !== "archived" ? <Button size="sm" icon={<Plus size={14} />} onClick={() => openForm()}>Create a project</Button> : undefined}
          />
        </div>
      ) : (
        <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((project) => {
            const progress = progressFor(project);
            const ms = milestonesByProject.get(project.id) ?? [];
            const linked = tasksByProject.get(project.id) ?? [];
            const openTasks = linked.filter((t) => !t.completed).length;
            return (
              <Card key={project.id} hover className={cn("flex flex-col", project.archived && "opacity-80")}>
                <div className="flex items-start justify-between gap-3">
                  <button onClick={() => setDetailId(project.id)} className="flex min-w-0 items-start gap-3 text-left">
                    <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.07]" style={{ background: `${project.color}1c`, color: project.color }}>
                      <Rocket size={18} />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-ink-50 hover:text-white">{project.name}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                        <Badge tone={STATUS_TONE[project.status]}>{project.status}</Badge>
                        {project.archived && <Badge tone="neutral">archived</Badge>}
                      </span>
                    </span>
                  </button>
                  <div className="flex shrink-0 gap-0.5">
                    <button onClick={() => openForm(project)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Edit project"><Pencil size={14} /></button>
                  </div>
                </div>

                {project.description && <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-ink-400">{project.description}</p>}

                {project.tech.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {project.tech.slice(0, 6).map((tech) => (
                      <span key={tech} className="chip">{tech}</span>
                    ))}
                    {project.tech.length > 6 && <span className="chip">+{project.tech.length - 6}</span>}
                  </div>
                )}

                <div className="mt-4">
                  <div className="mb-1.5 flex justify-between text-[11px]">
                    <span className="text-ink-400">{ms.length > 0 ? `${ms.filter((m) => m.done).length}/${ms.length} milestones` : "Milestone progress"}</span>
                    <span className="font-semibold text-ink-200">{progress}%</span>
                  </div>
                  <ProgressBar value={progress} color={project.color} />
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.05] pt-3">
                  <span className="text-[11px] text-ink-500">
                    {linked.length > 0 ? `${openTasks} open of ${linked.length} linked tasks` : "No linked tasks"}
                    {project.start_date ? ` · since ${formatDate(project.start_date, { year: undefined })}` : ""}
                  </span>
                  <div className="flex items-center gap-1">
                    {project.github_url && (
                      <a href={project.github_url} target="_blank" rel="noreferrer" className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" title="GitHub repository" aria-label="Open GitHub repository"><Github size={15} /></a>
                    )}
                    {project.docs_url && (
                      <a href={project.docs_url} target="_blank" rel="noreferrer" className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" title="Documentation" aria-label="Open documentation"><BookOpen size={15} /></a>
                    )}
                    <button onClick={() => void toggleArchive(project)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-amber" title={project.archived ? "Restore project" : "Archive project"} aria-label={project.archived ? "Restore project" : "Archive project"}>
                      {project.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
                    </button>
                    <button onClick={() => setDeleteTarget(project)} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose/10 hover:text-rose" title="Delete project" aria-label="Delete project"><Trash2 size={15} /></button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Project form */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit project" : "New project"}
        subtitle="Milestones and linked tasks drive the project's progress."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" form="project-form" loading={saving}>{editing ? "Save changes" : "Create project"}</Button>
          </>
        }
      >
        <form id="project-form" onSubmit={submit} className="space-y-4">
          <Field label="Project name">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Lifetime Planner" autoFocus maxLength={200} required />
          </Field>
          <Field label="Description">
            <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What is this project? What problem does it solve?" rows={3} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Technologies" hint="Comma separated, e.g. React, FastAPI, SQLite">
              <Input value={form.tech} onChange={(e) => setForm({ ...form, tech: e.target.value })} placeholder="React, TypeScript, FastAPI" />
            </Field>
            <Field label="Status">
              <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Project["status"] })}>
                <option value="idea">Idea</option>
                <option value="active">Active</option>
                <option value="paused">Paused</option>
                <option value="completed">Completed</option>
                <option value="archived">Archived</option>
              </Select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="GitHub link">
              <Input value={form.github_url} onChange={(e) => setForm({ ...form, github_url: e.target.value })} placeholder="https://github.com/you/project" />
            </Field>
            <Field label="Documentation link">
              <Input value={form.docs_url} onChange={(e) => setForm({ ...form, docs_url: e.target.value })} placeholder="https://docs.example.com" />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Start date">
              <Input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />
            </Field>
            <Field label="End date">
              <Input type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />
            </Field>
          </div>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <Field label="Colour">
              <div className="flex flex-wrap gap-2">
                {PROJECT_COLORS.map((color) => (
                  <button key={color} type="button" onClick={() => setForm({ ...form, color })} className={cn("h-8 w-8 rounded-lg border-2 transition", form.color === color ? "scale-110 border-white" : "border-transparent opacity-70 hover:opacity-100")} style={{ background: color }} aria-label={`Choose colour ${color}`} />
                ))}
              </div>
            </Field>
            <Toggle checked={form.archived} onChange={(value) => setForm({ ...form, archived: value })} label="Archived" />
          </div>
        </form>
      </Modal>

      {/* Project detail */}
      <Modal open={Boolean(detail)} onClose={() => setDetailId(null)} title={detail?.name || "Project"} subtitle={detail ? `${detail.status} project · created ${formatDate(detail.created_at)}` : undefined} size="lg">
        {detail && (
          <div className="space-y-5">
            {detail.description && <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-300">{detail.description}</p>}
            <div className="flex flex-wrap gap-2">
              {detail.tech.map((tech) => <span key={tech} className="chip">{tech}</span>)}
              {detail.github_url && <a href={detail.github_url} target="_blank" rel="noreferrer" className="chip border-accent/30 text-accent-bright">GitHub <ExternalLink size={11} /></a>}
              {detail.docs_url && <a href={detail.docs_url} target="_blank" rel="noreferrer" className="chip border-accent/30 text-accent-bright">Documentation <ExternalLink size={11} /></a>}
            </div>

            <div>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-ink-400">Progress</span>
                <span className="font-semibold text-ink-100">{progressFor(detail)}%</span>
              </div>
              <ProgressBar value={progressFor(detail)} color={detail.color} />
              <p className="mt-1.5 text-[11px] text-ink-500">Calculated from completed milestones. Projects without milestones show 100% only when marked completed.</p>
            </div>

            <div>
              <p className="section-title mb-2">Milestones</p>
              <ul className="mb-2.5 space-y-1.5">
                {(milestonesByProject.get(detail.id) ?? []).map((m) => (
                  <li key={m.id} className="group flex items-center gap-2.5 rounded-lg border border-white/[0.05] bg-white/[0.02] px-3 py-2">
                    <button
                      onClick={async () => {
                        try { await milestones.update(m.id, { done: !m.done }); } catch (err) { toast(errorMessage(err), "error"); }
                      }}
                      className={cn("shrink-0", m.done ? "text-teal" : "text-ink-500 hover:text-accent-bright")}
                      aria-label={m.done ? "Reopen milestone" : "Complete milestone"}
                    >
                      {m.done ? <CheckCircle2 size={16} /> : <Circle size={16} />}
                    </button>
                    <span className={cn("flex-1 text-[13px]", m.done ? "text-ink-500 line-through" : "text-ink-200")}>{m.title}</span>
                    {m.due_date && <span className="text-[11px] text-ink-500">{formatDate(m.due_date)}</span>}
                    <button
                      onClick={async () => {
                        try { await milestones.remove(m.id); } catch (err) { toast(errorMessage(err), "error"); }
                      }}
                      className="rounded p-1 text-ink-500 opacity-0 transition hover:text-rose group-hover:opacity-100"
                      aria-label="Delete milestone"
                    >
                      <Trash2 size={12} />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                <Input value={milestoneDraft.title} onChange={(e) => setMilestoneDraft({ ...milestoneDraft, title: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void addMilestone(); } }} placeholder="Add a milestone…" className="min-w-[160px] flex-1 py-2 text-xs" maxLength={255} />
                <Input type="date" value={milestoneDraft.due} onChange={(e) => setMilestoneDraft({ ...milestoneDraft, due: e.target.value })} className="w-auto py-2 text-xs" aria-label="Milestone due date" />
                <Button size="sm" variant="secondary" icon={<Plus size={13} />} onClick={() => void addMilestone()}>Add</Button>
              </div>
            </div>

            <div>
              <p className="section-title mb-2">Linked tasks · {(tasksByProject.get(detail.id) ?? []).length}</p>
              {(tasksByProject.get(detail.id) ?? []).length > 0 && (
                <ul className="mb-2.5 space-y-1.5">
                  {(tasksByProject.get(detail.id) ?? []).map((task) => (
                    <li key={task.id} className="flex items-center gap-2.5 rounded-lg border border-white/[0.05] bg-white/[0.02] px-3 py-2">
                      <button
                        onClick={async () => {
                          try { await tasks.update(task.id, { completed: !task.completed }); } catch (err) { toast(errorMessage(err), "error"); }
                        }}
                        className={cn("shrink-0", task.completed ? "text-teal" : "text-ink-500 hover:text-accent-bright")}
                        aria-label={task.completed ? "Reopen task" : "Complete task"}
                      >
                        {task.completed ? <CheckCircle2 size={16} /> : <Circle size={16} />}
                      </button>
                      <span className={cn("flex-1 text-[13px]", task.completed ? "text-ink-500 line-through" : "text-ink-200")}>{task.title}</span>
                      {task.due_date && <span className="text-[11px] text-ink-500">{formatDate(task.due_date)}</span>}
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex gap-2">
                <Input value={taskDraft} onChange={(e) => setTaskDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void addTask(); } }} placeholder="Link a new task to this project…" className="flex-1 py-2 text-xs" maxLength={255} />
                <Button size="sm" variant="secondary" icon={<Plus size={13} />} onClick={() => void addTask()}>Add task</Button>
              </div>
              <p className="mt-1.5 text-[11px] text-ink-500">Linked tasks also appear in your Daily Planner.</p>
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t border-white/[0.06] pt-4">
              <Button variant="secondary" size="sm" onClick={() => { const current = detail; setDetailId(null); openForm(current); }} icon={<Pencil size={13} />}>Edit project</Button>
              <Button variant="secondary" size="sm" onClick={() => void toggleArchive(detail)} icon={detail.archived ? <ArchiveRestore size={13} /> : <Archive size={13} />}>{detail.archived ? "Restore" : "Archive"}</Button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this project?"
        message={
          <>
            <span className="font-semibold text-ink-100">{deleteTarget?.name}</span> and its milestones will be permanently removed. Linked tasks will stay in your Daily Planner but lose the project link. To keep the project out of the way instead, archive it.
          </>
        }
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
