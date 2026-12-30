import { useMemo, useState } from "react";
import {
  Activity,
  Dumbbell,
  Flame,
  Footprints,
  HeartPulse,
  Pencil,
  Plus,
  Scale,
  Target,
  Trash2,
  TrendingUp,
} from "lucide-react";
import type { BodyMetric, Exercise, FitnessGoal, Workout, WorkoutSet } from "../lib/types";
import { useCollection } from "../lib/hooks";
import { errorMessage, formatDate, todayISO, toDateInput } from "../lib/format";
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
import { Donut, SeriesBar, SeriesLine } from "../components/charts";
import MuscleMap from "../components/MuscleMap";

const MUSCLE_GROUPS = ["Chest", "Back", "Shoulders", "Arms", "Core", "Legs", "Cardio", "Full Body"];
const GROUP_COLORS: Record<string, string> = {
  Chest: "#fb7185",
  Back: "#7c6cff",
  Shoulders: "#38bdf8",
  Arms: "#ffb86b",
  Core: "#a3e635",
  Legs: "#2dd4bf",
  Cardio: "#fb923c",
  "Full Body": "#c084fc",
};
const KIND_TONE: Record<string, "accent" | "teal" | "amber" | "rose"> = { strength: "accent", run: "teal", sport: "amber", other: "rose" };

interface SetDraft {
  key: string;
  id?: number;
  exercise_name: string;
  muscle_group: string;
  set_number: number;
  reps: string;
  weight: string;
  duration_min: string;
}

interface WorkoutForm {
  date: string;
  name: string;
  kind: Workout["kind"];
  duration_min: string;
  distance_km: string;
  notes: string;
  sets: SetDraft[];
}

interface MetricForm {
  date: string;
  weight_kg: string;
  height_cm: string;
  body_fat: string;
  notes: string;
}

interface GoalForm {
  title: string;
  metric: string;
  target: string;
  current: string;
  unit: string;
  deadline: string;
}

const emptyWorkout = (): WorkoutForm => ({ date: todayISO(), name: "Workout", kind: "strength", duration_min: "45", distance_km: "", notes: "", sets: [] });
const emptyMetric = (): MetricForm => ({ date: todayISO(), weight_kg: "", height_cm: "", body_fat: "", notes: "" });
const emptyGoal = (): GoalForm => ({ title: "", metric: "workouts", target: "", current: "0", unit: "workouts", deadline: "" });

function newSetDraft(index: number, exercise?: Exercise): SetDraft {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    exercise_name: exercise?.name ?? "",
    muscle_group: exercise?.muscle_group ?? "Full Body",
    set_number: index + 1,
    reps: "8",
    weight: "",
    duration_min: "",
  };
}

export default function Fitness() {
  const workouts = useCollection<Workout>("workouts");
  const sets = useCollection<WorkoutSet>("workout-sets");
  const exercises = useCollection<Exercise>("exercises");
  const metrics = useCollection<BodyMetric>("body-metrics");
  const goals = useCollection<FitnessGoal>("fitness-goals");
  const { toast } = useToast();

  const [tab, setTab] = useState<"overview" | "workouts" | "library" | "body" | "goals">("overview");

  const [workoutModal, setWorkoutModal] = useState(false);
  const [editingWorkout, setEditingWorkout] = useState<Workout | null>(null);
  const [workoutForm, setWorkoutForm] = useState<WorkoutForm>(emptyWorkout());
  const [metricModal, setMetricModal] = useState(false);
  const [metricForm, setMetricForm] = useState<MetricForm>(emptyMetric());
  const [exerciseModal, setExerciseModal] = useState(false);
  const [exerciseForm, setExerciseForm] = useState({ name: "", muscle_group: "Chest", equipment: "", description: "" });
  const [goalModal, setGoalModal] = useState(false);
  const [editingGoal, setEditingGoal] = useState<FitnessGoal | null>(null);
  const [goalForm, setGoalForm] = useState<GoalForm>(emptyGoal());
  const [progressTarget, setProgressTarget] = useState<FitnessGoal | null>(null);
  const [progressValue, setProgressValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<{ type: "workout" | "exercise" | "metric" | "goal"; id: number; label: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [groupFilter, setGroupFilter] = useState("all");

  const setsByWorkout = useMemo(() => {
    const map = new Map<number, WorkoutSet[]>();
    for (const s of sets.items) {
      const list = map.get(s.workout_id) ?? [];
      list.push(s);
      map.set(s.workout_id, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.exercise_name.localeCompare(b.exercise_name) || a.set_number - b.set_number);
    return map;
  }, [sets.items]);

  const weekStart = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return toDateInput(d);
  }, []);

  const stats = useMemo(() => {
    const weekWorkouts = workouts.items.filter((w) => w.date >= weekStart);
    const distance = weekWorkouts.reduce((sum, w) => sum + (w.distance_km || 0), 0);
    const sortedMetrics = [...metrics.items].sort((a, b) => a.date.localeCompare(b.date));
    const latestWeight = [...sortedMetrics].reverse().find((m) => m.weight_kg !== null);
    const latestHeight = [...sortedMetrics].reverse().find((m) => m.height_cm !== null);
    const bmi = latestWeight?.weight_kg && latestHeight?.height_cm ? latestWeight.weight_kg / Math.pow(latestHeight.height_cm / 100, 2) : null;
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const cutoff = toDateInput(thirtyDaysAgo);
    const muscle = new Map<string, { sets: number; volume: number }>();
    const workoutIds = new Set(workouts.items.filter((w) => w.date >= cutoff).map((w) => w.id));
    for (const s of sets.items) {
      if (!workoutIds.has(s.workout_id)) continue;
      const entry = muscle.get(s.muscle_group) ?? { sets: 0, volume: 0 };
      entry.sets += 1;
      entry.volume += (s.weight || 0) * (s.reps || 0);
      muscle.set(s.muscle_group, entry);
    }
    return {
      weekCount: weekWorkouts.length,
      weekMinutes: weekWorkouts.reduce((sum, w) => sum + w.duration_min, 0),
      distance,
      latestWeight: latestWeight?.weight_kg ?? null,
      bmi,
      muscle: [...muscle.entries()].map(([group, v]) => ({ group, ...v })).sort((a, b) => b.sets - a.sets),
    };
  }, [workouts.items, metrics.items, sets.items, weekStart]);

  const weightSeries = useMemo(
    () =>
      [...metrics.items]
        .filter((m) => m.weight_kg !== null)
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((m) => ({ label: m.date.slice(5), weight: m.weight_kg, body_fat: m.body_fat })),
    [metrics.items],
  );

  const volumeByWeek = useMemo(() => {
    const weeks: Array<{ label: string; volume: number; workouts: number }> = [];
    for (let i = 7; i >= 0; i -= 1) {
      const start = new Date();
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - i * 7);
      const startKey = toDateInput(start);
      const end = new Date(start);
      end.setDate(end.getDate() + 6);
      const endKey = toDateInput(end);
      const w = workouts.items.filter((w) => w.date >= startKey && w.date <= endKey);
      const ids = new Set(w.map((x) => x.id));
      const volume = sets.items.filter((s) => ids.has(s.workout_id)).reduce((sum, s) => sum + (s.weight || 0) * (s.reps || 0), 0);
      weeks.push({ label: `${start.getDate()}/${start.getMonth() + 1}`, volume: Math.round(volume), workouts: w.length });
    }
    return weeks;
  }, [workouts.items, sets.items]);

  const workoutKindMix = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of workouts.items) map.set(w.kind, (map.get(w.kind) ?? 0) + 1);
    return [...map.entries()].map(([name, value]) => ({ name, value }));
  }, [workouts.items]);

  // ---- workout actions
  const openWorkout = (workout?: Workout) => {
    if (workout) {
      setEditingWorkout(workout);
      const existing = setsByWorkout.get(workout.id) ?? [];
      setWorkoutForm({
        date: workout.date,
        name: workout.name,
        kind: workout.kind,
        duration_min: String(workout.duration_min),
        distance_km: workout.distance_km !== null ? String(workout.distance_km) : "",
        notes: workout.notes,
        sets: existing.map((s) => ({
          key: `s-${s.id}`,
          id: s.id,
          exercise_name: s.exercise_name,
          muscle_group: s.muscle_group,
          set_number: s.set_number,
          reps: s.reps !== null ? String(s.reps) : "",
          weight: s.weight !== null ? String(s.weight) : "",
          duration_min: s.duration_min !== null ? String(s.duration_min) : "",
        })),
      });
    } else {
      setEditingWorkout(null);
      setWorkoutForm(emptyWorkout());
    }
    setWorkoutModal(true);
  };

  const submitWorkout = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const payload = {
        date: workoutForm.date,
        name: workoutForm.name.trim() || "Workout",
        kind: workoutForm.kind,
        duration_min: Number(workoutForm.duration_min) || 0,
        distance_km: workoutForm.distance_km === "" ? null : Number(workoutForm.distance_km),
        notes: workoutForm.notes,
      };
      let workoutId: number;
      if (editingWorkout) {
        await workouts.update(editingWorkout.id, payload);
        workoutId = editingWorkout.id;
      } else {
        const created = await workouts.create(payload);
        workoutId = created.id;
      }
      // Sync sets: delete removed, update existing, create new.
      const existing = editingWorkout ? setsByWorkout.get(editingWorkout.id) ?? [] : [];
      const keptIds = new Set(workoutForm.sets.filter((s) => s.id).map((s) => s.id));
      for (const old of existing) {
        if (!keptIds.has(old.id)) await sets.remove(old.id);
      }
      for (const [index, draft] of workoutForm.sets.entries()) {
        if (!draft.exercise_name.trim()) continue;
        const setPayload = {
          workout_id: workoutId,
          exercise_name: draft.exercise_name.trim(),
          muscle_group: draft.muscle_group,
          set_number: index + 1,
          reps: draft.reps === "" ? null : Number(draft.reps),
          weight: draft.weight === "" ? null : Number(draft.weight),
          duration_min: draft.duration_min === "" ? null : Number(draft.duration_min),
        };
        if (draft.id) await sets.update(draft.id, setPayload);
        else await sets.create(setPayload);
      }
      await sets.reload();
      toast(editingWorkout ? "Workout updated." : "Workout logged.");
      setWorkoutModal(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const addSetRow = (exercise?: Exercise) => {
    setWorkoutForm((prev) => ({ ...prev, sets: [...prev.sets, newSetDraft(prev.sets.length, exercise)] }));
  };

  const updateSetRow = (key: string, patch: Partial<SetDraft>) => {
    setWorkoutForm((prev) => ({ ...prev, sets: prev.sets.map((s) => (s.key === key ? { ...s, ...patch } : s)) }));
  };

  // ---- exercise
  const submitExercise = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!exerciseForm.name.trim()) return;
    setSaving(true);
    try {
      await exercises.create({ name: exerciseForm.name.trim(), muscle_group: exerciseForm.muscle_group, equipment: exerciseForm.equipment, description: exerciseForm.description, is_custom: true });
      toast("Custom exercise added to your library.");
      setExerciseModal(false);
      setExerciseForm({ name: "", muscle_group: "Chest", equipment: "", description: "" });
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  // ---- metrics
  const submitMetric = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await metrics.create({
        date: metricForm.date,
        weight_kg: metricForm.weight_kg === "" ? null : Number(metricForm.weight_kg),
        height_cm: metricForm.height_cm === "" ? null : Number(metricForm.height_cm),
        body_fat: metricForm.body_fat === "" ? null : Number(metricForm.body_fat),
        notes: metricForm.notes,
      });
      toast("Body metric saved.");
      setMetricModal(false);
      setMetricForm(emptyMetric());
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  // ---- goals
  const openGoal = (goal?: FitnessGoal) => {
    if (goal) {
      setEditingGoal(goal);
      setGoalForm({ title: goal.title, metric: goal.metric, target: String(goal.target), current: String(goal.current), unit: goal.unit, deadline: goal.deadline || "" });
    } else {
      setEditingGoal(null);
      setGoalForm(emptyGoal());
    }
    setGoalModal(true);
  };

  const submitGoal = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!goalForm.title.trim()) return;
    setSaving(true);
    try {
      const payload = {
        title: goalForm.title.trim(),
        metric: goalForm.metric,
        target: Number(goalForm.target) || 0,
        current: Number(goalForm.current) || 0,
        unit: goalForm.unit,
        deadline: goalForm.deadline || null,
      };
      if (editingGoal) {
        await goals.update(editingGoal.id, payload);
        toast("Goal updated.");
      } else {
        await goals.create(payload);
        toast("Fitness goal created.");
      }
      setGoalModal(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const logProgress = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!progressTarget) return;
    const value = Number(progressValue);
    if (Number.isNaN(value) || value < 0) return;
    setSaving(true);
    try {
      const payload: Partial<FitnessGoal> = { current: value, status: value >= progressTarget.target ? "completed" : "active" };
      await goals.update(progressTarget.id, payload);
      toast("Progress updated.");
      setProgressTarget(null);
      setProgressValue("");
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
      if (deleteTarget.type === "workout") {
        await workouts.remove(deleteTarget.id);
        await sets.reload();
      } else if (deleteTarget.type === "exercise") await exercises.remove(deleteTarget.id);
      else if (deleteTarget.type === "metric") await metrics.remove(deleteTarget.id);
      else await goals.remove(deleteTarget.id);
      toast("Deleted.");
      setDeleteTarget(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setDeleting(false);
    }
  };

  const groupedExercises = useMemo(() => {
    const map = new Map<string, Exercise[]>();
    for (const ex of exercises.items) {
      if (groupFilter !== "all" && ex.muscle_group !== groupFilter) continue;
      const list = map.get(ex.muscle_group) ?? [];
      list.push(ex);
      map.set(ex.muscle_group, list);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [exercises.items, groupFilter]);

  if (workouts.loading && workouts.items.length === 0 && !workouts.error) return <PageLoader label="Loading fitness data…" />;
  if (workouts.error) return <ErrorState message={workouts.error} onRetry={() => void workouts.reload()} />;

  return (
    <div>
      <PageHeader
        title="Workout & Sports"
        subtitle="Log strength sessions, runs and sports, follow your body metrics and see which muscle groups you are actually training."
        accent="#2dd4bf"
        icon={<Dumbbell size={20} />}
        actions={
          <>
            <Button variant="secondary" size="sm" icon={<Scale size={14} />} onClick={() => { setMetricForm(emptyMetric()); setMetricModal(true); }}>Log body metric</Button>
            <Button size="sm" icon={<Plus size={15} />} onClick={() => openWorkout()}>Log workout</Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Workouts this week" value={stats.weekCount} hint={`${stats.weekMinutes} active minutes`} icon={<Dumbbell size={16} />} accent="#2dd4bf" />
        <StatCard label="Distance this week" value={`${stats.distance.toFixed(1)} km`} hint="Runs, cycling and other distance work" icon={<Footprints size={16} />} accent="#38bdf8" />
        <StatCard label="Latest weight" value={stats.latestWeight !== null ? `${stats.latestWeight} kg` : "—"} hint={stats.bmi ? `BMI ${stats.bmi.toFixed(1)} from your latest height` : "Log weight and height to calculate BMI"} icon={<Scale size={16} />} accent="#ffb86b" />
        <StatCard label="Total workouts" value={workouts.items.length} hint={`${sets.items.length} exercise sets recorded`} icon={<Flame size={16} />} accent="#fb7185" />
      </div>

      <div className="mt-5">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "overview", label: "Overview" },
            { id: "workouts", label: "Workout log", count: workouts.items.length },
            { id: "library", label: "Exercise library", count: exercises.items.length },
            { id: "body", label: "Body metrics", count: metrics.items.length },
            { id: "goals", label: "Fitness goals", count: goals.items.length },
          ]}
        />
      </div>

      {tab === "overview" && (
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <Card>
            <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-ink-200"><HeartPulse size={15} className="text-teal" /> Muscle map · last 30 days</h2>
            <p className="mb-4 text-[11px] text-ink-500">Brighter regions mean more sets trained. Counts come from your logged workouts.</p>
            <MuscleMap groups={stats.muscle} colors={GROUP_COLORS} />
            <div className="mt-4 space-y-2">
              {MUSCLE_GROUPS.filter((g) => stats.muscle.some((m) => m.group === g)).map((group) => {
                const entry = stats.muscle.find((m) => m.group === group)!;
                const max = Math.max(...stats.muscle.map((m) => m.sets), 1);
                return (
                  <div key={group} className="flex items-center gap-3">
                    <span className="w-24 shrink-0 text-xs text-ink-300">{group}</span>
                    <div className="flex-1"><ProgressBar value={(entry.sets / max) * 100} color={GROUP_COLORS[group] || "#7c6cff"} height="h-1.5" /></div>
                    <span className="w-24 shrink-0 text-right text-[11px] text-ink-400">{entry.sets} sets · {Math.round(entry.volume)} kg</span>
                  </div>
                );
              })}
              {stats.muscle.length === 0 && (
                <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-3 text-center text-xs text-ink-500">Log a strength workout with sets to light up the map.</p>
              )}
            </div>
          </Card>

          <div className="space-y-5">
            <Card>
              <h2 className="mb-3 text-sm font-semibold text-ink-200">Weight trend</h2>
              {weightSeries.length < 2 ? (
                <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-10 text-center text-xs text-ink-500">Log body metrics on at least two dates to see a trend line.</p>
              ) : (
                <SeriesLine data={weightSeries} xKey="label" series={[{ key: "weight", name: "Weight (kg)", color: "#2dd4bf" }]} height={210} />
              )}
            </Card>
            <Card>
              <h2 className="mb-3 text-sm font-semibold text-ink-200">Training volume · last 8 weeks</h2>
              {workouts.items.length === 0 ? (
                <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-10 text-center text-xs text-ink-500">Log workouts to build your training history.</p>
              ) : (
                <SeriesBar data={volumeByWeek} xKey="label" series={[{ key: "volume", name: "Volume (kg × reps)", color: "#7c6cff" }]} height={190} />
              )}
            </Card>
            <Card>
              <h2 className="mb-3 text-sm font-semibold text-ink-200">Workout mix</h2>
              {workoutKindMix.length === 0 ? (
                <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-10 text-center text-xs text-ink-500">Nothing logged yet.</p>
              ) : (
                <Donut data={workoutKindMix} colors={["#7c6cff", "#2dd4bf", "#ffb86b", "#fb7185"]} height={200} innerRadius={48} outerRadius={72} />
              )}
            </Card>
          </div>
        </div>
      )}

      {tab === "workouts" && (
        <div className="mt-5">
          <Card>
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-ink-200">Workout log · {workouts.items.length}</h2>
                <p className="mt-0.5 text-[11px] text-ink-500">Strength, runs, sports and anything else that keeps you moving.</p>
              </div>
              <Button size="sm" icon={<Plus size={14} />} onClick={() => openWorkout()}>Log workout</Button>
            </div>
            {workouts.items.length === 0 ? (
              <EmptyState icon={<Dumbbell size={20} />} title="No workouts yet" text="Log your first session: choose exercises from the library, add sets, reps and weights." action={<Button size="sm" variant="secondary" icon={<Plus size={14} />} onClick={() => openWorkout()}>Log your first workout</Button>} />
            ) : (
              <div className="space-y-3">
                {workouts.items.map((w) => {
                  const wSets = setsByWorkout.get(w.id) ?? [];
                  return (
                    <div key={w.id} className="group rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal/10 text-teal">
                            {w.kind === "run" ? <Footprints size={18} /> : w.kind === "sport" ? <Activity size={18} /> : <Dumbbell size={18} />}
                          </span>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-semibold text-ink-50">{w.name}</p>
                              <Badge tone={KIND_TONE[w.kind]}>{w.kind}</Badge>
                            </div>
                            <p className="mt-0.5 text-[11px] text-ink-500">
                              {formatDate(w.date, { weekday: "short" })} · {w.duration_min} min
                              {w.distance_km !== null ? ` · ${w.distance_km} km` : ""}
                              {wSets.length > 0 ? ` · ${wSets.length} sets` : ""}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 gap-0.5 sm:opacity-0 sm:transition sm:group-hover:opacity-100">
                          <button onClick={() => openWorkout(w)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Edit workout"><Pencil size={14} /></button>
                          <button onClick={() => setDeleteTarget({ type: "workout", id: w.id, label: w.name })} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose/10 hover:text-rose" aria-label="Delete workout"><Trash2 size={14} /></button>
                        </div>
                      </div>
                      {w.notes && <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-ink-400">{w.notes}</p>}
                      {wSets.length > 0 && (
                        <div className="mt-3 overflow-x-auto rounded-xl border border-white/[0.05]">
                          <table className="w-full min-w-[420px] text-left text-xs">
                            <thead>
                              <tr className="border-b border-white/[0.05] text-[10px] uppercase tracking-wider text-ink-500">
                                <th className="px-3 py-2 font-semibold">Exercise</th>
                                <th className="px-3 py-2 font-semibold">Muscle</th>
                                <th className="px-3 py-2 font-semibold">Set</th>
                                <th className="px-3 py-2 font-semibold">Reps</th>
                                <th className="px-3 py-2 font-semibold">Weight</th>
                              </tr>
                            </thead>
                            <tbody>
                              {wSets.map((s) => (
                                <tr key={s.id} className="border-b border-white/[0.03] last:border-0">
                                  <td className="px-3 py-2 text-ink-200">{s.exercise_name}</td>
                                  <td className="px-3 py-2"><span style={{ color: GROUP_COLORS[s.muscle_group] || "#98a2b6" }}>{s.muscle_group}</span></td>
                                  <td className="px-3 py-2 text-ink-400">{s.set_number}</td>
                                  <td className="px-3 py-2 text-ink-300">{s.reps ?? (s.duration_min ? `${s.duration_min} min` : "—")}</td>
                                  <td className="px-3 py-2 text-ink-300">{s.weight !== null ? `${s.weight} kg` : "—"}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === "library" && (
        <div className="mt-5">
          <Card>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-ink-200">Exercise library · {exercises.items.length}</h2>
                <p className="mt-0.5 text-[11px] text-ink-500">A seeded set of common exercises plus any custom ones you add.</p>
              </div>
              <div className="flex items-center gap-2">
                <Select value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)} className="w-auto py-2 text-xs">
                  <option value="all">All muscle groups</option>
                  {MUSCLE_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
                </Select>
                <Button size="sm" variant="secondary" icon={<Plus size={14} />} onClick={() => setExerciseModal(true)}>Custom exercise</Button>
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {groupedExercises.map(([group, list]) => (
                <div key={group} className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4" style={{ borderTop: `3px solid ${GROUP_COLORS[group] || "#7c6cff"}` }}>
                  <p className="mb-2.5 flex items-center justify-between text-sm font-semibold text-ink-100">
                    {group} <span className="text-[11px] font-medium text-ink-500">{list.length}</span>
                  </p>
                  <ul className="space-y-1.5">
                    {list.map((ex) => (
                      <li key={ex.id} className="group flex items-start justify-between gap-2 rounded-lg px-2 py-1.5 transition hover:bg-white/[0.03]">
                        <div className="min-w-0">
                          <p className="text-[13px] text-ink-200">{ex.name} {ex.is_custom && <span className="ml-1 text-[10px] font-semibold uppercase tracking-wider text-accent-bright">custom</span>}</p>
                          {(ex.equipment || ex.description) && <p className="mt-0.5 text-[11px] leading-relaxed text-ink-500">{[ex.equipment, ex.description].filter(Boolean).join(" · ")}</p>}
                        </div>
                        {ex.is_custom && (
                          <button onClick={() => setDeleteTarget({ type: "exercise", id: ex.id, label: ex.name })} className="rounded p-1 text-ink-500 opacity-0 transition hover:text-rose group-hover:opacity-100" aria-label="Delete custom exercise"><Trash2 size={12} /></button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {tab === "body" && (
        <div className="mt-5 grid gap-5 lg:grid-cols-[1.2fr_1fr]">
          <Card>
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-ink-200">Body metrics</h2>
                <p className="mt-0.5 text-[11px] text-ink-500">Weight, height and body fat over time.</p>
              </div>
              <Button size="sm" icon={<Plus size={14} />} onClick={() => { setMetricForm(emptyMetric()); setMetricModal(true); }}>Log metric</Button>
            </div>
            {metrics.items.length === 0 ? (
              <EmptyState icon={<Scale size={20} />} title="No body metrics yet" text="Log your weight (and optionally height and body fat) to see trends and BMI." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[460px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/[0.06] text-[10px] uppercase tracking-wider text-ink-500">
                      <th className="px-2 py-2 font-semibold">Date</th>
                      <th className="px-2 py-2 font-semibold">Weight</th>
                      <th className="px-2 py-2 font-semibold">Height</th>
                      <th className="px-2 py-2 font-semibold">Body fat</th>
                      <th className="px-2 py-2 font-semibold">Notes</th>
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {[...metrics.items].sort((a, b) => b.date.localeCompare(a.date)).map((m) => (
                      <tr key={m.id} className="group border-b border-white/[0.04] last:border-0">
                        <td className="px-2 py-2.5 text-ink-200">{formatDate(m.date)}</td>
                        <td className="px-2 py-2.5 text-ink-300">{m.weight_kg !== null ? `${m.weight_kg} kg` : "—"}</td>
                        <td className="px-2 py-2.5 text-ink-300">{m.height_cm !== null ? `${m.height_cm} cm` : "—"}</td>
                        <td className="px-2 py-2.5 text-ink-300">{m.body_fat !== null ? `${m.body_fat}%` : "—"}</td>
                        <td className="px-2 py-2.5 text-xs text-ink-500">{m.notes || "—"}</td>
                        <td className="px-2 py-2.5 text-right">
                          <button onClick={() => setDeleteTarget({ type: "metric", id: m.id, label: `metric from ${formatDate(m.date)}` })} className="rounded p-1 text-ink-500 opacity-0 transition hover:text-rose group-hover:opacity-100" aria-label="Delete metric"><Trash2 size={13} /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <Card>
            <h2 className="mb-3 text-sm font-semibold text-ink-200">Weight & body fat</h2>
            {weightSeries.length < 2 ? (
              <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-12 text-center text-xs text-ink-500">Add at least two measurements to see a chart.</p>
            ) : (
              <>
                <SeriesLine data={weightSeries} xKey="label" series={[{ key: "weight", name: "Weight (kg)", color: "#2dd4bf" }]} height={190} />
                {weightSeries.some((w) => w.body_fat !== null) && (
                  <div className="mt-3">
                    <SeriesLine data={weightSeries} xKey="label" series={[{ key: "body_fat", name: "Body fat (%)", color: "#ffb86b" }]} height={150} />
                  </div>
                )}
              </>
            )}
          </Card>
        </div>
      )}

      {tab === "goals" && (
        <div className="mt-5">
          <Card>
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-ink-200">Fitness goals · {goals.items.length}</h2>
                <p className="mt-0.5 text-[11px] text-ink-500">Strength targets, distance goals, workout counts — anything measurable.</p>
              </div>
              <Button size="sm" icon={<Plus size={14} />} onClick={() => openGoal()}>New goal</Button>
            </div>
            {goals.items.length === 0 ? (
              <EmptyState icon={<Target size={20} />} title="No fitness goals yet" text="Set a target like “100 workouts this year” or “run 200 km” and update it as you go." action={<Button size="sm" variant="secondary" icon={<Plus size={14} />} onClick={() => openGoal()}>Create a fitness goal</Button>} />
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {goals.items.map((goal) => {
                  const pct = goal.target > 0 ? Math.min(100, (goal.current / goal.target) * 100) : 0;
                  return (
                    <div key={goal.id} className="group rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-ink-50">{goal.title}</p>
                          <p className="mt-0.5 text-[11px] text-ink-500">{goal.metric}{goal.deadline ? ` · by ${formatDate(goal.deadline)}` : ""}</p>
                        </div>
                        <Badge tone={goal.status === "completed" ? "teal" : "accent"}>{goal.status}</Badge>
                      </div>
                      <div className="mt-3 flex items-baseline justify-between">
                        <span className="text-lg font-bold text-ink-50">{goal.current} <span className="text-xs font-medium text-ink-400">/ {goal.target} {goal.unit}</span></span>
                        <span className="text-xs font-semibold text-ink-300">{pct.toFixed(0)}%</span>
                      </div>
                      <ProgressBar value={pct} color={goal.status === "completed" ? "#2dd4bf" : "#7c6cff"} className="mt-2" />
                      <div className="mt-3 flex items-center gap-1.5">
                        <Button size="sm" variant="secondary" icon={<TrendingUp size={12} />} onClick={() => { setProgressTarget(goal); setProgressValue(String(goal.current)); }}>Update progress</Button>
                        <div className="flex-1" />
                        <button onClick={() => openGoal(goal)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Edit goal"><Pencil size={13} /></button>
                        <button onClick={() => setDeleteTarget({ type: "goal", id: goal.id, label: goal.title })} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose/10 hover:text-rose" aria-label="Delete goal"><Trash2 size={13} /></button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Workout modal */}
      <Modal
        open={workoutModal}
        onClose={() => setWorkoutModal(false)}
        title={editingWorkout ? "Edit workout" : "Log workout"}
        subtitle="Add exercises from your library as sets with reps and weight."
        size="xl"
        footer={
          <>
            <Button variant="ghost" onClick={() => setWorkoutModal(false)}>Cancel</Button>
            <Button type="submit" form="workout-form" loading={saving}>{editingWorkout ? "Save changes" : "Save workout"}</Button>
          </>
        }
      >
        <form id="workout-form" onSubmit={submitWorkout} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Date">
              <Input type="date" value={workoutForm.date} onChange={(e) => setWorkoutForm({ ...workoutForm, date: e.target.value })} required />
            </Field>
            <Field label="Workout name">
              <Input value={workoutForm.name} onChange={(e) => setWorkoutForm({ ...workoutForm, name: e.target.value })} placeholder="Push day" maxLength={160} />
            </Field>
            <Field label="Type">
              <Select value={workoutForm.kind} onChange={(e) => setWorkoutForm({ ...workoutForm, kind: e.target.value as Workout["kind"] })}>
                <option value="strength">Strength</option>
                <option value="run">Run / cardio</option>
                <option value="sport">Sport</option>
                <option value="other">Other</option>
              </Select>
            </Field>
            <Field label="Duration (min)">
              <Input type="number" min={0} max={1440} value={workoutForm.duration_min} onChange={(e) => setWorkoutForm({ ...workoutForm, duration_min: e.target.value })} />
            </Field>
          </div>
          {workoutForm.kind !== "strength" && (
            <Field label="Distance (km)" hint="Optional. Useful for runs, cycling and swimming.">
              <Input type="number" min={0} step="0.01" value={workoutForm.distance_km} onChange={(e) => setWorkoutForm({ ...workoutForm, distance_km: e.target.value })} placeholder="5.0" className="max-w-[180px]" />
            </Field>
          )}

          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="section-title">Exercise sets · {workoutForm.sets.length}</p>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  className="w-auto py-2 text-xs"
                  value=""
                  onChange={(e) => {
                    const ex = exercises.items.find((item) => String(item.id) === e.target.value);
                    if (ex) addSetRow(ex);
                  }}
                  aria-label="Add exercise from library"
                >
                  <option value="">+ Add from library…</option>
                  {MUSCLE_GROUPS.map((group) => {
                    const list = exercises.items.filter((ex) => ex.muscle_group === group);
                    if (list.length === 0) return null;
                    return (
                      <optgroup key={group} label={group}>
                        {list.map((ex) => <option key={ex.id} value={ex.id}>{ex.name}</option>)}
                      </optgroup>
                    );
                  })}
                </Select>
                <Button type="button" size="sm" variant="secondary" icon={<Plus size={13} />} onClick={() => addSetRow()}>Empty set</Button>
              </div>
            </div>
            {workoutForm.sets.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-5 text-center text-xs text-ink-500">
                No sets yet. For strength training, add exercises from the library. For runs and sports, sets are optional.
              </p>
            ) : (
              <div className="space-y-2">
                {workoutForm.sets.map((s, index) => (
                  <div key={s.key} className="grid grid-cols-[1fr_auto] gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] p-2.5 sm:grid-cols-[1.5fr_1fr_70px_70px_90px_36px] sm:items-center">
                    <div className="flex items-center gap-2">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/[0.06] text-[11px] font-bold text-ink-400">{index + 1}</span>
                      <Input
                        value={s.exercise_name}
                        onChange={(e) => {
                          const ex = exercises.items.find((item) => item.name.toLowerCase() === e.target.value.toLowerCase());
                          updateSetRow(s.key, { exercise_name: e.target.value, muscle_group: ex?.muscle_group ?? s.muscle_group });
                        }}
                        placeholder="Exercise name"
                        className="py-1.5 text-xs"
                        list="exercise-names"
                        maxLength={160}
                      />
                    </div>
                    <Select value={s.muscle_group} onChange={(e) => updateSetRow(s.key, { muscle_group: e.target.value })} className="py-1.5 text-xs" aria-label="Muscle group">
                      {MUSCLE_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
                    </Select>
                    <Input type="number" min={0} value={s.reps} onChange={(e) => updateSetRow(s.key, { reps: e.target.value })} placeholder="Reps" className="py-1.5 text-xs" aria-label="Reps" />
                    <Input type="number" min={0} step="0.5" value={s.weight} onChange={(e) => updateSetRow(s.key, { weight: e.target.value })} placeholder="kg" className="py-1.5 text-xs" aria-label="Weight in kg" />
                    <Input type="number" min={0} value={s.duration_min} onChange={(e) => updateSetRow(s.key, { duration_min: e.target.value })} placeholder="Min" className="py-1.5 text-xs" aria-label="Duration in minutes" />
                    <button type="button" onClick={() => setWorkoutForm((prev) => ({ ...prev, sets: prev.sets.filter((row) => row.key !== s.key) }))} className="justify-self-end rounded-lg p-1.5 text-ink-400 hover:bg-rose/10 hover:text-rose" aria-label="Remove set">
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <datalist id="exercise-names">
              {exercises.items.map((ex) => <option key={ex.id} value={ex.name} />)}
            </datalist>
          </div>

          <Field label="Notes">
            <Textarea value={workoutForm.notes} onChange={(e) => setWorkoutForm({ ...workoutForm, notes: e.target.value })} placeholder="How did it feel? Personal records, how to progress next time…" rows={2} />
          </Field>
        </form>
      </Modal>

      {/* Metric modal */}
      <Modal
        open={metricModal}
        onClose={() => setMetricModal(false)}
        title="Log body metric"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setMetricModal(false)}>Cancel</Button>
            <Button type="submit" form="metric-form" loading={saving}>Save metric</Button>
          </>
        }
      >
        <form id="metric-form" onSubmit={submitMetric} className="space-y-4">
          <Field label="Date">
            <Input type="date" value={metricForm.date} onChange={(e) => setMetricForm({ ...metricForm, date: e.target.value })} required />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Weight (kg)">
              <Input type="number" min="0" step="0.1" value={metricForm.weight_kg} onChange={(e) => setMetricForm({ ...metricForm, weight_kg: e.target.value })} placeholder="72.5" />
            </Field>
            <Field label="Height (cm)">
              <Input type="number" min="0" step="0.1" value={metricForm.height_cm} onChange={(e) => setMetricForm({ ...metricForm, height_cm: e.target.value })} placeholder="178" />
            </Field>
          </div>
          <Field label="Body fat (%)">
            <Input type="number" min="0" max="100" step="0.1" value={metricForm.body_fat} onChange={(e) => setMetricForm({ ...metricForm, body_fat: e.target.value })} placeholder="Optional" />
          </Field>
          <Field label="Notes">
            <Textarea value={metricForm.notes} onChange={(e) => setMetricForm({ ...metricForm, notes: e.target.value })} rows={2} placeholder="Morning measurement, after training…" />
          </Field>
        </form>
      </Modal>

      {/* Exercise modal */}
      <Modal
        open={exerciseModal}
        onClose={() => setExerciseModal(false)}
        title="Add custom exercise"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setExerciseModal(false)}>Cancel</Button>
            <Button type="submit" form="exercise-form" loading={saving}>Add exercise</Button>
          </>
        }
      >
        <form id="exercise-form" onSubmit={submitExercise} className="space-y-4">
          <Field label="Name">
            <Input value={exerciseForm.name} onChange={(e) => setExerciseForm({ ...exerciseForm, name: e.target.value })} placeholder="e.g. Bulgarian Split Squat" autoFocus maxLength={160} required />
          </Field>
          <Field label="Primary muscle group">
            <Select value={exerciseForm.muscle_group} onChange={(e) => setExerciseForm({ ...exerciseForm, muscle_group: e.target.value })}>
              {MUSCLE_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
            </Select>
          </Field>
          <Field label="Equipment">
            <Input value={exerciseForm.equipment} onChange={(e) => setExerciseForm({ ...exerciseForm, equipment: e.target.value })} placeholder="Dumbbells, bodyweight, machine…" maxLength={80} />
          </Field>
          <Field label="Description">
            <Textarea value={exerciseForm.description} onChange={(e) => setExerciseForm({ ...exerciseForm, description: e.target.value })} rows={2} placeholder="Optional technique notes" />
          </Field>
        </form>
      </Modal>

      {/* Goal modal */}
      <Modal
        open={goalModal}
        onClose={() => setGoalModal(false)}
        title={editingGoal ? "Edit fitness goal" : "New fitness goal"}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setGoalModal(false)}>Cancel</Button>
            <Button type="submit" form="fgoal-form" loading={saving}>{editingGoal ? "Save changes" : "Create goal"}</Button>
          </>
        }
      >
        <form id="fgoal-form" onSubmit={submitGoal} className="space-y-4">
          <Field label="Goal title">
            <Input value={goalForm.title} onChange={(e) => setGoalForm({ ...goalForm, title: e.target.value })} placeholder="e.g. Run 200 km this year" autoFocus maxLength={200} required />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Target">
              <Input type="number" min="0.01" step="0.01" value={goalForm.target} onChange={(e) => setGoalForm({ ...goalForm, target: e.target.value })} placeholder="100" required />
            </Field>
            <Field label="Current">
              <Input type="number" min="0" step="0.01" value={goalForm.current} onChange={(e) => setGoalForm({ ...goalForm, current: e.target.value })} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Unit">
              <Input value={goalForm.unit} onChange={(e) => setGoalForm({ ...goalForm, unit: e.target.value })} placeholder="workouts, km, kg…" maxLength={40} />
            </Field>
            <Field label="Metric">
              <Select value={goalForm.metric} onChange={(e) => setGoalForm({ ...goalForm, metric: e.target.value })}>
                <option value="workouts">Workout count</option>
                <option value="distance">Distance</option>
                <option value="weight">Weight lifted</option>
                <option value="duration">Active minutes</option>
                <option value="other">Other</option>
              </Select>
            </Field>
          </div>
          <Field label="Deadline">
            <Input type="date" value={goalForm.deadline} onChange={(e) => setGoalForm({ ...goalForm, deadline: e.target.value })} />
          </Field>
        </form>
      </Modal>

      {/* Progress modal */}
      <Modal
        open={Boolean(progressTarget)}
        onClose={() => setProgressTarget(null)}
        title={`Update progress · ${progressTarget?.title || ""}`}
        subtitle={progressTarget ? `Target: ${progressTarget.target} ${progressTarget.unit}` : undefined}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setProgressTarget(null)}>Cancel</Button>
            <Button type="submit" form="progress-form" loading={saving}>Save progress</Button>
          </>
        }
      >
        <form id="progress-form" onSubmit={logProgress} className="space-y-4">
          <Field label={`Current value (${progressTarget?.unit || "units"})`} hint="Reaching or passing the target marks the goal as completed.">
            <Input type="number" min="0" step="0.01" value={progressValue} onChange={(e) => setProgressValue(e.target.value)} autoFocus required />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this record?"
        message={
          deleteTarget?.type === "workout" ? (
            <>“{deleteTarget.label}” and all of its exercise sets will be permanently removed.</>
          ) : (
            <>“{deleteTarget?.label}” will be permanently removed.</>
          )
        }
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
