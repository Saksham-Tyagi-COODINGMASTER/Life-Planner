import { useMemo, useState } from "react";
import {
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  Clock,
  GraduationCap,
  Pencil,
  Plus,
  Trash2,
  XCircle,
} from "lucide-react";
import type { Assignment, AttendanceRecord, Course, StudySession } from "../lib/types";
import { useCollection } from "../lib/hooks";
import { cn, errorMessage, formatDate, formatDateTime, todayISO, toDateInput } from "../lib/format";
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
  useToast,
} from "../components/ui";
import { PageHeader } from "../components/AppLayout";
import { SeriesBar, SeriesLine } from "../components/charts";

const COURSE_COLORS = ["#7c6cff", "#38bdf8", "#2dd4bf", "#ffb86b", "#fb7185", "#fb923c", "#a3e635", "#c084fc"];

const STATUS_TONE: Record<string, "neutral" | "sky" | "amber" | "teal"> = {
  todo: "neutral",
  in_progress: "sky",
  submitted: "amber",
  graded: "teal",
};

interface CourseForm {
  name: string;
  code: string;
  semester: string;
  credits: string;
  instructor: string;
  color: string;
}

interface AssignmentForm {
  course_id: string;
  title: string;
  kind: Assignment["kind"];
  due_date: string;
  status: Assignment["status"];
  grade: string;
  max_grade: string;
  weight: string;
  notes: string;
}

interface StudyForm {
  course_id: string;
  date: string;
  minutes: string;
  topic: string;
  notes: string;
}

export default function Academics() {
  const courses = useCollection<Course>("courses");
  const assignments = useCollection<Assignment>("assignments");
  const attendance = useCollection<AttendanceRecord>("attendance");
  const study = useCollection<StudySession>("study-sessions");
  const { toast } = useToast();

  const [tab, setTab] = useState<"overview" | "work" | "attendance" | "study">("overview");

  const [courseModal, setCourseModal] = useState(false);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [courseForm, setCourseForm] = useState<CourseForm>({ name: "", code: "", semester: "", credits: "3", instructor: "", color: COURSE_COLORS[0] });
  const [assignmentModal, setAssignmentModal] = useState(false);
  const [editingAssignment, setEditingAssignment] = useState<Assignment | null>(null);
  const [assignmentForm, setAssignmentForm] = useState<AssignmentForm>({ course_id: "", title: "", kind: "assignment", due_date: "", status: "todo", grade: "", max_grade: "100", weight: "1", notes: "" });
  const [studyModal, setStudyModal] = useState(false);
  const [studyForm, setStudyForm] = useState<StudyForm>({ course_id: "", date: todayISO(), minutes: "45", topic: "", notes: "" });
  const [deleteTarget, setDeleteTarget] = useState<{ type: "course" | "assignment" | "study"; id: number; label: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [courseFilter, setCourseFilter] = useState("all");

  const courseById = useMemo(() => new Map(courses.items.map((c) => [c.id, c])), [courses.items]);

  const stats = useMemo(() => {
    const graded = assignments.items.filter((a) => a.grade !== null && a.max_grade > 0);
    const weightSum = graded.reduce((sum, a) => sum + (a.weight || 1), 0);
    const avg = weightSum > 0 ? (graded.reduce((sum, a) => sum + (a.grade! / a.max_grade) * (a.weight || 1), 0) / weightSum) * 100 : null;
    const attendanceRate = attendance.items.length ? (attendance.items.filter((a) => a.present).length / attendance.items.length) * 100 : null;
    const weekStart = new Date();
    weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
    const weekKey = toDateInput(weekStart);
    const studyWeek = study.items.filter((s) => s.date >= weekKey).reduce((sum, s) => sum + s.minutes, 0);
    const openWork = assignments.items.filter((a) => a.status === "todo" || a.status === "in_progress").length;
    return { graded: graded.length, avg, attendanceRate, studyWeek, openWork };
  }, [assignments.items, attendance.items, study.items]);

  const courseStats = useMemo(() => {
    return courses.items.map((course) => {
      const work = assignments.items.filter((a) => a.course_id === course.id);
      const graded = work.filter((a) => a.grade !== null && a.max_grade > 0);
      const weightSum = graded.reduce((sum, a) => sum + (a.weight || 1), 0);
      const avg = weightSum > 0 ? (graded.reduce((sum, a) => sum + (a.grade! / a.max_grade) * (a.weight || 1), 0) / weightSum) * 100 : null;
      const att = attendance.items.filter((a) => a.course_id === course.id);
      const attRate = att.length ? (att.filter((a) => a.present).length / att.length) * 100 : null;
      const minutes = study.items.filter((s) => s.course_id === course.id).reduce((sum, s) => sum + s.minutes, 0);
      return { course, work, graded: graded.length, avg, attRate, attCount: att.length, minutes };
    });
  }, [courses.items, assignments.items, attendance.items, study.items]);

  const gradeTrend = useMemo(() => {
    return assignments.items
      .filter((a) => a.grade !== null && a.max_grade > 0)
      .sort((a, b) => (a.due_date || a.created_at).localeCompare(b.due_date || b.created_at))
      .map((a) => ({
        label: (courseById.get(a.course_id)?.code || a.title).slice(0, 8),
        percent: Math.round((a.grade! / a.max_grade) * 1000) / 10,
        title: a.title,
      }));
  }, [assignments.items, courseById]);

  const studyLast7 = useMemo(() => {
    const result: Array<{ label: string; minutes: number }> = [];
    for (let i = 6; i >= 0; i -= 1) {
      const day = new Date();
      day.setDate(day.getDate() - i);
      const key = toDateInput(day);
      result.push({
        label: day.toLocaleDateString(undefined, { weekday: "short" }),
        minutes: study.items.filter((s) => s.date === key).reduce((sum, s) => sum + s.minutes, 0),
      });
    }
    return result;
  }, [study.items]);

  const filteredWork = useMemo(() => {
    const list = courseFilter === "all" ? assignments.items : assignments.items.filter((a) => a.course_id === Number(courseFilter));
    const order: Record<string, number> = { todo: 0, in_progress: 1, submitted: 2, graded: 3 };
    return [...list].sort((a, b) => {
      if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
      return (a.due_date || "9999").localeCompare(b.due_date || "9999");
    });
  }, [assignments.items, courseFilter]);

  const attendanceList = useMemo(
    () => [...attendance.items].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40),
    [attendance.items],
  );

  // ---- course actions
  const openCourse = (course?: Course) => {
    if (course) {
      setEditingCourse(course);
      setCourseForm({ name: course.name, code: course.code, semester: course.semester, credits: String(course.credits), instructor: course.instructor, color: course.color });
    } else {
      setEditingCourse(null);
      setCourseForm({ name: "", code: "", semester: "", credits: "3", instructor: "", color: COURSE_COLORS[courses.items.length % COURSE_COLORS.length] });
    }
    setCourseModal(true);
  };

  const submitCourse = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!courseForm.name.trim()) return;
    setSaving(true);
    try {
      const payload = { ...courseForm, name: courseForm.name.trim(), credits: Number(courseForm.credits) || 0 };
      if (editingCourse) {
        await courses.update(editingCourse.id, payload);
        toast("Course updated.");
      } else {
        await courses.create(payload);
        toast("Course added.");
      }
      setCourseModal(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  // ---- assignment actions
  const openAssignment = (assignment?: Assignment) => {
    if (courses.items.length === 0) {
      toast("Add a course first so assignments can belong to it.", "info");
      openCourse();
      return;
    }
    if (assignment) {
      setEditingAssignment(assignment);
      setAssignmentForm({
        course_id: String(assignment.course_id),
        title: assignment.title,
        kind: assignment.kind,
        due_date: assignment.due_date ? assignment.due_date.slice(0, 16) : "",
        status: assignment.status,
        grade: assignment.grade !== null ? String(assignment.grade) : "",
        max_grade: String(assignment.max_grade),
        weight: String(assignment.weight),
        notes: assignment.notes,
      });
    } else {
      setEditingAssignment(null);
      setAssignmentForm({ course_id: String(courseFilter !== "all" ? courseFilter : courses.items[0].id), title: "", kind: "assignment", due_date: `${todayISO()}T23:59`, status: "todo", grade: "", max_grade: "100", weight: "1", notes: "" });
    }
    setAssignmentModal(true);
  };

  const submitAssignment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!assignmentForm.title.trim()) return;
    setSaving(true);
    try {
      const payload = {
        course_id: Number(assignmentForm.course_id),
        title: assignmentForm.title.trim(),
        kind: assignmentForm.kind,
        due_date: assignmentForm.due_date ? (assignmentForm.due_date.length === 16 ? `${assignmentForm.due_date}:00` : assignmentForm.due_date) : null,
        status: assignmentForm.status,
        grade: assignmentForm.grade === "" ? null : Number(assignmentForm.grade),
        max_grade: Number(assignmentForm.max_grade) || 100,
        weight: Number(assignmentForm.weight) || 1,
        notes: assignmentForm.notes,
      };
      if (editingAssignment) {
        await assignments.update(editingAssignment.id, payload);
        toast("Assignment updated.");
      } else {
        await assignments.create(payload);
        toast("Assignment added.");
      }
      setAssignmentModal(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  // ---- attendance
  const markAttendance = async (course: Course, present: boolean) => {
    try {
      await attendance.create({ course_id: course.id, date: todayISO(), present, note: "" });
      toast(`${present ? "Present" : "Absent"} recorded for ${course.name}.`);
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  // ---- study
  const submitStudy = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await study.create({
        course_id: studyForm.course_id ? Number(studyForm.course_id) : null,
        date: studyForm.date,
        minutes: Math.max(1, Number(studyForm.minutes) || 1),
        topic: studyForm.topic,
        notes: studyForm.notes,
      });
      toast("Study session logged.");
      setStudyModal(false);
      setStudyForm({ course_id: "", date: todayISO(), minutes: "45", topic: "", notes: "" });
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
      if (deleteTarget.type === "course") {
        await courses.remove(deleteTarget.id);
        await Promise.all([assignments.reload(), attendance.reload(), study.reload()]);
      } else if (deleteTarget.type === "assignment") {
        await assignments.remove(deleteTarget.id);
      } else {
        await study.remove(deleteTarget.id);
      }
      toast("Deleted.");
      setDeleteTarget(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setDeleting(false);
    }
  };

  if (courses.loading && courses.items.length === 0 && !courses.error) return <PageLoader label="Loading academics…" />;
  if (courses.error) return <ErrorState message={courses.error} onRetry={() => void courses.reload()} />;

  return (
    <div>
      <PageHeader
        title="Academics"
        subtitle="Courses, assignments, exams, grades, attendance and study time — organised by semester and calculated from your real records."
        accent="#fb923c"
        icon={<GraduationCap size={20} />}
        actions={
          <>
            <Button variant="secondary" size="sm" icon={<Clock size={14} />} onClick={() => { setStudyForm({ course_id: courseFilter !== "all" ? courseFilter : "", date: todayISO(), minutes: "45", topic: "", notes: "" }); setStudyModal(true); }}>
              Log study
            </Button>
            <Button size="sm" icon={<Plus size={15} />} onClick={() => openAssignment()}>
              Add assignment
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Weighted average" value={stats.avg !== null ? `${stats.avg.toFixed(1)}%` : "—"} hint={stats.graded > 0 ? `From ${stats.graded} graded items (weighted)` : "Record grades to calculate your average"} icon={<GraduationCap size={16} />} accent="#fb923c" />
        <StatCard label="Courses" value={courses.items.length} hint={`${stats.openWork} open assignments & exams`} icon={<BookOpen size={16} />} accent="#7c6cff" />
        <StatCard label="Attendance" value={stats.attendanceRate !== null ? `${stats.attendanceRate.toFixed(1)}%` : "—"} hint={`${attendance.items.length} records marked`} icon={<CalendarCheck size={16} />} accent="#2dd4bf" />
        <StatCard label="Study this week" value={`${stats.studyWeek} min`} hint="Logged study sessions since Monday" icon={<Clock size={16} />} accent="#38bdf8" />
      </div>

      <div className="mt-5">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "overview", label: "Overview" },
            { id: "work", label: "Assignments & exams", count: assignments.items.length },
            { id: "attendance", label: "Attendance", count: attendance.items.length },
            { id: "study", label: "Study log", count: study.items.length },
          ]}
        />
      </div>

      {tab === "overview" && (
        <div className="mt-5 space-y-5">
          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <h2 className="mb-3 text-sm font-semibold text-ink-200">Grade trend</h2>
              {gradeTrend.length === 0 ? (
                <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-12 text-center text-xs text-ink-500">No graded work yet. Add a grade to an assignment or exam to see your trend.</p>
              ) : (
                <>
                  <SeriesLine data={gradeTrend} xKey="label" series={[{ key: "percent", name: "Score %", color: "#fb923c" }]} height={230} />
                  <p className="mt-2 text-[11px] text-ink-500">Percent score of each graded item in chronological order.</p>
                </>
              )}
            </Card>
            <Card>
              <h2 className="mb-3 text-sm font-semibold text-ink-200">Study time · last 7 days</h2>
              <SeriesBar data={studyLast7} xKey="label" series={[{ key: "minutes", name: "Minutes", color: "#38bdf8" }]} height={230} />
            </Card>
          </div>

          <Card>
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-ink-200">Courses · {courses.items.length}</h2>
                <p className="mt-0.5 text-[11px] text-ink-500">Every course with its own average, attendance and study time.</p>
              </div>
              <Button size="sm" icon={<Plus size={14} />} onClick={() => openCourse()}>Add course</Button>
            </div>
            {courses.items.length === 0 ? (
              <EmptyState icon={<BookOpen size={20} />} title="No courses yet" text="Add the courses you are taking this semester to start tracking assignments, grades and attendance." action={<Button size="sm" variant="secondary" icon={<Plus size={14} />} onClick={() => openCourse()}>Add your first course</Button>} />
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {courseStats.map(({ course, work, graded, avg, attRate, attCount, minutes }) => (
                  <div key={course.id} className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4" style={{ borderTop: `3px solid ${course.color}` }}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink-50">{course.name}</p>
                        <p className="mt-0.5 text-[11px] text-ink-500">{[course.code, course.semester, `${course.credits} credits`, course.instructor].filter(Boolean).join(" · ")}</p>
                      </div>
                      <div className="flex shrink-0 gap-0.5">
                        <button onClick={() => openCourse(course)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Edit course"><Pencil size={14} /></button>
                        <button onClick={() => setDeleteTarget({ type: "course", id: course.id, label: course.name })} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose/10 hover:text-rose" aria-label="Delete course"><Trash2 size={14} /></button>
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-lg bg-white/[0.03] p-2">
                        <p className="text-[10px] uppercase tracking-wider text-ink-500">Average</p>
                        <p className="mt-0.5 text-sm font-bold text-ink-100">{avg !== null ? `${avg.toFixed(1)}%` : "—"}</p>
                      </div>
                      <div className="rounded-lg bg-white/[0.03] p-2">
                        <p className="text-[10px] uppercase tracking-wider text-ink-500">Attendance</p>
                        <p className="mt-0.5 text-sm font-bold text-ink-100">{attRate !== null ? `${attRate.toFixed(0)}%` : "—"}</p>
                      </div>
                      <div className="rounded-lg bg-white/[0.03] p-2">
                        <p className="text-[10px] uppercase tracking-wider text-ink-500">Study</p>
                        <p className="mt-0.5 text-sm font-bold text-ink-100">{minutes}m</p>
                      </div>
                    </div>
                    <p className="mt-3 text-[11px] text-ink-500">{work.length} items · {graded} graded · {attCount} attendance records</p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === "work" && (
        <Card className="mt-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-ink-200">Assignments, exams & projects</h2>
              <p className="mt-0.5 text-[11px] text-ink-500">Enter grades when you receive them — averages update automatically.</p>
            </div>
            <div className="flex items-center gap-2">
              <Select value={courseFilter} onChange={(e) => setCourseFilter(e.target.value)} className="w-auto py-2 text-xs">
                <option value="all">All courses</option>
                {courses.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <Button size="sm" icon={<Plus size={14} />} onClick={() => openAssignment()}>Add work</Button>
            </div>
          </div>
          {filteredWork.length === 0 ? (
            <EmptyState icon={<BookOpen size={20} />} title={assignments.items.length === 0 ? "No assignments or exams yet" : "Nothing for this course yet"} text="Add assignments, exams, quizzes or projects with due dates and weights." action={<Button size="sm" variant="secondary" icon={<Plus size={14} />} onClick={() => openAssignment()}>Add assignment or exam</Button>} />
          ) : (
            <div className="space-y-2">
              {filteredWork.map((a) => {
                const course = courseById.get(a.course_id);
                const pct = a.grade !== null && a.max_grade > 0 ? (a.grade / a.max_grade) * 100 : null;
                const overdue = a.due_date && new Date(a.due_date).getTime() < Date.now() && (a.status === "todo" || a.status === "in_progress");
                return (
                  <div key={a.id} className="group flex flex-wrap items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3">
                    <span className="h-8 w-1 rounded-full" style={{ background: course?.color || "#7c6cff" }} />
                    <div className="min-w-[180px] flex-1">
                      <p className="text-sm font-medium text-ink-100">{a.title}</p>
                      <p className="mt-0.5 text-[11px] text-ink-500">
                        {course?.name || "Course"} · {a.kind} · weight {a.weight}
                        {a.due_date ? ` · due ${formatDateTime(a.due_date)}` : ""}
                      </p>
                      {a.notes && <p className="mt-1 text-xs text-ink-400">{a.notes}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={STATUS_TONE[a.status]}>{a.status.replace("_", " ")}</Badge>
                      {pct !== null ? (
                        <span className={cn("rounded-lg px-2 py-1 text-xs font-bold", pct >= 80 ? "bg-teal/10 text-teal" : pct >= 60 ? "bg-amber/10 text-amber" : "bg-rose/10 text-rose")}>
                          {a.grade}/{a.max_grade} · {pct.toFixed(0)}%
                        </span>
                      ) : overdue ? (
                        <Badge tone="rose">overdue</Badge>
                      ) : null}
                    </div>
                    <div className="flex gap-0.5 sm:opacity-0 sm:transition sm:group-hover:opacity-100">
                      <button onClick={() => openAssignment(a)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Edit assignment"><Pencil size={14} /></button>
                      <button onClick={() => setDeleteTarget({ type: "assignment", id: a.id, label: a.title })} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose/10 hover:text-rose" aria-label="Delete assignment"><Trash2 size={14} /></button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {tab === "attendance" && (
        <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_1.2fr]">
          <Card>
            <h2 className="mb-1 text-sm font-semibold text-ink-200">Mark today's attendance</h2>
            <p className="mb-4 text-[11px] text-ink-500">One tap per course. Records are kept forever.</p>
            {courses.items.length === 0 ? (
              <EmptyState icon={<CalendarCheck size={20} />} title="Add a course first" text="Attendance is recorded per course." />
            ) : (
              <div className="space-y-2.5">
                {courseStats.map(({ course, attRate, attCount }) => (
                  <div key={course.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-ink-100">{course.name}</p>
                      <p className="text-[11px] text-ink-500">{attRate !== null ? `${attRate.toFixed(1)}% attendance · ${attCount} classes` : "No records yet"}</p>
                    </div>
                    <div className="flex gap-1.5">
                      <Button size="sm" variant="secondary" icon={<CheckCircle2 size={13} className="text-teal" />} onClick={() => void markAttendance(course, true)}>Present</Button>
                      <Button size="sm" variant="secondary" icon={<XCircle size={13} className="text-rose" />} onClick={() => void markAttendance(course, false)}>Absent</Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Card>
            <h2 className="mb-3 text-sm font-semibold text-ink-200">Recent attendance</h2>
            {attendanceList.length === 0 ? (
              <EmptyState icon={<CalendarCheck size={20} />} title="No attendance records yet" text="Mark today's attendance or import your history by adding records." />
            ) : (
              <div className="space-y-2">
                {attendanceList.map((record) => {
                  const course = courseById.get(record.course_id);
                  return (
                    <div key={record.id} className="group flex items-center gap-3 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 py-2">
                      <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-lg", record.present ? "bg-teal/10 text-teal" : "bg-rose/10 text-rose")}>
                        {record.present ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] text-ink-100">{course?.name || "Course"}</p>
                        <p className="text-[11px] text-ink-500">{formatDate(record.date)} · {record.present ? "Present" : "Absent"}{record.note ? ` · ${record.note}` : ""}</p>
                      </div>
                      <button onClick={async () => { try { await attendance.remove(record.id); } catch (err) { toast(errorMessage(err), "error"); } }} className="rounded-lg p-1.5 text-ink-400 opacity-0 transition hover:text-rose group-hover:opacity-100" aria-label="Delete attendance record">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === "study" && (
        <div className="mt-5 grid gap-5 lg:grid-cols-[1.2fr_1fr]">
          <Card>
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-ink-200">Study sessions</h2>
                <p className="mt-0.5 text-[11px] text-ink-500">Deep work and revision, connected to your courses.</p>
              </div>
              <Button size="sm" icon={<Plus size={14} />} onClick={() => { setStudyForm({ course_id: "", date: todayISO(), minutes: "45", topic: "", notes: "" }); setStudyModal(true); }}>Log study</Button>
            </div>
            {study.items.length === 0 ? (
              <EmptyState icon={<Clock size={20} />} title="No study sessions logged" text="Log what you studied, for how long and in which course." />
            ) : (
              <div className="space-y-2">
                {study.items.map((s) => (
                  <div key={s.id} className="group flex items-center gap-3 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 py-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky/10 text-xs font-bold text-sky">{s.minutes}m</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-ink-100">{s.topic || "Study session"}</p>
                      <p className="text-[11px] text-ink-500">{courseById.get(s.course_id ?? -1)?.name || "General"} · {formatDate(s.date)}</p>
                      {s.notes && <p className="mt-0.5 text-xs text-ink-400">{s.notes}</p>}
                    </div>
                    <button onClick={() => setDeleteTarget({ type: "study", id: s.id, label: s.topic || "study session" })} className="rounded-lg p-1.5 text-ink-400 opacity-0 transition hover:text-rose group-hover:opacity-100" aria-label="Delete study session"><Trash2 size={14} /></button>
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Card>
            <h2 className="mb-3 text-sm font-semibold text-ink-200">Study minutes per course</h2>
            {courses.items.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-10 text-center text-xs text-ink-500">Add courses to see study time per course.</p>
            ) : (
              <div className="space-y-3">
                {courseStats.map(({ course, minutes }) => {
                  const max = Math.max(...courseStats.map((c) => c.minutes), 1);
                  return (
                    <div key={course.id}>
                      <div className="mb-1 flex justify-between text-xs">
                        <span className="text-ink-300">{course.name}</span>
                        <span className="text-ink-400">{minutes} min</span>
                      </div>
                      <ProgressBar value={(minutes / max) * 100} color={course.color} height="h-1.5" />
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Course modal */}
      <Modal
        open={courseModal}
        onClose={() => setCourseModal(false)}
        title={editingCourse ? "Edit course" : "Add course"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCourseModal(false)}>Cancel</Button>
            <Button type="submit" form="course-form" loading={saving}>{editingCourse ? "Save changes" : "Add course"}</Button>
          </>
        }
      >
        <form id="course-form" onSubmit={submitCourse} className="space-y-4">
          <Field label="Course name">
            <Input value={courseForm.name} onChange={(e) => setCourseForm({ ...courseForm, name: e.target.value })} placeholder="e.g. Data Structures & Algorithms" autoFocus maxLength={200} required />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Course code">
              <Input value={courseForm.code} onChange={(e) => setCourseForm({ ...courseForm, code: e.target.value })} placeholder="CS201" maxLength={40} />
            </Field>
            <Field label="Semester">
              <Input value={courseForm.semester} onChange={(e) => setCourseForm({ ...courseForm, semester: e.target.value })} placeholder="2026-Fall" maxLength={60} />
            </Field>
            <Field label="Credits">
              <Input type="number" min={0} max={60} step={0.5} value={courseForm.credits} onChange={(e) => setCourseForm({ ...courseForm, credits: e.target.value })} />
            </Field>
            <Field label="Instructor">
              <Input value={courseForm.instructor} onChange={(e) => setCourseForm({ ...courseForm, instructor: e.target.value })} placeholder="Optional" maxLength={120} />
            </Field>
          </div>
          <Field label="Course colour">
            <div className="flex flex-wrap gap-2">
              {COURSE_COLORS.map((color) => (
                <button key={color} type="button" onClick={() => setCourseForm({ ...courseForm, color })} className={cn("h-8 w-8 rounded-lg border-2 transition", courseForm.color === color ? "border-white scale-110" : "border-transparent opacity-70 hover:opacity-100")} style={{ background: color }} aria-label={`Choose colour ${color}`} />
              ))}
            </div>
          </Field>
        </form>
      </Modal>

      {/* Assignment modal */}
      <Modal
        open={assignmentModal}
        onClose={() => setAssignmentModal(false)}
        title={editingAssignment ? "Edit assignment or exam" : "Add assignment or exam"}
        subtitle="Scores are weighted using the weight field."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAssignmentModal(false)}>Cancel</Button>
            <Button type="submit" form="assignment-form" loading={saving}>{editingAssignment ? "Save changes" : "Add to course"}</Button>
          </>
        }
      >
        <form id="assignment-form" onSubmit={submitAssignment} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[1.4fr_1fr]">
            <Field label="Title">
              <Input value={assignmentForm.title} onChange={(e) => setAssignmentForm({ ...assignmentForm, title: e.target.value })} placeholder="e.g. Midterm exam" autoFocus maxLength={255} required />
            </Field>
            <Field label="Course">
              <Select value={assignmentForm.course_id} onChange={(e) => setAssignmentForm({ ...assignmentForm, course_id: e.target.value })}>
                {courses.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Type">
              <Select value={assignmentForm.kind} onChange={(e) => setAssignmentForm({ ...assignmentForm, kind: e.target.value as Assignment["kind"] })}>
                <option value="assignment">Assignment</option>
                <option value="exam">Exam</option>
                <option value="quiz">Quiz</option>
                <option value="project">Project</option>
                <option value="other">Other</option>
              </Select>
            </Field>
            <Field label="Due date & time">
              <Input type="datetime-local" value={assignmentForm.due_date} onChange={(e) => setAssignmentForm({ ...assignmentForm, due_date: e.target.value })} />
            </Field>
            <Field label="Status">
              <Select value={assignmentForm.status} onChange={(e) => setAssignmentForm({ ...assignmentForm, status: e.target.value as Assignment["status"] })}>
                <option value="todo">To do</option>
                <option value="in_progress">In progress</option>
                <option value="submitted">Submitted</option>
                <option value="graded">Graded</option>
              </Select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Grade received" hint="Leave empty until graded.">
              <Input type="number" min={0} step="0.01" value={assignmentForm.grade} onChange={(e) => setAssignmentForm({ ...assignmentForm, grade: e.target.value })} placeholder="e.g. 87" />
            </Field>
            <Field label="Maximum grade">
              <Input type="number" min={0.01} step="0.01" value={assignmentForm.max_grade} onChange={(e) => setAssignmentForm({ ...assignmentForm, max_grade: e.target.value })} />
            </Field>
            <Field label="Weight" hint="Relative importance in the average.">
              <Input type="number" min={0} step="0.1" value={assignmentForm.weight} onChange={(e) => setAssignmentForm({ ...assignmentForm, weight: e.target.value })} />
            </Field>
          </div>
          <Field label="Notes">
            <Textarea value={assignmentForm.notes} onChange={(e) => setAssignmentForm({ ...assignmentForm, notes: e.target.value })} placeholder="Topics covered, submission link, feedback…" rows={3} />
          </Field>
        </form>
      </Modal>

      {/* Study modal */}
      <Modal
        open={studyModal}
        onClose={() => setStudyModal(false)}
        title="Log study session"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setStudyModal(false)}>Cancel</Button>
            <Button type="submit" form="study-form" loading={saving}>Log session</Button>
          </>
        }
      >
        <form id="study-form" onSubmit={submitStudy} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date">
              <Input type="date" value={studyForm.date} onChange={(e) => setStudyForm({ ...studyForm, date: e.target.value })} required />
            </Field>
            <Field label="Minutes">
              <Input type="number" min={1} max={1440} value={studyForm.minutes} onChange={(e) => setStudyForm({ ...studyForm, minutes: e.target.value })} required />
            </Field>
          </div>
          <Field label="Course">
            <Select value={studyForm.course_id} onChange={(e) => setStudyForm({ ...studyForm, course_id: e.target.value })}>
              <option value="">General study</option>
              {courses.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Topic">
            <Input value={studyForm.topic} onChange={(e) => setStudyForm({ ...studyForm, topic: e.target.value })} placeholder="e.g. Graph traversal revision" maxLength={200} />
          </Field>
          <Field label="Notes">
            <Textarea value={studyForm.notes} onChange={(e) => setStudyForm({ ...studyForm, notes: e.target.value })} rows={2} placeholder="Optional" />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this record?"
        message={
          deleteTarget?.type === "course" ? (
            <>Deleting <span className="font-semibold text-ink-100">{deleteTarget.label}</span> also removes its assignments, attendance records and study links. This cannot be undone.</>
          ) : (
            <><span className="font-semibold text-ink-100">{deleteTarget?.label}</span> will be permanently removed.</>
          )
        }
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
