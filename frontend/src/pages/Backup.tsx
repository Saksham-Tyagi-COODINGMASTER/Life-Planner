import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArchiveRestore,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  Download,
  FileArchive,
  HardDrive,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UploadCloud,
  XCircle,
} from "lucide-react";
import { api } from "../lib/api";
import { cn, errorMessage, formatBytes, formatDateTime } from "../lib/format";
import { useWorkspace } from "../state/WorkspaceContext";
import { useAuth } from "../state/AuthContext";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  ErrorState,
  PageLoader,
  useToast,
} from "../components/ui";
import { PageHeader } from "../components/AppLayout";
import type { BackupPreview, BackupResult, SafetyBackup } from "../lib/types";

const TABLE_LABELS: Record<string, string> = {
  media: "Images stored",
  profile: "Profile",
  app_settings: "Settings",
  projects: "Projects",
  tasks: "Tasks & subtasks",
  daily_notes: "Daily notes",
  goals: "Goals (monthly & yearly)",
  milestones: "Goal milestones",
  reflections: "Reflections",
  achievements: "Achievements",
  courses: "Courses",
  assignments: "Assignments & exams",
  attendance: "Attendance records",
  study_sessions: "Study sessions",
  coding_profiles: "Coding profiles",
  coding_problems: "Coding problems",
  coding_contests: "Coding contests",
  project_milestones: "Project milestones",
  competitions: "Competitions",
  transactions: "Transactions",
  budgets: "Budgets",
  savings_goals: "Savings goals",
  exercises: "Exercise library",
  workouts: "Workouts",
  workout_sets: "Exercise sets",
  body_metrics: "Body metrics",
  fitness_goals: "Fitness goals",
  focus_sessions: "Focus sessions",
  memories: "World memories",
  photos: "Photos of the month",
  calendar_events: "Calendar events",
  youtube_channels: "YouTube channels",
  youtube_videos: "YouTube videos",
};

export default function Backup() {
  const { workspace, refreshWorkspace, saveSetting } = useWorkspace();
  const { toast } = useToast();
  const { required: cloudRequired } = useAuth();

  const [exporting, setExporting] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<BackupResult | null>(null);
  const [safetyBackups, setSafetyBackups] = useState<SafetyBackup[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadSafety = async () => {
    try {
      setSafetyBackups(await api.safetyBackups());
    } catch {
      /* non-critical */
    }
  };

  useEffect(() => {
    void loadSafety();
  }, []);

  const saveArchive = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const exportBackup = async () => {
    setExporting(true);
    try {
      const { blob, filename } = await api.downloadBackup();
      saveArchive(blob, filename);
      await saveSetting("last_export_at", new Date().toISOString()).catch(() => undefined);
      toast(`Backup downloaded: ${filename} (${formatBytes(blob.size)})`);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setExporting(false);
    }
  };

  const downloadSafety = async (name: string) => {
    try {
      const { blob, filename } = await api.downloadSafetyBackup(name);
      saveArchive(blob, filename);
      toast(`Safety backup downloaded: ${filename}`);
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const chooseFile = async (selected: File | null | undefined) => {
    if (!selected) return;
    setFile(selected);
    setPreview(null);
    setPreviewError(null);
    setResult(null);
    setConfirmReplace(false);
    setPreviewing(true);
    try {
      const data = await api.backupPreview(selected);
      setPreview(data);
    } catch (err) {
      setPreviewError(errorMessage(err));
    } finally {
      setPreviewing(false);
    }
  };

  const runImport = async () => {
    if (!file || !preview) return;
    if (mode === "replace" && !confirmReplace) return;
    setImporting(true);
    try {
      const res = await api.backupImport(file, mode, confirmReplace);
      setResult(res);
      setConfirmOpen(false);
      setPreview(null);
      setFile(null);
      setConfirmReplace(false);
      if (inputRef.current) inputRef.current.value = "";
      toast(res.message);
      await Promise.all([refreshWorkspace(), loadSafety()]);
    } catch (err) {
      toast(errorMessage(err), "error");
      setConfirmOpen(false);
    } finally {
      setImporting(false);
    }
  };

  const onImportClick = () => {
    if (!file || !preview) return;
    if (mode === "replace") setConfirmOpen(true);
    else void runImport();
  };

  const previewRows = useMemo(() => {
    if (!preview) return [];
    return Object.entries(preview.counts).sort((a, b) => b[1] - a[1]);
  }, [preview]);

  const resultAdded = useMemo(() => (result ? Object.entries(result.added).sort((a, b) => b[1] - a[1]) : []), [result]);
  const resultSkipped = useMemo(() => (result ? Object.entries(result.skipped).sort((a, b) => b[1] - a[1]) : []), [result]);

  if (!workspace) return <PageLoader />;
  if (workspace && !workspace.profile_exists) return <ErrorState message="No workspace exists yet." />;

  const embeddedImages = workspace.counts.media ?? 0;

  return (
    <div>
      <PageHeader
        title="Backup & Recovery"
        subtitle="Export your entire planner — records, settings and original photographs — as one versioned ZIP archive, and restore it on any browser or computer."
        accent="#2dd4bf"
        icon={<ArchiveRestore size={20} />}
        actions={
          <Button size="sm" loading={exporting} icon={<Download size={15} />} onClick={() => void exportBackup()}>
            Export full backup
          </Button>
        }
      />

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Export */}
        <Card className="relative overflow-hidden">
          <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-teal/15 blur-3xl" />
          <div className="relative">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-teal/10 text-teal"><FileArchive size={21} /></span>
            <h2 className="mt-4 text-lg font-bold tracking-tight text-ink-50">Export everything</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-400">
              One click downloads a ZIP archive containing a manifest, a full JSON data file and every uploaded image in its
              original quality. Use it to move computers, switch browsers or keep an offline copy.
            </p>
            <ul className="mt-4 space-y-2 text-xs text-ink-300">
              {["Profile, tasks, goals, academics, coding, projects, competitions", "Expenses, workouts, focus history, memories, photos, settings", "All uploaded files with SHA-256 integrity checksums", "Format v" + workspace.backup_version + " · restorable on any installation of this version or newer"].map((item) => (
                <li key={item} className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-teal" /> {item}</li>
              ))}
            </ul>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Button loading={exporting} icon={<Download size={15} />} onClick={() => void exportBackup()}>Download backup (.zip)</Button>
              <span className="text-[11px] text-ink-500">
                {embeddedImages} images · {Object.values(workspace.counts).reduce((sum, n) => sum + n, 0)} records · v{workspace.app_version}
              </span>
            </div>
            {typeof workspace && (
              <p className="mt-3 flex items-center gap-1.5 text-[11px] text-ink-500">
                <Clock size={12} />
                {typeof window !== "undefined" && workspace.backup_format ? "Archives are named lifetime-planner-backup-<date>.zip" : ""}
              </p>
            )}
          </div>
        </Card>

        {/* Import */}
        <Card>
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent/10 text-accent-bright"><UploadCloud size={21} /></span>
              <h2 className="mt-4 text-lg font-bold tracking-tight text-ink-50">Import a backup</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-400">
                Choose a Lifetime Planner backup file. It is validated and previewed first. Nothing changes until you press Import.
              </p>
            </div>
          </div>

          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            onChange={(e) => void chooseFile(e.target.files?.[0])}
          />
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); void chooseFile(e.dataTransfer.files?.[0]); }}
            className={cn(
              "mt-4 rounded-2xl border border-dashed p-5 text-center transition",
              dragOver ? "border-accent/60 bg-accent/[0.06]" : "border-white/[0.12] bg-ink-900/50",
            )}
          >
            {!file ? (
              <>
                <UploadCloud size={22} className="mx-auto text-ink-400" />
                <p className="mt-2 text-sm text-ink-300">Drop your backup ZIP here, or</p>
                <Button variant="secondary" size="sm" className="mt-2" onClick={() => inputRef.current?.click()}>Choose backup file</Button>
                <p className="mt-2 text-[11px] text-ink-500">Accepts only valid Lifetime Planner ZIP archives.</p>
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-center gap-3">
                <FileArchive size={18} className="text-accent-bright" />
                <span className="text-sm font-medium text-ink-100">{file.name}</span>
                <span className="text-xs text-ink-500">{formatBytes(file.size)}</span>
                <Button variant="ghost" size="sm" onClick={() => inputRef.current?.click()}>Change</Button>
              </div>
            )}
          </div>

          {previewing && (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3 text-xs text-ink-300">
              <RefreshCw size={14} className="animate-spin text-accent" /> Validating archive, checksums and data…
            </div>
          )}

          {previewError && (
            <div className="mt-4 rounded-xl border border-rose/30 bg-rose/[0.07] p-4">
              <p className="flex items-center gap-2 text-sm font-semibold text-rose"><XCircle size={16} /> This backup was rejected</p>
              <p className="mt-1.5 text-xs leading-relaxed text-rose/90">{previewError}</p>
              <p className="mt-2 text-[11px] text-ink-400">Your workspace has not been changed.</p>
            </div>
          )}

          {preview && (
            <div className="mt-4 space-y-4">
              <div className="rounded-xl border border-teal/25 bg-teal/[0.05] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2 text-sm font-semibold text-teal"><ShieldCheck size={16} /> Valid backup · integrity checks passed</p>
                  <Badge tone="teal">Format v{preview.version}</Badge>
                </div>
                <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
                  <p><span className="text-ink-500">Profile:</span> <span className="font-medium text-ink-100">{preview.profile?.name || "No profile in archive"}</span></p>
                  <p><span className="text-ink-500">Exported:</span> <span className="text-ink-200">{formatDateTime(preview.exported_at)}</span></p>
                  <p><span className="text-ink-500">App version:</span> <span className="text-ink-200">{preview.app_version}</span></p>
                  <p><span className="text-ink-500">Total records:</span> <span className="text-ink-200">{preview.total_records}</span></p>
                  <p><span className="text-ink-500">Images:</span> <span className="text-ink-200">{preview.media_files} files · {formatBytes(preview.media_bytes)}</span></p>
                </div>
                {preview.warnings.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {preview.warnings.map((w) => (
                      <li key={w} className="flex items-start gap-1.5 text-[11px] text-amber"><AlertTriangle size={12} className="mt-0.5 shrink-0" /> {w}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <p className="section-title mb-2">What is inside</p>
                <div className="grid max-h-48 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
                  {previewRows.map(([table, count]) => (
                    <div key={table} className="flex items-center justify-between rounded-lg border border-white/[0.05] bg-white/[0.02] px-2.5 py-1.5 text-[11px]">
                      <span className="truncate text-ink-400">{TABLE_LABELS[table] || table}</span>
                      <span className="ml-2 font-semibold text-ink-200">{count}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <p className="section-title mb-2">How should it be imported?</p>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <button type="button" onClick={() => { setMode("merge"); setConfirmReplace(false); }} className={cn("rounded-xl border p-3.5 text-left transition", mode === "merge" ? "border-accent/60 bg-accent/[0.07]" : "border-white/[0.08] bg-white/[0.02] hover:border-white/[0.15]")}>
                    <p className="flex items-center gap-2 text-sm font-semibold text-ink-100"><ArrowRightLeft size={15} className="text-accent-bright" /> Safe merge</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-ink-400">Keep everything you already have and add records from this backup. Your profile, existing notes, settings and matching records are never overwritten.</p>
                  </button>
                  <button type="button" onClick={() => setMode("replace")} className={cn("rounded-xl border p-3.5 text-left transition", mode === "replace" ? "border-rose/60 bg-rose/[0.07]" : "border-white/[0.08] bg-white/[0.02] hover:border-white/[0.15]")}>
                    <p className="flex items-center gap-2 text-sm font-semibold text-ink-100"><ShieldAlert size={15} className="text-rose" /> Replace workspace</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-ink-400">Replace all current records with the backup. A safety backup of your current workspace is saved automatically first, and you can download it below.</p>
                  </button>
                </div>
              </div>

              {mode === "replace" && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-rose/25 bg-rose/[0.05] p-3.5 text-xs text-ink-300">
                  <input type="checkbox" checked={confirmReplace} onChange={(e) => setConfirmReplace(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#fb7185]" />
                  <span>
                    I understand that replacing overwrites my current workspace with “{preview.profile?.name || "this backup"}”. I know a safety backup will be created first and can be exported beforehand.
                  </span>
                </label>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  loading={importing}
                  disabled={mode === "replace" && !confirmReplace}
                  icon={mode === "replace" ? <ShieldAlert size={15} /> : <ArrowRightLeft size={15} />}
                  variant={mode === "replace" ? "danger" : "primary"}
                  onClick={onImportClick}
                >
                  {mode === "replace" ? "Replace workspace from backup" : "Merge backup into workspace"}
                </Button>
                <Button variant="ghost" onClick={() => { setFile(null); setPreview(null); setPreviewError(null); if (inputRef.current) inputRef.current.value = ""; }}>Cancel</Button>
              </div>
            </div>
          )}
        </Card>
      </div>

      {result && (
        <Card className="mt-5 border-teal/30 bg-teal/[0.04]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-2 text-base font-bold text-teal"><CheckCircle2 size={19} /> {result.message}</p>
              <p className="mt-1 text-xs text-ink-400">
                Mode: {result.mode === "replace" ? "Replace" : "Safe merge"} · {result.media_files_written} image {result.media_files_written === 1 ? "file" : "files"} written
                {result.safety_backup ? " · a safety backup of your previous workspace was created" : ""}.
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setResult(null)}>Dismiss</Button>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div>
              <p className="section-title mb-2">Records imported</p>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {resultAdded.map(([table, count]) => (
                  <div key={table} className="flex justify-between rounded-lg border border-white/[0.05] bg-white/[0.02] px-2.5 py-1.5 text-[11px]">
                    <span className="truncate text-ink-400">{TABLE_LABELS[table] || table}</span>
                    <span className="ml-2 font-semibold text-teal">+{count}</span>
                  </div>
                ))}
              </div>
            </div>
            {resultSkipped.length > 0 && (
              <div>
                <p className="section-title mb-2">Kept your existing records (not overwritten)</p>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {resultSkipped.map(([table, count]) => (
                    <div key={table} className="flex justify-between rounded-lg border border-white/[0.05] bg-white/[0.02] px-2.5 py-1.5 text-[11px]">
                      <span className="truncate text-ink-400">{TABLE_LABELS[table] || table}</span>
                      <span className="ml-2 font-semibold text-amber">{count} kept</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          {result.safety_backup && (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber/25 bg-amber/[0.05] px-3.5 py-3 text-xs text-amber">
              <ShieldCheck size={15} />
              <span>{cloudRequired ? "Safety backup saved in your private cloud storage:" : "Safety backup saved on this computer:"}</span>
              <button type="button" onClick={() => void downloadSafety(result.safety_backup!)} className="font-semibold underline decoration-amber/50 hover:text-ink-100">{result.safety_backup}</button>
            </div>
          )}
        </Card>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
        <Card>
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-200"><HardDrive size={15} className="text-amber" /> Automatic safety backups</h2>
              <p className="mt-0.5 text-[11px] text-ink-500">{cloudRequired ? "Stored privately in your account before every replace-import. Download one and import it to roll back." : "Created on this computer before every replace-import. Download one and import it to roll back."}</p>
            </div>
            <Button variant="ghost" size="sm" icon={<RefreshCw size={13} />} onClick={() => void loadSafety()}>Refresh</Button>
          </div>
          {safetyBackups.length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-8 text-center text-xs text-ink-500">
              No safety backups yet. They appear here after you replace your workspace from a backup.
            </p>
          ) : (
            <div className="space-y-2">
              {safetyBackups.map((backup) => (
                <div key={backup.name} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs text-ink-200">{backup.name}</p>
                    <p className="mt-0.5 text-[11px] text-ink-500">{formatDateTime(backup.created_at)} · {formatBytes(backup.size)}</p>
                  </div>
                  <button type="button" onClick={() => void downloadSafety(backup.name)} className="btn-secondary px-3 py-1.5 text-xs"><Download size={13} /> Download</button>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <h2 className="text-sm font-semibold text-ink-200">Move to another browser or computer</h2>
          <ol className="mt-3 space-y-3">
            {[
              { step: "1", title: "Export here", text: "Press Export full backup. Keep the ZIP somewhere safe — it contains your photos too." },
              { step: "2", title: "Install the app there", text: "Set up Lifetime Planner on the other computer or open it in the other browser." },
              { step: "3", title: "Import the ZIP", text: "On the new installation, choose the file, check the preview and pick Replace workspace. Everything continues exactly where you stopped." },
            ].map((item) => (
              <li key={item.step} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-[11px] font-bold text-accent-bright">{item.step}</span>
                <div>
                  <p className="text-[13px] font-semibold text-ink-100">{item.title}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-ink-400">{item.text}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-4 rounded-xl border border-white/[0.06] bg-ink-900/60 p-3 text-[11px] leading-relaxed text-ink-500">
            {cloudRequired ? "Cloud backups are scoped to your signed-in account and stored in private object storage. Downloaded ZIP files are not encrypted, so store them somewhere you trust." : "Lifetime Planner local mode has no login, so anyone who can open this installation can use it. Keep the backend bound to your own computer and never expose it to the public internet. Backups are not encrypted — store them somewhere you trust."}
          </div>
        </Card>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Replace your entire workspace?"
        message={
          <>
            <p>This will <span className="font-semibold text-rose">delete all current records and images</span> in this workspace and replace them with the backup{preview?.profile?.name ? ` from “${preview.profile.name}”` : ""}.</p>
            <p className="mt-2">A safety backup of your current workspace will be created automatically first. You can download it from the Automatic safety backups list after the import.</p>
          </>
        }
        confirmLabel="Replace workspace"
        busy={importing}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void runImport()}
      />
    </div>
  );
}
