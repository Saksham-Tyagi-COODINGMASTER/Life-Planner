import { useEffect, useMemo, useRef, useState } from "react";
import {
  Code2,
  ExternalLink,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Swords,
  Trash2,
  Upload,
  UserRound,
} from "lucide-react";
import type { CodingContest, CodingProblem, CodingProfile } from "../lib/types";
import { useCollection } from "../lib/hooks";
import { api } from "../lib/api";
import { cn, errorMessage, formatDate, formatDateTime, relativeTime, todayISO } from "../lib/format";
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
  Textarea,
  useToast,
} from "../components/ui";
import { PageHeader } from "../components/AppLayout";
import { CodeforcesSection, LeetCodeSection } from "../components/CodingAnalytics";

interface ProblemForm {
  platform: string;
  title: string;
  difficulty: CodingProblem["difficulty"];
  topic: string;
  status: CodingProblem["status"];
  link: string;
  date_solved: string;
  notes: string;
}

interface ContestForm {
  platform: string;
  name: string;
  date: string;
  rank: string;
  solved: string;
  rating_change: string;
  link: string;
  notes: string;
}

const emptyProblem = (): ProblemForm => ({
  platform: "LeetCode",
  title: "",
  difficulty: "Medium",
  topic: "General",
  status: "solved",
  link: "",
  date_solved: todayISO(),
  notes: "",
});

const emptyContest = (): ContestForm => ({
  platform: "Codeforces",
  name: "",
  date: `${todayISO()}T18:00`,
  rank: "",
  solved: "",
  rating_change: "",
  link: "",
  notes: "",
});

const DIFFICULTY_TONE: Record<string, "teal" | "amber" | "rose"> = { Easy: "teal", Medium: "amber", Hard: "rose" };

export default function Coding() {
  const problems = useCollection<CodingProblem>("coding-problems");
  const contests = useCollection<CodingContest>("coding-contests");
  const profiles = useCollection<CodingProfile>("coding-profiles");
  const { toast } = useToast();

  const [cfHandle, setCfHandle] = useState("");
  const [lcHandle, setLcHandle] = useState("saksham-tyagi-coodingmaster");
  const [syncingCf, setSyncingCf] = useState(false);
  const [syncingLc, setSyncingLc] = useState(false);
  const autoSyncedLeetCode = useRef(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menuOpen]);

  const [search, setSearch] = useState("");
  const [diffFilter, setDiffFilter] = useState("all");
  const [platformFilter, setPlatformFilter] = useState("all");

  const [problemModal, setProblemModal] = useState(false);
  const [editingProblem, setEditingProblem] = useState<CodingProblem | null>(null);
  const [problemForm, setProblemForm] = useState<ProblemForm>(emptyProblem());
  const [savingProblem, setSavingProblem] = useState(false);
  const [deleteProblem, setDeleteProblem] = useState<CodingProblem | null>(null);

  const [contestModal, setContestModal] = useState(false);
  const [editingContest, setEditingContest] = useState<CodingContest | null>(null);
  const [contestForm, setContestForm] = useState<ContestForm>(emptyContest());
  const [savingContest, setSavingContest] = useState(false);
  const [deleteContest, setDeleteContest] = useState<CodingContest | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [bulkModal, setBulkModal] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);

  const cfProfile = profiles.items.find((p) => p.platform === "codeforces");
  const lcProfile = profiles.items.find((p) => p.platform === "leetcode");

  // sync handle inputs once profiles load
  const [initialised, setInitialised] = useState(false);
  if (!initialised && !profiles.loading) {
    setInitialised(true);
    if (cfProfile?.handle) setCfHandle(cfProfile.handle);
    if (lcProfile?.handle) setLcHandle(lcProfile.handle);
  }

  const syncLeetCode = async (handle = lcHandle.trim(), silent = false) => {
    if (!handle) return;
    setSyncingLc(true);
    try {
      const result = await api.post<{ message: string }>("/coding/sync/leetcode", { handle });
      if (!silent) toast(result.message);
      await profiles.reload();
    } catch (err) {
      if (!silent) toast(errorMessage(err), "error");
      else toast(`LeetCode auto-sync failed: ${errorMessage(err)}`, "error");
    } finally {
      setSyncingLc(false);
    }
  };

  useEffect(() => {
    if (profiles.loading || autoSyncedLeetCode.current) return;
    const handle = lcProfile?.handle || "saksham-tyagi-coodingmaster";
    if (lcProfile && !lcProfile.auto_sync) return;
    autoSyncedLeetCode.current = true;
    setLcHandle(handle);
    void syncLeetCode(handle, true);
  }, [profiles.loading, lcProfile?.id, lcProfile?.handle, lcProfile?.auto_sync]);

  const filteredProblems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return problems.items.filter((p) => {
      if (diffFilter !== "all" && p.difficulty !== diffFilter) return false;
      if (platformFilter !== "all" && p.platform !== platformFilter) return false;
      if (q && !`${p.title} ${p.topic} ${p.platform}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [problems.items, search, diffFilter, platformFilter]);

  const platformNames = useMemo(() => [...new Set(problems.items.map((p) => p.platform))].sort(), [problems.items]);

  // ---- actions
  const syncCodeforces = async () => {
    if (!cfHandle.trim()) {
      toast("Enter your Codeforces handle first.", "error");
      return;
    }
    setSyncingCf(true);
    try {
      const result = await api.post<{ message: string }>("/coding/sync/codeforces", { handle: cfHandle.trim() });
      toast(result.message);
      await Promise.all([problems.reload(), contests.reload(), profiles.reload()]);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSyncingCf(false);
    }
  };

  const saveManualProfile = async (platform: "codeforces" | "leetcode", handle: string) => {
    setSavingProfile(true);
    try {
      const existing = profiles.items.find((p) => p.platform === platform);
      const note =
        platform === "leetcode"
          ? "Public LeetCode profile stats and recent accepted submissions are synced automatically when this page opens."
          : "Codeforces data is synced from the public Codeforces API when you press Sync.";
      if (existing) await profiles.update(existing.id, { handle, note: existing.note || note, auto_sync: platform === "leetcode" });
      else await profiles.create({ platform, handle, note, auto_sync: platform === "leetcode" });
      toast("Coding profile saved.");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSavingProfile(false);
    }
  };

  const openProblem = (problem?: CodingProblem) => {
    if (problem) {
      setEditingProblem(problem);
      setProblemForm({
        platform: problem.platform,
        title: problem.title,
        difficulty: problem.difficulty,
        topic: problem.topic,
        status: problem.status,
        link: problem.link,
        date_solved: problem.date_solved || "",
        notes: problem.notes,
      });
    } else {
      setEditingProblem(null);
      setProblemForm(emptyProblem());
    }
    setProblemModal(true);
  };

  const submitProblem = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!problemForm.title.trim()) return;
    setSavingProblem(true);
    try {
      const payload = {
        ...problemForm,
        title: problemForm.title.trim(),
        topic: problemForm.topic.trim() || "General",
        date_solved: problemForm.date_solved || null,
      };
      if (editingProblem) {
        await problems.update(editingProblem.id, payload);
        toast("Problem updated.");
      } else {
        await problems.create(payload);
        toast("Problem added.");
      }
      setProblemModal(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSavingProblem(false);
    }
  };

  const openContest = (contest?: CodingContest) => {
    if (contest) {
      setEditingContest(contest);
      setContestForm({
        platform: contest.platform,
        name: contest.name,
        date: contest.date ? contest.date.slice(0, 16) : "",
        rank: contest.rank !== null ? String(contest.rank) : "",
        solved: contest.solved !== null ? String(contest.solved) : "",
        rating_change: contest.rating_change !== null ? String(contest.rating_change) : "",
        link: contest.link,
        notes: contest.notes,
      });
    } else {
      setEditingContest(null);
      setContestForm(emptyContest());
    }
    setContestModal(true);
  };

  const submitContest = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!contestForm.name.trim()) return;
    setSavingContest(true);
    try {
      const payload = {
        platform: contestForm.platform,
        name: contestForm.name.trim(),
        date: contestForm.date ? (contestForm.date.length === 16 ? `${contestForm.date}:00` : contestForm.date) : null,
        rank: contestForm.rank ? Number(contestForm.rank) : null,
        solved: contestForm.solved ? Number(contestForm.solved) : null,
        rating_change: contestForm.rating_change ? Number(contestForm.rating_change) : null,
        link: contestForm.link,
        notes: contestForm.notes,
      };
      if (editingContest) {
        await contests.update(editingContest.id, payload);
        toast("Contest updated.");
      } else {
        await contests.create(payload);
        toast("Contest added.");
      }
      setContestModal(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSavingContest(false);
    }
  };

  const confirmDeleteProblem = async () => {
    if (!deleteProblem) return;
    setDeleting(true);
    try {
      await problems.remove(deleteProblem.id);
      toast("Problem deleted.");
      setDeleteProblem(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setDeleting(false);
    }
  };

  const confirmDeleteContest = async () => {
    if (!deleteContest) return;
    setDeleting(true);
    try {
      await contests.remove(deleteContest.id);
      toast("Contest deleted.");
      setDeleteContest(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setDeleting(false);
    }
  };

  const runBulkImport = async () => {
    const lines = bulkText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    setBulkBusy(true);
    let added = 0;
    const failures: string[] = [];
    for (const line of lines) {
      const [title, difficultyRaw, topic, date, link] = line.split("|").map((part) => part.trim());
      if (!title) continue;
      const difficulty = ["Easy", "Medium", "Hard"].includes(difficultyRaw ?? "") ? (difficultyRaw as CodingProblem["difficulty"]) : "Medium";
      try {
        await problems.create({
          platform: "LeetCode",
          title,
          difficulty,
          topic: topic || "General",
          status: "solved",
          date_solved: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayISO(),
          link: link || "",
          notes: "Imported manually from LeetCode.",
        });
        added += 1;
      } catch (err) {
        failures.push(`${title}: ${errorMessage(err)}`);
      }
    }
    setBulkBusy(false);
    if (added > 0) toast(`${added} ${added === 1 ? "problem" : "problems"} imported.`);
    if (failures.length > 0) toast(`${failures.length} lines could not be imported: ${failures[0]}`, "error");
    else {
      setBulkModal(false);
      setBulkText("");
    }
  };

  if (problems.loading && problems.items.length === 0 && !problems.error) return <PageLoader label="Loading coding progress…" />;
  if (problems.error) return <ErrorState message={problems.error} onRetry={() => void problems.reload()} />;

  return (
    <div>
      <PageHeader
        title="Coding Progress"
        subtitle="Track solved problems, streaks, topics and contests. LeetCode and Codeforces sync from their public data and are reported separately."
        accent="#2dd4bf"
        icon={<Code2 size={20} />}
        actions={
          <>
            <div ref={menuRef} className="relative">
              <Button variant="secondary" size="sm" icon={<UserRound size={14} />} aria-expanded={menuOpen} aria-haspopup="dialog" onClick={() => setMenuOpen((open) => !open)}>
                Profiles
              </Button>
              {menuOpen && (
                <div role="dialog" aria-label="Coding profiles" className="fixed inset-x-3 top-24 z-30 max-h-[70vh] space-y-5 overflow-y-auto rounded-2xl border border-white/[0.12] bg-ink-850 p-4 text-left shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[430px]">
                  <div>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-ink-100">LeetCode · public profile sync</h2>
              <p className="mt-1 text-xs leading-relaxed text-ink-400">
                Public solved totals and recent accepted submissions sync when this page opens. No password, session cookie or private account access is used.
              </p>
            </div>
            <Badge tone={lcProfile?.last_sync ? "teal" : "neutral"}>{lcProfile?.last_sync ? `Synced ${relativeTime(lcProfile.last_sync)}` : "Not synced"}</Badge>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Input value={lcHandle} onChange={(e) => setLcHandle(e.target.value)} placeholder="LeetCode username (for reference)" className="min-w-[180px] flex-1" maxLength={100} />
            <Button variant="secondary" loading={savingProfile} onClick={() => void saveManualProfile("leetcode", lcHandle.trim())} disabled={!lcHandle.trim()}>
              Save handle
            </Button>
            <Button loading={syncingLc} icon={<RefreshCw size={14} />} onClick={() => void syncLeetCode()} disabled={!lcHandle.trim()}>
              Sync now
            </Button>
          </div>
          {lcProfile?.handle && <p className="mt-3 text-[11px] text-ink-500">Saved handle: <span className="font-semibold text-ink-300">{lcProfile.handle}</span></p>}
        </div>
                  <div className="border-t border-white/[0.1] pt-4">
                  <div>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-ink-100">Codeforces · live sync</h2>
              <p className="mt-1 text-xs leading-relaxed text-ink-400">
                Uses the official public Codeforces API (user.info, user.status, user.rating). Nothing is invented: if the API fails, you get a clear error and no data changes.
              </p>
            </div>
            <Badge tone={cfProfile?.last_sync ? "teal" : "neutral"}>{cfProfile?.last_sync ? `Synced ${relativeTime(cfProfile.last_sync)}` : "Not synced"}</Badge>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Input value={cfHandle} onChange={(e) => setCfHandle(e.target.value)} placeholder="Codeforces handle, e.g. tourist" className="min-w-[180px] flex-1" maxLength={100} />
            <Button variant="secondary" loading={savingProfile} onClick={() => void saveManualProfile("codeforces", cfHandle.trim())} disabled={!cfHandle.trim()}>
              Save handle
            </Button>
            <Button loading={syncingCf} icon={<RefreshCw size={14} />} onClick={() => void syncCodeforces()}>
              Sync now
            </Button>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-ink-500">
            Difficulty labels are a documented heuristic from problem rating: below 1200 Easy, 1200–1899 Medium, 1900+ Hard. The first tag becomes the topic.
          </p>
        </div>
                  </div>
                </div>
              )}
            </div>
            <Button variant="secondary" size="sm" icon={<Upload size={14} />} onClick={() => setBulkModal(true)}>
              Bulk import (LeetCode)
            </Button>
            <Button size="sm" icon={<Plus size={15} />} onClick={() => openProblem()}>
              Add problem
            </Button>
          </>
        }
      />

      <LeetCodeSection profile={lcProfile} problems={problems.items} />

      <CodeforcesSection profile={cfProfile} problems={problems.items} />

      {/* Problems */}
      <Card className="mt-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-ink-200">Problem log · {filteredProblems.length}</h2>
            <p className="mt-0.5 text-[11px] text-ink-500">Solved problems, review queue and topics in one place.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title or topic…" className="w-48 py-2 pl-8 text-xs" />
            </div>
            <Select value={diffFilter} onChange={(e) => setDiffFilter(e.target.value)} className="w-auto py-2 text-xs">
              <option value="all">All difficulties</option>
              <option value="Easy">Easy</option>
              <option value="Medium">Medium</option>
              <option value="Hard">Hard</option>
            </Select>
            <Select value={platformFilter} onChange={(e) => setPlatformFilter(e.target.value)} className="w-auto py-2 text-xs">
              <option value="all">All platforms</option>
              {platformNames.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </Select>
          </div>
        </div>
        {filteredProblems.length === 0 ? (
          <EmptyState icon={<Code2 size={20} />} title={problems.items.length === 0 ? "No problems logged yet" : "No problems match these filters"} text={problems.items.length === 0 ? "Sync Codeforces, import from LeetCode or add a problem manually." : "Try a different search or filter."} action={<Button size="sm" variant="secondary" icon={<Plus size={14} />} onClick={() => openProblem()}>Add problem</Button>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/[0.06] text-[10px] uppercase tracking-wider text-ink-500">
                  <th className="px-2 py-2.5 font-semibold">Problem</th>
                  <th className="px-2 py-2.5 font-semibold">Difficulty</th>
                  <th className="px-2 py-2.5 font-semibold">Topic</th>
                  <th className="px-2 py-2.5 font-semibold">Status</th>
                  <th className="px-2 py-2.5 font-semibold">Solved</th>
                  <th className="px-2 py-2.5 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredProblems.map((p) => (
                  <tr key={p.id} className="group border-b border-white/[0.04] last:border-0 hover:bg-white/[0.02]">
                    <td className="px-2 py-3">
                      <p className="font-medium text-ink-100">{p.title}</p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-ink-500">
                        {p.platform}
                        {p.link && (
                          <a href={p.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-teal hover:underline">
                            open <ExternalLink size={10} />
                          </a>
                        )}
                      </p>
                    </td>
                    <td className="px-2 py-3"><Badge tone={DIFFICULTY_TONE[p.difficulty]}>{p.difficulty}</Badge></td>
                    <td className="px-2 py-3 text-xs text-ink-300">{p.topic}</td>
                    <td className="px-2 py-3">
                      <span className={cn("chip", p.status === "solved" && "border-teal/30 text-teal", p.status === "review" && "border-amber/30 text-amber")}>{p.status}</span>
                    </td>
                    <td className="px-2 py-3 text-xs text-ink-400">{p.date_solved ? formatDate(p.date_solved) : "—"}</td>
                    <td className="px-2 py-3">
                      <div className="flex justify-end gap-0.5 sm:opacity-0 sm:transition sm:group-hover:opacity-100">
                        <button onClick={() => openProblem(p)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Edit problem"><Pencil size={14} /></button>
                        <button onClick={() => setDeleteProblem(p)} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose/10 hover:text-rose" aria-label="Delete problem"><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Contests */}
      <div className="mt-5">
        <Card>
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-ink-200">Contest history · {contests.items.length}</h2>
            <Button size="sm" variant="secondary" icon={<Plus size={14} />} onClick={() => openContest()}>Add contest</Button>
          </div>
          {contests.items.length === 0 ? (
            <EmptyState icon={<Swords size={20} />} title="No contests yet" text="Add a contest manually or sync Codeforces to import your rated contests." />
          ) : (
            <div className="space-y-2">
              {contests.items.map((c) => (
                <div key={c.id} className="group flex items-center gap-3 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-ink-100">{c.name}</p>
                    <p className="mt-0.5 text-[11px] text-ink-500">
                      {c.platform}
                      {c.date ? ` · ${formatDateTime(c.date)}` : ""}
                      {c.rank !== null ? ` · rank ${c.rank}` : ""}
                      {c.solved !== null ? ` · ${c.solved} solved` : ""}
                    </p>
                  </div>
                  {c.rating_change !== null && (
                    <span className={cn("shrink-0 rounded-lg px-2 py-1 text-xs font-bold", c.rating_change >= 0 ? "bg-teal/10 text-teal" : "bg-rose/10 text-rose")}>
                      {c.rating_change >= 0 ? "+" : ""}{c.rating_change}
                    </span>
                  )}
                  <div className="flex shrink-0 gap-0.5 sm:opacity-0 sm:transition sm:group-hover:opacity-100">
                    <button onClick={() => openContest(c)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Edit contest"><Pencil size={14} /></button>
                    <button onClick={() => setDeleteContest(c)} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose/10 hover:text-rose" aria-label="Delete contest"><Trash2 size={14} /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* modals */}
      <Modal
        open={problemModal}
        onClose={() => setProblemModal(false)}
        title={editingProblem ? "Edit problem" : "Add coding problem"}
        subtitle="Problems you add here count towards your real statistics."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setProblemModal(false)}>Cancel</Button>
            <Button type="submit" form="problem-form" loading={savingProblem}>{editingProblem ? "Save changes" : "Add problem"}</Button>
          </>
        }
      >
        <form id="problem-form" onSubmit={submitProblem} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Title">
              <Input value={problemForm.title} onChange={(e) => setProblemForm({ ...problemForm, title: e.target.value })} placeholder="e.g. Two Sum" autoFocus maxLength={255} required />
            </Field>
            <Field label="Platform">
              <Input value={problemForm.platform} onChange={(e) => setProblemForm({ ...problemForm, platform: e.target.value })} list="problem-platforms" maxLength={30} />
              <datalist id="problem-platforms">
                {["LeetCode", "Codeforces", "HackerRank", "AtCoder", "CodeChef", "Other"].map((p) => <option key={p} value={p} />)}
              </datalist>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Difficulty">
              <Select value={problemForm.difficulty} onChange={(e) => setProblemForm({ ...problemForm, difficulty: e.target.value as CodingProblem["difficulty"] })}>
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </Select>
            </Field>
            <Field label="Topic">
              <Input value={problemForm.topic} onChange={(e) => setProblemForm({ ...problemForm, topic: e.target.value })} placeholder="Arrays, DP, Graphs…" maxLength={80} list="problem-topics" />
              <datalist id="problem-topics">
                {["Arrays", "Strings", "Hash Table", "Two Pointers", "Sliding Window", "Stack", "Binary Search", "Trees", "Graphs", "Dynamic Programming", "Greedy", "Math", "Backtracking", "Heap", "General"].map((t) => <option key={t} value={t} />)}
              </datalist>
            </Field>
            <Field label="Status">
              <Select value={problemForm.status} onChange={(e) => setProblemForm({ ...problemForm, status: e.target.value as CodingProblem["status"] })}>
                <option value="solved">Solved</option>
                <option value="todo">To do</option>
                <option value="review">Needs review</option>
              </Select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date solved">
              <Input type="date" value={problemForm.date_solved} onChange={(e) => setProblemForm({ ...problemForm, date_solved: e.target.value })} />
            </Field>
            <Field label="Link">
              <Input value={problemForm.link} onChange={(e) => setProblemForm({ ...problemForm, link: e.target.value })} placeholder="https://…" />
            </Field>
          </div>
          <Field label="Notes">
            <Textarea value={problemForm.notes} onChange={(e) => setProblemForm({ ...problemForm, notes: e.target.value })} placeholder="Key idea, mistakes, revision notes…" rows={3} />
          </Field>
        </form>
      </Modal>

      <Modal
        open={contestModal}
        onClose={() => setContestModal(false)}
        title={editingContest ? "Edit contest" : "Add contest"}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setContestModal(false)}>Cancel</Button>
            <Button type="submit" form="contest-form" loading={savingContest}>{editingContest ? "Save changes" : "Add contest"}</Button>
          </>
        }
      >
        <form id="contest-form" onSubmit={submitContest} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Contest name">
              <Input value={contestForm.name} onChange={(e) => setContestForm({ ...contestForm, name: e.target.value })} placeholder="e.g. Codeforces Round 1000 (Div. 2)" autoFocus maxLength={255} required />
            </Field>
            <Field label="Platform">
              <Select value={contestForm.platform} onChange={(e) => setContestForm({ ...contestForm, platform: e.target.value })}>
                {["Codeforces", "LeetCode", "AtCoder", "CodeChef", "Other"].map((p) => <option key={p} value={p}>{p}</option>)}
              </Select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Date & time">
              <Input type="datetime-local" value={contestForm.date} onChange={(e) => setContestForm({ ...contestForm, date: e.target.value })} />
            </Field>
            <Field label="Rank">
              <Input type="number" min={0} value={contestForm.rank} onChange={(e) => setContestForm({ ...contestForm, rank: e.target.value })} placeholder="1200" />
            </Field>
            <Field label="Problems solved">
              <Input type="number" min={0} value={contestForm.solved} onChange={(e) => setContestForm({ ...contestForm, solved: e.target.value })} placeholder="3" />
            </Field>
            <Field label="Rating change">
              <Input type="number" value={contestForm.rating_change} onChange={(e) => setContestForm({ ...contestForm, rating_change: e.target.value })} placeholder="+45" />
            </Field>
          </div>
          <Field label="Link">
            <Input value={contestForm.link} onChange={(e) => setContestForm({ ...contestForm, link: e.target.value })} placeholder="https://codeforces.com/contest/…/standings" />
          </Field>
          <Field label="Notes">
            <Textarea value={contestForm.notes} onChange={(e) => setContestForm({ ...contestForm, notes: e.target.value })} placeholder="What went well? What will you practise next?" rows={3} />
          </Field>
        </form>
      </Modal>

      <Modal
        open={bulkModal}
        onClose={() => setBulkModal(false)}
        title="Bulk import LeetCode problems"
        subtitle="One problem per line: Title | Difficulty | Topic | YYYY-MM-DD | Link"
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setBulkModal(false)}>Cancel</Button>
            <Button loading={bulkBusy} onClick={() => void runBulkImport()} disabled={!bulkText.trim()}>Import problems</Button>
          </>
        }
      >
        <Textarea
          value={bulkText}
          onChange={(e) => setBulkText(e.target.value)}
          rows={10}
          className="font-mono text-xs"
          placeholder={"Two Sum | Easy | Arrays | 2026-12-01 | https://leetcode.com/problems/two-sum/\nLongest Substring Without Repeating Characters | Medium | Strings | 2026-12-02 |"}
        />
        <p className="mt-2 text-[11px] leading-relaxed text-ink-500">
          Each line is saved as a solved LeetCode problem. Existing problems are not touched. Lines that fail validation are reported and skipped.
        </p>
      </Modal>

      <ConfirmDialog open={Boolean(deleteProblem)} title="Delete this problem?" message={<>“{deleteProblem?.title}” will be removed from your coding log and statistics.</>} busy={deleting} onCancel={() => setDeleteProblem(null)} onConfirm={() => void confirmDeleteProblem()} />
      <ConfirmDialog open={Boolean(deleteContest)} title="Delete this contest?" message={<>“{deleteContest?.name}” will be removed from your contest history.</>} busy={deleting} onCancel={() => setDeleteContest(null)} onConfirm={() => void confirmDeleteContest()} />
    </div>
  );
}
