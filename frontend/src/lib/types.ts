export interface MediaItem {
  id: number;
  filename: string;
  original_name: string;
  mime: string;
  size: number;
  sha256: string;
  created_at: string;
  url: string;
}

export interface Profile {
  id: number;
  name: string;
  photo_media_id: number | null;
  date_of_birth: string | null;
  country: string;
  timezone: string;
  bio: string;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceInfo {
  app: string;
  app_version: string;
  schema_version: number;
  profile_exists: boolean;
  profile_name: string | null;
  counts: Record<string, number>;
  backup_format: string;
  backup_version: number;
}

export interface SettingRow {
  key: string;
  value: unknown;
  updated_at: string | null;
}

export interface Task {
  id: number;
  title: string;
  notes: string;
  priority: "low" | "medium" | "high" | "urgent";
  category: string;
  due_date: string | null;
  reminder_at: string | null;
  recurrence: "none" | "daily" | "weekdays" | "weekly" | "monthly";
  parent_id: number | null;
  project_id: number | null;
  completed: boolean;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DailyNote {
  id: number;
  date: string;
  content: string;
  updated_at: string;
}

export interface Goal {
  id: number;
  kind: "monthly" | "yearly";
  period: string;
  title: string;
  description: string;
  progress: number;
  status: "active" | "completed" | "archived";
  created_at: string;
  updated_at: string;
}

export interface Milestone {
  id: number;
  goal_id: number;
  title: string;
  due_date: string | null;
  done: boolean;
  done_at: string | null;
  created_at: string;
}

export interface Reflection {
  id: number;
  kind: "monthly" | "yearly";
  period: string;
  content: string;
  wins: string;
  challenges: string;
  lessons: string;
  updated_at: string;
}

export interface Achievement {
  id: number;
  title: string;
  description: string;
  date: string | null;
  category: string;
  created_at: string;
}

export interface Course {
  id: number;
  name: string;
  code: string;
  semester: string;
  credits: number;
  instructor: string;
  color: string;
  created_at: string;
}

export interface Assignment {
  id: number;
  course_id: number;
  title: string;
  kind: "assignment" | "exam" | "quiz" | "project" | "other";
  due_date: string | null;
  status: "todo" | "in_progress" | "submitted" | "graded";
  grade: number | null;
  max_grade: number;
  weight: number;
  notes: string;
  created_at: string;
}

export interface AttendanceRecord {
  id: number;
  course_id: number;
  date: string;
  present: boolean;
  note: string;
}

export interface StudySession {
  id: number;
  course_id: number | null;
  date: string;
  minutes: number;
  topic: string;
  notes: string;
}

export interface CodingProfile {
  id: number;
  platform: "codeforces" | "leetcode";
  handle: string;
  auto_sync: boolean;
  last_sync: string | null;
  stats: Record<string, unknown> | null;
  note: string;
}

export interface CodingProblem {
  id: number;
  platform: string;
  title: string;
  difficulty: "Easy" | "Medium" | "Hard";
  topic: string;
  status: "todo" | "review" | "solved";
  link: string;
  date_solved: string | null;
  notes: string;
  external_id: string | null;
  created_at: string;
}

export interface CodingContest {
  id: number;
  platform: string;
  name: string;
  date: string | null;
  rank: number | null;
  solved: number | null;
  rating_change: number | null;
  link: string;
  notes: string;
  external_id: string | null;
  created_at: string;
}

export interface Project {
  id: number;
  name: string;
  description: string;
  tech: string[];
  status: "idea" | "active" | "paused" | "completed" | "archived";
  github_url: string;
  docs_url: string;
  start_date: string | null;
  end_date: string | null;
  archived: boolean;
  color: string;
  created_at: string;
  updated_at: string;
}

export interface ProjectMilestone {
  id: number;
  project_id: number;
  title: string;
  description: string;
  due_date: string | null;
  done: boolean;
  done_at: string | null;
  created_at: string;
}

export interface Competition {
  id: number;
  name: string;
  kind: string;
  organizer: string;
  registration_deadline: string | null;
  start_date: string | null;
  end_date: string | null;
  status: "planned" | "registered" | "in_progress" | "submitted" | "completed" | "cancelled";
  problem_statement: string;
  submission_url: string;
  result: string;
  award: string;
  team_members: string[];
  notes: string;
  link: string;
  created_at: string;
}

export interface Transaction {
  id: number;
  kind: "income" | "expense";
  amount: number;
  category: string;
  date: string;
  description: string;
  method: string;
  created_at: string;
}

export interface Budget {
  id: number;
  category: string;
  month: string;
  limit_amount: number;
  created_at: string;
}

export interface SavingsGoal {
  id: number;
  name: string;
  target_amount: number;
  saved_amount: number;
  deadline: string | null;
  notes: string;
  created_at: string;
}

export interface Exercise {
  id: number;
  name: string;
  muscle_group: string;
  equipment: string;
  description: string;
  is_custom: boolean;
  created_at: string;
}

export interface Workout {
  id: number;
  date: string;
  name: string;
  kind: "strength" | "run" | "sport" | "other";
  duration_min: number;
  distance_km: number | null;
  notes: string;
  created_at: string;
}

export interface WorkoutSet {
  id: number;
  workout_id: number;
  exercise_name: string;
  muscle_group: string;
  set_number: number;
  reps: number | null;
  weight: number | null;
  duration_min: number | null;
  created_at: string;
}

export interface BodyMetric {
  id: number;
  date: string;
  weight_kg: number | null;
  height_cm: number | null;
  body_fat: number | null;
  notes: string;
  created_at: string;
}

export interface FitnessGoal {
  id: number;
  title: string;
  metric: string;
  target: number;
  current: number;
  unit: string;
  deadline: string | null;
  status: "active" | "completed" | "archived";
  created_at: string;
}

export type FocusSessionStatus = "completed" | "interrupted" | "abandoned";

export interface FocusSession {
  id: number;
  mode: string;
  session_type: "focus" | "break";
  label: string;
  planned_min: number;
  actual_min: number;
  started_at: string;
  ended_at: string | null;
  completed: boolean;
  status: FocusSessionStatus;
  sound: string;
  task_id: number | null;
  subject: string;
  notes: string;
  tags: string[];
  created_at: string;
}

export interface Memory {
  id: number;
  title: string;
  description: string;
  date: string | null;
  place_name: string;
  country: string;
  lat: number | null;
  lng: number | null;
  media_ids: number[];
  created_at: string;
}

export interface Photo {
  id: number;
  title: string;
  caption: string;
  month: string;
  date: string | null;
  media_id: number;
  featured: boolean;
  created_at: string;
}

export interface CalendarEvent {
  id: number;
  title: string;
  description: string;
  start_at: string;
  end_at: string | null;
  all_day: boolean;
  location: string;
  category: string;
  source: string;
  external_id: string | null;
  created_at: string;
}

export interface YouTubeChannel {
  id: number;
  name: string;
  handle: string;
  channel_url: string;
  subscribers: number;
  total_videos: number;
  total_views: number;
  notes: string;
  last_sync: string | null;
  created_at: string;
}

export interface YouTubeVideo {
  id: number;
  channel_id: number;
  title: string;
  url: string;
  published_at: string | null;
  views: number;
  likes: number;
  comments: number;
  watch_hours: number | null;
  notes: string;
  external_id: string | null;
  created_at: string;
}

export interface DashboardData {
  today: string;
  now: string;
  month: string;
  profile: Profile | null;
  tasks: {
    today_total: number;
    today_done: number;
    done_today: number;
    overdue: number;
    open: number;
    today_list: Array<{ id: number; title: string; priority: string; category: string; due_date: string | null; completed: boolean; recurrence: Task["recurrence"] }>;
    productivity: Array<{ date: string; label: string; completed: number }>;
  };
  upcoming_deadlines: Array<{ type: string; id: number; title: string; date: string; meta: string; link: string }>;
  goals: {
    monthly: Array<DashboardGoal>;
    yearly: Array<DashboardGoal>;
    avg_progress: number;
    active: number;
    completed: number;
  };
  academics: {
    courses: number;
    avg_grade: number | null;
    graded_count: number;
    attendance_rate: number | null;
    study_minutes_week: number;
    upcoming: Array<{ id: number; title: string; kind: string; due_date: string | null; course: string }>;
  };
  coding: {
    solved_total: number;
    solved_week: number;
    streak: number;
    longest_streak: number;
    by_difficulty: Record<string, number>;
    top_topics: Array<[string, number]>;
    last_30_days: Array<{ date: string; solved: number }>;
    profiles: Array<{ platform: string; handle: string; stats: Record<string, unknown> | null; last_sync: string | null }>;
    ratings: Array<{ name: string; date: string | null; rating_change: number | null; rank: number | null }>;
  };
  finance: {
    month: string;
    income: number;
    expense: number;
    net: number;
    savings_rate: number | null;
    categories: Array<{ name: string; value: number }>;
    monthly_trend: Array<{ month: string; income: number; expense: number }>;
    budgets: Array<{ id: number; category: string; limit: number; spent: number }>;
    savings_goals: number;
    saved_total: number;
    savings_target_total: number;
  };
  fitness: {
    workouts_week: number;
    minutes_week: number;
    last_workout: string | null;
    weight_latest: number | null;
    weight_series: Array<{ date: string; weight: number | null }>;
    muscle_groups: Array<{ group: string; sets: number; volume: number }>;
    goals: Array<{ id: number; title: string; target: number; current: number; unit: string; status: string }>;
  };
  focus: { minutes_week: number; sessions_week: number; minutes_today: number; sessions_total: number };
  projects: { active: number; total: number; recent: DashboardProject[] };
  calendar: {
    upcoming: Array<{ id: number; title: string; start_at: string; end_at: string | null; all_day: boolean; category: string; source: string; location: string }>;
  };
  memories: {
    count: number;
    countries: number;
    photos: number;
    latest_photo: { id: number; title: string; month: string; caption: string; media_id: number } | null;
  };
}

export interface DashboardGoal {
  id: number;
  kind: string;
  period: string;
  title: string;
  description: string;
  progress: number;
  status: string;
  milestones_total: number;
  milestones_done: number;
}

export interface DashboardProject {
  id: number;
  name: string;
  description: string;
  tech: string[];
  status: string;
  color: string;
  github_url: string;
  milestones_total: number;
  milestones_done: number;
  progress: number;
  updated_at: string;
}

export interface BackupPreview {
  valid: boolean;
  format: string;
  version: number;
  app_version: string;
  exported_at: string;
  counts: Record<string, number>;
  total_records: number;
  media_files: number;
  media_bytes: number;
  profile: { name: string; country: string; date_of_birth: string | null; bio: string } | null;
  warnings: string[];
}

export interface BackupResult {
  mode: "merge" | "replace";
  added: Record<string, number>;
  skipped: Record<string, number>;
  media_files_written: number;
  safety_backup: string | null;
  warnings?: string[];
  message: string;
  preview: BackupPreview;
}

export interface SafetyBackup {
  name: string;
  size: number;
  created_at: string;
}
