"""Pydantic schemas for validation and serialization."""
from __future__ import annotations

from datetime import date as Date
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ------------------------------------------------------------------ media / profile
class MediaRead(ORMModel):
    id: int
    filename: str
    original_name: str
    mime: str
    size: int
    sha256: str
    created_at: datetime
    url: str = ""


class ProfileBase(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    photo_media_id: int | None = None
    date_of_birth: Date | None = None
    country: str = Field(default="", max_length=100)
    timezone: str = Field(default="UTC", max_length=80)
    bio: str = ""


class ProfileCreate(ProfileBase):
    pass


class ProfileUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    photo_media_id: int | None = None
    date_of_birth: Date | None = None
    country: str | None = Field(default=None, max_length=100)
    timezone: str | None = Field(default=None, max_length=80)
    bio: str | None = None


class ProfileRead(ORMModel):
    id: int
    name: str
    photo_media_id: int | None
    date_of_birth: Date | None
    country: str
    timezone: str
    bio: str
    created_at: datetime
    updated_at: datetime


# ------------------------------------------------------------------ tasks / notes
PRIORITIES = ("low", "medium", "high", "urgent")
RECURRENCES = ("none", "daily", "weekdays", "weekly", "monthly")


class TaskBase(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    notes: str = ""
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    category: str = Field(default="General", max_length=80)
    due_date: datetime | None = None
    reminder_at: datetime | None = None
    recurrence: Literal["none", "daily", "weekdays", "weekly", "monthly"] = "none"
    parent_id: int | None = None
    project_id: int | None = None


class TaskCreate(TaskBase):
    completed: bool = False


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    notes: str | None = None
    priority: Literal["low", "medium", "high", "urgent"] | None = None
    category: str | None = Field(default=None, max_length=80)
    due_date: datetime | None = None
    reminder_at: datetime | None = None
    recurrence: Literal["none", "daily", "weekdays", "weekly", "monthly"] | None = None
    parent_id: int | None = None
    project_id: int | None = None
    completed: bool | None = None


class TaskRead(ORMModel):
    id: int
    title: str
    notes: str
    priority: Literal["low", "medium", "high", "urgent"]
    category: str
    due_date: datetime | None
    reminder_at: datetime | None
    recurrence: Literal["none", "daily", "weekdays", "weekly", "monthly"]
    parent_id: int | None
    project_id: int | None
    completed: bool
    completed_at: datetime | None
    created_at: datetime
    updated_at: datetime


class DailyNoteBase(BaseModel):
    date: Date
    content: str = ""


class DailyNoteCreate(DailyNoteBase):
    pass


class DailyNoteUpdate(BaseModel):
    content: str | None = None


class DailyNoteRead(ORMModel):
    id: int
    date: Date
    content: str
    updated_at: datetime


# ------------------------------------------------------------------ goals
class GoalBase(BaseModel):
    kind: Literal["monthly", "yearly"]
    period: str = Field(min_length=4, max_length=7)
    title: str = Field(min_length=1, max_length=255)
    description: str = ""
    progress: int = Field(default=0, ge=0, le=100)
    status: Literal["active", "completed", "archived"] = "active"


class GoalCreate(GoalBase):
    pass


class GoalUpdate(BaseModel):
    kind: Literal["monthly", "yearly"] | None = None
    period: str | None = Field(default=None, min_length=4, max_length=7)
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    progress: int | None = Field(default=None, ge=0, le=100)
    status: Literal["active", "completed", "archived"] | None = None


class GoalRead(ORMModel):
    id: int
    kind: str
    period: str
    title: str
    description: str
    progress: int
    status: str
    created_at: datetime
    updated_at: datetime


class MilestoneBase(BaseModel):
    goal_id: int
    title: str = Field(min_length=1, max_length=255)
    due_date: Date | None = None


class MilestoneCreate(MilestoneBase):
    done: bool = False


class MilestoneUpdate(BaseModel):
    goal_id: int | None = None
    title: str | None = Field(default=None, min_length=1, max_length=255)
    due_date: Date | None = None
    done: bool | None = None


class MilestoneRead(ORMModel):
    id: int
    goal_id: int
    title: str
    due_date: Date | None
    done: bool
    done_at: datetime | None
    created_at: datetime


class ReflectionBase(BaseModel):
    kind: Literal["monthly", "yearly"]
    period: str = Field(min_length=4, max_length=7)
    content: str = ""
    wins: str = ""
    challenges: str = ""
    lessons: str = ""


class ReflectionCreate(ReflectionBase):
    pass


class ReflectionUpdate(BaseModel):
    content: str | None = None
    wins: str | None = None
    challenges: str | None = None
    lessons: str | None = None


class ReflectionRead(ORMModel):
    id: int
    kind: str
    period: str
    content: str
    wins: str
    challenges: str
    lessons: str
    updated_at: datetime


class AchievementBase(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str = ""
    date: Date | None = None
    category: str = Field(default="Personal", max_length=80)


class AchievementCreate(AchievementBase):
    pass


class AchievementUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    date: Date | None = None
    category: str | None = Field(default=None, max_length=80)


class AchievementRead(ORMModel):
    id: int
    title: str
    description: str
    date: Date | None
    category: str
    created_at: datetime


# ------------------------------------------------------------------ academics
class CourseBase(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    code: str = Field(default="", max_length=40)
    semester: str = Field(default="", max_length=60)
    credits: float = Field(default=3.0, ge=0, le=60)
    instructor: str = Field(default="", max_length=120)
    color: str = Field(default="#7c6cff", max_length=20)


class CourseCreate(CourseBase):
    pass


class CourseUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    code: str | None = None
    semester: str | None = None
    credits: float | None = Field(default=None, ge=0, le=60)
    instructor: str | None = None
    color: str | None = None


class CourseRead(ORMModel):
    id: int
    name: str
    code: str
    semester: str
    credits: float
    instructor: str
    color: str
    created_at: datetime


class AssignmentBase(BaseModel):
    course_id: int
    title: str = Field(min_length=1, max_length=255)
    kind: Literal["assignment", "exam", "quiz", "project", "other"] = "assignment"
    due_date: datetime | None = None
    status: Literal["todo", "in_progress", "submitted", "graded"] = "todo"
    grade: float | None = Field(default=None, ge=0)
    max_grade: float = Field(default=100.0, gt=0)
    weight: float = Field(default=1.0, ge=0)
    notes: str = ""


class AssignmentCreate(AssignmentBase):
    pass


class AssignmentUpdate(BaseModel):
    course_id: int | None = None
    title: str | None = Field(default=None, min_length=1, max_length=255)
    kind: Literal["assignment", "exam", "quiz", "project", "other"] | None = None
    due_date: datetime | None = None
    status: Literal["todo", "in_progress", "submitted", "graded"] | None = None
    grade: float | None = Field(default=None, ge=0)
    max_grade: float | None = Field(default=None, gt=0)
    weight: float | None = Field(default=None, ge=0)
    notes: str | None = None


class AssignmentRead(ORMModel):
    id: int
    course_id: int
    title: str
    kind: str
    due_date: datetime | None
    status: str
    grade: float | None
    max_grade: float
    weight: float
    notes: str
    created_at: datetime


class AttendanceRecordBase(BaseModel):
    course_id: int
    date: Date
    present: bool = True
    note: str = Field(default="", max_length=255)


class AttendanceRecordCreate(AttendanceRecordBase):
    pass


class AttendanceRecordUpdate(BaseModel):
    course_id: int | None = None
    date: Date | None = None
    present: bool | None = None
    note: str | None = None


class AttendanceRecordRead(ORMModel):
    id: int
    course_id: int
    date: Date
    present: bool
    note: str


class StudySessionBase(BaseModel):
    course_id: int | None = None
    date: Date
    minutes: int = Field(default=30, ge=1, le=1440)
    topic: str = ""
    notes: str = ""


class StudySessionCreate(StudySessionBase):
    pass


class StudySessionUpdate(BaseModel):
    course_id: int | None = None
    date: Date | None = None
    minutes: int | None = Field(default=None, ge=1, le=1440)
    topic: str | None = None
    notes: str | None = None


class StudySessionRead(ORMModel):
    id: int
    course_id: int | None
    date: Date
    minutes: int
    topic: str
    notes: str


# ------------------------------------------------------------------ coding
class CodingProfileBase(BaseModel):
    platform: Literal["codeforces", "leetcode"]
    handle: str = Field(default="", max_length=100)
    auto_sync: bool = False
    stats: dict[str, Any] | None = None
    note: str = ""


class CodingProfileCreate(CodingProfileBase):
    pass


class CodingProfileUpdate(BaseModel):
    handle: str | None = None
    auto_sync: bool | None = None
    stats: dict[str, Any] | None = None
    note: str | None = None


class CodingProfileRead(ORMModel):
    id: int
    platform: str
    handle: str
    auto_sync: bool
    last_sync: datetime | None
    stats: dict[str, Any] | None
    note: str


class CodingProblemBase(BaseModel):
    platform: str = Field(default="LeetCode", max_length=30)
    title: str = Field(min_length=1, max_length=255)
    difficulty: Literal["Easy", "Medium", "Hard"] = "Medium"
    topic: str = Field(default="General", max_length=80)
    status: Literal["todo", "review", "solved"] = "solved"
    link: str = ""
    date_solved: Date | None = None
    notes: str = ""


class CodingProblemCreate(CodingProblemBase):
    external_id: str | None = None


class CodingProblemUpdate(BaseModel):
    platform: str | None = None
    title: str | None = Field(default=None, min_length=1, max_length=255)
    difficulty: Literal["Easy", "Medium", "Hard"] | None = None
    topic: str | None = None
    status: Literal["todo", "review", "solved"] | None = None
    link: str | None = None
    date_solved: Date | None = None
    notes: str | None = None


class CodingProblemRead(ORMModel):
    id: int
    platform: str
    title: str
    difficulty: str
    topic: str
    status: str
    link: str
    date_solved: Date | None
    notes: str
    external_id: str | None
    created_at: datetime


class CodingContestBase(BaseModel):
    platform: str = Field(default="Codeforces", max_length=30)
    name: str = Field(min_length=1, max_length=255)
    date: datetime | None = None
    rank: int | None = Field(default=None, ge=0)
    solved: int | None = Field(default=None, ge=0)
    rating_change: int | None = None
    link: str = ""
    notes: str = ""


class CodingContestCreate(CodingContestBase):
    external_id: str | None = None


class CodingContestUpdate(BaseModel):
    platform: str | None = None
    name: str | None = Field(default=None, min_length=1, max_length=255)
    date: datetime | None = None
    rank: int | None = Field(default=None, ge=0)
    solved: int | None = Field(default=None, ge=0)
    rating_change: int | None = None
    link: str | None = None
    notes: str | None = None


class CodingContestRead(ORMModel):
    id: int
    platform: str
    name: str
    date: datetime | None
    rank: int | None
    solved: int | None
    rating_change: int | None
    link: str
    notes: str
    external_id: str | None
    created_at: datetime


# ------------------------------------------------------------------ projects
class ProjectBase(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str = ""
    tech: list[str] = Field(default_factory=list)
    status: Literal["idea", "active", "paused", "completed", "archived"] = "active"
    github_url: str = ""
    docs_url: str = ""
    start_date: Date | None = None
    end_date: Date | None = None
    archived: bool = False
    color: str = Field(default="#7c6cff", max_length=20)


class ProjectCreate(ProjectBase):
    pass


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = None
    tech: list[str] | None = None
    status: Literal["idea", "active", "paused", "completed", "archived"] | None = None
    github_url: str | None = None
    docs_url: str | None = None
    start_date: Date | None = None
    end_date: Date | None = None
    archived: bool | None = None
    color: str | None = None


class ProjectRead(ORMModel):
    id: int
    name: str
    description: str
    tech: list[str]
    status: str
    github_url: str
    docs_url: str
    start_date: Date | None
    end_date: Date | None
    archived: bool
    color: str
    created_at: datetime
    updated_at: datetime


class ProjectMilestoneBase(BaseModel):
    project_id: int
    title: str = Field(min_length=1, max_length=255)
    description: str = ""
    due_date: Date | None = None


class ProjectMilestoneCreate(ProjectMilestoneBase):
    done: bool = False


class ProjectMilestoneUpdate(BaseModel):
    project_id: int | None = None
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    due_date: Date | None = None
    done: bool | None = None


class ProjectMilestoneRead(ORMModel):
    id: int
    project_id: int
    title: str
    description: str
    due_date: Date | None
    done: bool
    done_at: datetime | None
    created_at: datetime


# ------------------------------------------------------------------ competitions
class CompetitionBase(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    kind: str = Field(default="Hackathon", max_length=60)
    organizer: str = Field(default="", max_length=160)
    registration_deadline: datetime | None = None
    start_date: Date | None = None
    end_date: Date | None = None
    status: Literal["planned", "registered", "in_progress", "submitted", "completed", "cancelled"] = "planned"
    problem_statement: str = ""
    submission_url: str = ""
    result: str = ""
    award: str = Field(default="", max_length=160)
    team_members: list[str] = Field(default_factory=list)
    notes: str = ""
    link: str = ""


class CompetitionCreate(CompetitionBase):
    pass


class CompetitionUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    kind: str | None = None
    organizer: str | None = None
    registration_deadline: datetime | None = None
    start_date: Date | None = None
    end_date: Date | None = None
    status: Literal["planned", "registered", "in_progress", "submitted", "completed", "cancelled"] | None = None
    problem_statement: str | None = None
    submission_url: str | None = None
    result: str | None = None
    award: str | None = None
    team_members: list[str] | None = None
    notes: str | None = None
    link: str | None = None


class CompetitionRead(ORMModel):
    id: int
    name: str
    kind: str
    organizer: str
    registration_deadline: datetime | None
    start_date: Date | None
    end_date: Date | None
    status: str
    problem_statement: str
    submission_url: str
    result: str
    award: str
    team_members: list[str]
    notes: str
    link: str
    created_at: datetime


# ------------------------------------------------------------------ finance
class TransactionBase(BaseModel):
    kind: Literal["income", "expense"]
    amount: float = Field(gt=0)
    category: str = Field(default="Other", max_length=80)
    date: Date
    description: str = Field(default="", max_length=255)
    method: str = Field(default="", max_length=60)


class TransactionCreate(TransactionBase):
    pass


class TransactionUpdate(BaseModel):
    kind: Literal["income", "expense"] | None = None
    amount: float | None = Field(default=None, gt=0)
    category: str | None = None
    date: Date | None = None
    description: str | None = None
    method: str | None = None


class TransactionRead(ORMModel):
    id: int
    kind: str
    amount: float
    category: str
    date: Date
    description: str
    method: str
    created_at: datetime


class BudgetBase(BaseModel):
    category: str = Field(min_length=1, max_length=80)
    month: str = Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    limit_amount: float = Field(gt=0)


class BudgetCreate(BudgetBase):
    pass


class BudgetUpdate(BaseModel):
    category: str | None = None
    month: str | None = Field(default=None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    limit_amount: float | None = Field(default=None, gt=0)


class BudgetRead(ORMModel):
    id: int
    category: str
    month: str
    limit_amount: float
    created_at: datetime


class SavingsGoalBase(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    target_amount: float = Field(gt=0)
    saved_amount: float = Field(default=0.0, ge=0)
    deadline: Date | None = None
    notes: str = ""


class SavingsGoalCreate(SavingsGoalBase):
    pass


class SavingsGoalUpdate(BaseModel):
    name: str | None = None
    target_amount: float | None = Field(default=None, gt=0)
    saved_amount: float | None = Field(default=None, ge=0)
    deadline: Date | None = None
    notes: str | None = None


class SavingsGoalRead(ORMModel):
    id: int
    name: str
    target_amount: float
    saved_amount: float
    deadline: Date | None
    notes: str
    created_at: datetime


# ------------------------------------------------------------------ fitness
class ExerciseBase(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    muscle_group: str = Field(min_length=1, max_length=60)
    equipment: str = Field(default="", max_length=80)
    description: str = ""


class ExerciseCreate(ExerciseBase):
    is_custom: bool = True


class ExerciseUpdate(BaseModel):
    name: str | None = None
    muscle_group: str | None = None
    equipment: str | None = None
    description: str | None = None


class ExerciseRead(ORMModel):
    id: int
    name: str
    muscle_group: str
    equipment: str
    description: str
    is_custom: bool
    created_at: datetime


class WorkoutBase(BaseModel):
    date: Date
    name: str = Field(default="Workout", max_length=160)
    kind: Literal["strength", "run", "sport", "other"] = "strength"
    duration_min: int = Field(default=45, ge=0, le=1440)
    distance_km: float | None = Field(default=None, ge=0)
    notes: str = ""


class WorkoutCreate(WorkoutBase):
    pass


class WorkoutUpdate(BaseModel):
    date: Date | None = None
    name: str | None = None
    kind: Literal["strength", "run", "sport", "other"] | None = None
    duration_min: int | None = Field(default=None, ge=0, le=1440)
    distance_km: float | None = Field(default=None, ge=0)
    notes: str | None = None


class WorkoutRead(ORMModel):
    id: int
    date: Date
    name: str
    kind: str
    duration_min: int
    distance_km: float | None
    notes: str
    created_at: datetime


class WorkoutSetBase(BaseModel):
    workout_id: int
    exercise_name: str = Field(min_length=1, max_length=160)
    muscle_group: str = Field(default="Full Body", max_length=60)
    set_number: int = Field(default=1, ge=1)
    reps: int | None = Field(default=None, ge=0, le=10000)
    weight: float | None = Field(default=None, ge=0, le=100000)
    duration_min: int | None = Field(default=None, ge=0, le=1440)


class WorkoutSetCreate(WorkoutSetBase):
    pass


class WorkoutSetUpdate(BaseModel):
    exercise_name: str | None = None
    muscle_group: str | None = None
    set_number: int | None = Field(default=None, ge=1)
    reps: int | None = Field(default=None, ge=0)
    weight: float | None = Field(default=None, ge=0)
    duration_min: int | None = Field(default=None, ge=0)


class WorkoutSetRead(ORMModel):
    id: int
    workout_id: int
    exercise_name: str
    muscle_group: str
    set_number: int
    reps: int | None
    weight: float | None
    duration_min: int | None
    created_at: datetime


class BodyMetricBase(BaseModel):
    date: Date
    weight_kg: float | None = Field(default=None, gt=0, le=1000)
    height_cm: float | None = Field(default=None, gt=0, le=400)
    body_fat: float | None = Field(default=None, ge=0, le=100)
    notes: str = ""


class BodyMetricCreate(BodyMetricBase):
    pass


class BodyMetricUpdate(BaseModel):
    date: Date | None = None
    weight_kg: float | None = Field(default=None, gt=0, le=1000)
    height_cm: float | None = Field(default=None, gt=0, le=400)
    body_fat: float | None = Field(default=None, ge=0, le=100)
    notes: str | None = None


class BodyMetricRead(ORMModel):
    id: int
    date: Date
    weight_kg: float | None
    height_cm: float | None
    body_fat: float | None
    notes: str
    created_at: datetime


class FitnessGoalBase(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    metric: str = Field(default="workouts", max_length=60)
    target: float = Field(gt=0)
    current: float = Field(default=0.0, ge=0)
    unit: str = Field(default="", max_length=40)
    deadline: Date | None = None
    status: Literal["active", "completed", "archived"] = "active"


class FitnessGoalCreate(FitnessGoalBase):
    pass


class FitnessGoalUpdate(BaseModel):
    title: str | None = None
    metric: str | None = None
    target: float | None = Field(default=None, gt=0)
    current: float | None = Field(default=None, ge=0)
    unit: str | None = None
    deadline: Date | None = None
    status: Literal["active", "completed", "archived"] | None = None


class FitnessGoalRead(ORMModel):
    id: int
    title: str
    metric: str
    target: float
    current: float
    unit: str
    deadline: Date | None
    status: str
    created_at: datetime


# ------------------------------------------------------------------ focus
FocusSessionType = Literal["focus", "break"]
FocusSessionStatus = Literal["completed", "interrupted", "abandoned"]


def _clean_focus_tags(value: list[str]) -> list[str]:
    cleaned: list[str] = []
    seen: set[str] = set()
    for raw in value:
        tag = str(raw).strip()[:30]
        key = tag.lower()
        if tag and key not in seen:
            seen.add(key)
            cleaned.append(tag)
        if len(cleaned) >= 12:
            break
    return cleaned


class FocusSessionBase(BaseModel):
    mode: str = Field(default="pomodoro", max_length=30)
    session_type: FocusSessionType = "focus"
    label: str = Field(default="Focus", max_length=160)
    planned_min: int = Field(default=25, ge=0, le=600)
    actual_min: float = Field(default=0.0, ge=0, le=1440)
    started_at: datetime
    ended_at: datetime | None = None
    # `status` is the source of truth; `completed` is kept in sync for older clients.
    status: FocusSessionStatus = "completed"
    completed: bool | None = None
    sound: str = Field(default="chime", max_length=40)
    task_id: int | None = None
    subject: str = Field(default="", max_length=120)
    notes: str = Field(default="", max_length=8000)
    tags: list[str] = Field(default_factory=list)

    @field_validator("tags")
    @classmethod
    def _validate_tags(cls, value: list[str]) -> list[str]:
        return _clean_focus_tags(value)

    @model_validator(mode="after")
    def _sync_status(self):
        if self.completed is not None:
            if self.status == "completed" and not self.completed:
                self.status = "interrupted"
            elif self.status == "completed" and self.completed:
                pass
        self.completed = self.status == "completed"
        return self


class FocusSessionCreate(FocusSessionBase):
    pass


class FocusSessionUpdate(BaseModel):
    label: str | None = Field(default=None, max_length=160)
    session_type: FocusSessionType | None = None
    actual_min: float | None = Field(default=None, ge=0, le=1440)
    ended_at: datetime | None = None
    status: FocusSessionStatus | None = None
    completed: bool | None = None
    subject: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=8000)
    task_id: int | None = None
    tags: list[str] | None = None

    @field_validator("tags")
    @classmethod
    def _validate_tags(cls, value: list[str] | None) -> list[str] | None:
        return None if value is None else _clean_focus_tags(value)

    @model_validator(mode="after")
    def _sync_partial_status(self):
        fields = self.model_fields_set
        if "status" in fields and "completed" not in fields:
            if self.status is not None:
                self.completed = self.status == "completed"
        elif "completed" in fields and "status" not in fields and self.completed is not None:
            self.status = "completed" if self.completed else "interrupted"
        elif "status" in fields and "completed" in fields and self.status is not None:
            self.completed = self.status == "completed"
        return self


class FocusSessionRead(ORMModel):
    id: int
    mode: str
    session_type: str = "focus"
    label: str
    planned_min: int
    actual_min: float
    started_at: datetime
    ended_at: datetime | None
    completed: bool
    status: str = "completed"
    sound: str
    task_id: int | None = None
    subject: str = ""
    notes: str = ""
    tags: list[str] = Field(default_factory=list)
    created_at: datetime

    @field_validator("tags", mode="before")
    @classmethod
    def _default_tags(cls, value):
        return [] if value is None else value

    @model_validator(mode="after")
    def _backfill_status(self):
        # Backups made before schema v3 have no `status`; derive it from `completed`.
        if self.status == "completed" and not self.completed:
            self.status = "interrupted"
        self.completed = self.status == "completed"
        return self


# ------------------------------------------------------------------ memories
class MemoryBase(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = ""
    date: Date | None = None
    place_name: str = Field(default="", max_length=160)
    country: str = Field(default="", max_length=100)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    media_ids: list[int] = Field(default_factory=list)


class MemoryCreate(MemoryBase):
    pass


class MemoryUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = None
    date: Date | None = None
    place_name: str | None = None
    country: str | None = None
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    media_ids: list[int] | None = None


class MemoryRead(ORMModel):
    id: int
    title: str
    description: str
    date: Date | None
    place_name: str
    country: str
    lat: float | None
    lng: float | None
    media_ids: list[int]
    created_at: datetime


class PhotoBase(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    caption: str = ""
    month: str = Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    date: Date | None = None
    media_id: int
    featured: bool = True


class PhotoCreate(PhotoBase):
    pass


class PhotoUpdate(BaseModel):
    title: str | None = None
    caption: str | None = None
    month: str | None = Field(default=None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    date: Date | None = None
    media_id: int | None = None
    featured: bool | None = None


class PhotoRead(ORMModel):
    id: int
    title: str
    caption: str
    month: str = Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    date: Date | None
    media_id: int
    featured: bool
    created_at: datetime


# ------------------------------------------------------------------ calendar / youtube
class CalendarEventBase(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str = ""
    start_at: datetime
    end_at: datetime | None = None
    all_day: bool = False
    location: str = Field(default="", max_length=200)
    category: str = Field(default="Personal", max_length=60)


class CalendarEventCreate(CalendarEventBase):
    pass


class CalendarEventUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    start_at: datetime | None = None
    end_at: datetime | None = None
    all_day: bool | None = None
    location: str | None = None
    category: str | None = None


class CalendarEventRead(ORMModel):
    id: int
    title: str
    description: str
    start_at: datetime
    end_at: datetime | None
    all_day: bool
    location: str
    category: str
    source: str
    external_id: str | None
    created_at: datetime


class YouTubeChannelBase(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    handle: str = Field(default="", max_length=120)
    channel_url: str = ""
    subscribers: int = Field(default=0, ge=0)
    total_videos: int = Field(default=0, ge=0)
    total_views: int = Field(default=0, ge=0)
    notes: str = ""


class YouTubeChannelCreate(YouTubeChannelBase):
    pass


class YouTubeChannelUpdate(BaseModel):
    name: str | None = None
    handle: str | None = None
    channel_url: str | None = None
    subscribers: int | None = Field(default=None, ge=0)
    total_videos: int | None = Field(default=None, ge=0)
    total_views: int | None = Field(default=None, ge=0)
    notes: str | None = None


class YouTubeChannelRead(ORMModel):
    id: int
    name: str
    handle: str
    channel_url: str
    subscribers: int
    total_videos: int
    total_views: int
    notes: str
    last_sync: datetime | None
    created_at: datetime


class YouTubeVideoBase(BaseModel):
    channel_id: int
    title: str = Field(min_length=1, max_length=300)
    url: str = ""
    published_at: Date | None = None
    views: int = Field(default=0, ge=0)
    likes: int = Field(default=0, ge=0)
    comments: int = Field(default=0, ge=0)
    watch_hours: float | None = Field(default=None, ge=0)
    notes: str = ""


class YouTubeVideoCreate(YouTubeVideoBase):
    external_id: str | None = None


class YouTubeVideoUpdate(BaseModel):
    channel_id: int | None = None
    title: str | None = None
    url: str | None = None
    published_at: Date | None = None
    views: int | None = Field(default=None, ge=0)
    likes: int | None = Field(default=None, ge=0)
    comments: int | None = Field(default=None, ge=0)
    watch_hours: float | None = Field(default=None, ge=0)
    notes: str | None = None


class YouTubeVideoRead(ORMModel):
    id: int
    channel_id: int
    title: str
    url: str
    published_at: Date | None
    views: int
    likes: int
    comments: int
    watch_hours: float | None
    notes: str
    external_id: str | None
    created_at: datetime


# ------------------------------------------------------------------ settings
class SettingWrite(BaseModel):
    value: Any = None


class SettingRead(BaseModel):
    key: str
    value: Any = None
    updated_at: datetime | None = None


class Message(BaseModel):
    message: str


def validate_color(value: str | None) -> str | None:
    if value is None:
        return value
    if len(value) > 7 or not value.startswith("#"):
        raise ValueError("Color must be a hex value like #7c6cff")
    try:
        int(value[1:], 16)
    except ValueError as exc:
        raise ValueError("Color must be a hex value like #7c6cff") from exc
    return value
