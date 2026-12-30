import { useMemo, useState } from "react";
import {
  Award,
  CalendarClock,
  ExternalLink,
  Link2,
  Pencil,
  Plus,
  Swords,
  Trash2,
  Trophy,
  Users,
} from "lucide-react";
import type { Achievement, Competition } from "../lib/types";
import { useCollection } from "../lib/hooks";
import { cn, deadlineLabel, errorMessage, formatDate, formatDateTime, todayISO } from "../lib/format";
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
  Select,
  StatCard,
  Tabs,
  Textarea,
  useToast,
} from "../components/ui";
import { PageHeader } from "../components/AppLayout";

const STATUS_TONE: Record<string, "neutral" | "sky" | "amber" | "accent" | "teal" | "rose"> = {
  planned: "neutral",
  registered: "sky",
  in_progress: "amber",
  submitted: "accent",
  completed: "teal",
  cancelled: "rose",
};

interface CompetitionForm {
  name: string;
  kind: string;
  organizer: string;
  registration_deadline: string;
  start_date: string;
  end_date: string;
  status: Competition["status"];
  problem_statement: string;
  submission_url: string;
  result: string;
  award: string;
  team_members: string;
  notes: string;
  link: string;
}

const emptyForm = (): CompetitionForm => ({
  name: "",
  kind: "Hackathon",
  organizer: "",
  registration_deadline: "",
  start_date: "",
  end_date: "",
  status: "planned",
  problem_statement: "",
  submission_url: "",
  result: "",
  award: "",
  team_members: "",
  notes: "",
  link: "",
});

export default function Competitions() {
  const competitions = useCollection<Competition>("competitions");
  const achievements = useCollection<Achievement>("achievements");
  const { toast } = useToast();

  const [tab, setTab] = useState<"all" | "upcoming" | "completed">("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Competition | null>(null);
  const [form, setForm] = useState<CompetitionForm>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Competition | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [celebrated, setCelebrated] = useState<number[]>([]);

  const stats = useMemo(() => {
    const now = Date.now();
    const upcoming = competitions.items.filter((c) => c.registration_deadline && new Date(c.registration_deadline).getTime() >= now && c.status === "planned").length;
    const active = competitions.items.filter((c) => ["registered", "in_progress", "submitted"].includes(c.status)).length;
    const awards = competitions.items.filter((c) => c.award.trim() !== "").length;
    return { upcoming, active, awards };
  }, [competitions.items]);

  const filtered = useMemo(() => {
    const list = competitions.items;
    if (tab === "upcoming") return list.filter((c) => ["planned", "registered", "in_progress", "submitted"].includes(c.status));
    if (tab === "completed") return list.filter((c) => ["completed", "cancelled"].includes(c.status) || c.result || c.award);
    return list;
  }, [competitions.items, tab]);

  const openForm = (item?: Competition) => {
    if (item) {
      setEditing(item);
      setForm({
        name: item.name,
        kind: item.kind,
        organizer: item.organizer,
        registration_deadline: item.registration_deadline ? item.registration_deadline.slice(0, 16) : "",
        start_date: item.start_date || "",
        end_date: item.end_date || "",
        status: item.status,
        problem_statement: item.problem_statement,
        submission_url: item.submission_url,
        result: item.result,
        award: item.award,
        team_members: item.team_members.join(", "),
        notes: item.notes,
        link: item.link,
      });
    } else {
      setEditing(null);
      setForm(emptyForm());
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
        kind: form.kind,
        organizer: form.organizer,
        registration_deadline: form.registration_deadline ? (form.registration_deadline.length === 16 ? `${form.registration_deadline}:00` : form.registration_deadline) : null,
        start_date: form.start_date || null,
        end_date: form.end_date || null,
        status: form.status,
        problem_statement: form.problem_statement,
        submission_url: form.submission_url,
        result: form.result,
        award: form.award,
        team_members: form.team_members.split(",").map((m) => m.trim()).filter(Boolean),
        notes: form.notes,
        link: form.link,
      };
      if (editing) {
        await competitions.update(editing.id, payload);
        toast("Competition updated.");
      } else {
        await competitions.create(payload);
        toast("Competition added.");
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
      await competitions.remove(deleteTarget.id);
      toast("Competition deleted.");
      setDeleteTarget(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setDeleting(false);
    }
  };

  const addAchievement = async (competition: Competition) => {
    const descriptionParts = [competition.organizer ? `Organised by ${competition.organizer}.` : "", competition.result ? `Result: ${competition.result}` : "", competition.team_members.length ? `Team: ${competition.team_members.join(", ")}.` : ""].filter(Boolean);
    try {
      await achievements.create({
        title: competition.award ? `${competition.name} — ${competition.award}` : competition.name,
        description: descriptionParts.join(" "),
        date: competition.end_date || competition.start_date || todayISO(),
        category: competition.kind,
      });
      setCelebrated((prev) => [...prev, competition.id]);
      toast("Added to your yearly achievements.");
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  if (competitions.loading && competitions.items.length === 0 && !competitions.error) return <PageLoader label="Loading competitions…" />;
  if (competitions.error) return <ErrorState message={competitions.error} onRetry={() => void competitions.reload()} />;

  return (
    <div>
      <PageHeader
        title="Competitions & Hackathons"
        subtitle="Registration deadlines, teams, problem statements, submissions, results and the achievements you earned along the way."
        accent="#fb7185"
        icon={<Swords size={20} />}
        actions={
          <Button size="sm" icon={<Plus size={15} />} onClick={() => openForm()}>
            Add competition
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Registration deadlines" value={stats.upcoming} hint="Planned competitions still open for registration" icon={<CalendarClock size={16} />} accent="#ffb86b" />
        <StatCard label="In progress" value={stats.active} hint="Registered, taking part or submitted" icon={<Swords size={16} />} accent="#fb7185" />
        <StatCard label="Awards earned" value={stats.awards} hint={`${achievements.items.length} achievements in your timeline`} icon={<Trophy size={16} />} accent="#2dd4bf" />
      </div>

      <div className="mt-5">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "all", label: "All", count: competitions.items.length },
            { id: "upcoming", label: "Upcoming & active" },
            { id: "completed", label: "Results & archive" },
          ]}
        />
      </div>

      {filtered.length === 0 ? (
        <div className="mt-5">
          <EmptyState
            icon={<Swords size={22} />}
            title={competitions.items.length === 0 ? "No competitions tracked yet" : "Nothing in this view"}
            text="Add a hackathon, contest, CTF or olympiad to track deadlines, teams and results."
            action={<Button size="sm" icon={<Plus size={14} />} onClick={() => openForm()}>Add a competition</Button>}
          />
        </div>
      ) : (
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          {filtered.map((c) => {
            const regDays = c.registration_deadline ? new Date(c.registration_deadline).getTime() - Date.now() : null;
            const canCelebrate = (c.award.trim() !== "" || c.result.trim() !== "") && !celebrated.includes(c.id);
            return (
              <Card key={c.id} hover className="flex flex-col">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-ink-50">{c.name}</h3>
                      <Badge tone="rose">{c.kind}</Badge>
                      <Badge tone={STATUS_TONE[c.status]}>{c.status.replace("_", " ")}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-ink-400">
                      {[c.organizer, c.start_date ? formatDate(c.start_date) : null, c.end_date && c.end_date !== c.start_date ? `→ ${formatDate(c.end_date)}` : null].filter(Boolean).join(" · ") || "No dates added"}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-0.5">
                    <button onClick={() => openForm(c)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Edit competition"><Pencil size={14} /></button>
                    <button onClick={() => setDeleteTarget(c)} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose/10 hover:text-rose" aria-label="Delete competition"><Trash2 size={14} /></button>
                  </div>
                </div>

                {c.registration_deadline && c.status === "planned" && (
                  <div className={cn("mt-3 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs", regDays !== null && regDays < 0 ? "border-ink-700 bg-white/[0.02] text-ink-500" : regDays !== null && regDays < 3 * 86400000 ? "border-rose/30 bg-rose/[0.07] text-rose" : "border-amber/25 bg-amber/[0.06] text-amber")}>
                    <CalendarClock size={14} />
                    <span>Registration deadline: {formatDateTime(c.registration_deadline)} · {deadlineLabel(c.registration_deadline, false)}</span>
                  </div>
                )}

                {c.team_members.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <span className="flex items-center gap-1 text-[11px] text-ink-500"><Users size={12} /> Team:</span>
                    {c.team_members.map((member) => <span key={member} className="chip">{member}</span>)}
                  </div>
                )}

                {c.problem_statement && (
                  <div className="mt-3">
                    <p className="section-title mb-1">Problem statement</p>
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-ink-300">{c.problem_statement}</p>
                  </div>
                )}

                {(c.result || c.award) && (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {c.award && (
                      <div className="rounded-xl border border-amber/20 bg-amber/[0.05] p-3">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-amber">Award</p>
                        <p className="mt-0.5 text-sm font-semibold text-ink-100">{c.award}</p>
                      </div>
                    )}
                    {c.result && (
                      <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-ink-500">Result</p>
                        <p className="mt-0.5 whitespace-pre-wrap text-xs text-ink-200">{c.result}</p>
                      </div>
                    )}
                  </div>
                )}

                {c.notes && <p className="mt-3 whitespace-pre-wrap text-xs leading-relaxed text-ink-400">{c.notes}</p>}

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.05] pt-3">
                  {c.submission_url && (
                    <a href={c.submission_url} target="_blank" rel="noreferrer" className="chip border-accent/25 text-accent-bright transition hover:bg-accent/10"><Link2 size={12} /> Submission <ExternalLink size={10} /></a>
                  )}
                  {c.link && (
                    <a href={c.link} target="_blank" rel="noreferrer" className="chip transition hover:text-ink-100">Event page <ExternalLink size={10} /></a>
                  )}
                  <div className="flex-1" />
                  {canCelebrate && (
                    <Button size="sm" variant="secondary" icon={<Award size={13} className="text-amber" />} onClick={() => void addAchievement(c)}>
                      Add to achievements
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit competition" : "Add competition"}
        subtitle="Track everything from registration to results."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" form="competition-form" loading={saving}>{editing ? "Save changes" : "Add competition"}</Button>
          </>
        }
      >
        <form id="competition-form" onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[1.5fr_1fr]">
            <Field label="Name">
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Global Hack 2027" autoFocus maxLength={255} required />
            </Field>
            <Field label="Type">
              <Select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                {["Hackathon", "Programming contest", "CTF", "Olympiad", "Case competition", "Other"].map((k) => <option key={k} value={k}>{k}</option>)}
              </Select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Organizer">
              <Input value={form.organizer} onChange={(e) => setForm({ ...form, organizer: e.target.value })} placeholder="e.g. University, company, community" maxLength={160} />
            </Field>
            <Field label="Status">
              <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Competition["status"] })}>
                <option value="planned">Planned</option>
                <option value="registered">Registered</option>
                <option value="in_progress">In progress</option>
                <option value="submitted">Submitted</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </Select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Registration deadline">
              <Input type="datetime-local" value={form.registration_deadline} onChange={(e) => setForm({ ...form, registration_deadline: e.target.value })} />
            </Field>
            <Field label="Start date">
              <Input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />
            </Field>
            <Field label="End date">
              <Input type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />
            </Field>
          </div>
          <Field label="Team members" hint="Comma separated names. Leave empty for solo entries.">
            <Input value={form.team_members} onChange={(e) => setForm({ ...form, team_members: e.target.value })} placeholder="Ada Lovelace, Grace Hopper" />
          </Field>
          <Field label="Problem statement / theme">
            <Textarea value={form.problem_statement} onChange={(e) => setForm({ ...form, problem_statement: e.target.value })} placeholder="Tracks, theme, challenge statement, constraints…" rows={3} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Submission link">
              <Input value={form.submission_url} onChange={(e) => setForm({ ...form, submission_url: e.target.value })} placeholder="https://devpost.com/… or repo link" />
            </Field>
            <Field label="Event page">
              <Input value={form.link} onChange={(e) => setForm({ ...form, link: e.target.value })} placeholder="https://…" />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Award">
              <Input value={form.award} onChange={(e) => setForm({ ...form, award: e.target.value })} placeholder="e.g. Winner — Best AI Hack" maxLength={160} />
            </Field>
            <Field label="Result">
              <Input value={form.result} onChange={(e) => setForm({ ...form, result: e.target.value })} placeholder="e.g. Finalist among 240 teams" />
            </Field>
          </div>
          <Field label="Notes">
            <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="What you built, what you learned, feedback received…" rows={3} />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this competition?"
        message={<>“{deleteTarget?.name}” and its results will be removed. Achievements already copied to your timeline stay there.</>}
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
