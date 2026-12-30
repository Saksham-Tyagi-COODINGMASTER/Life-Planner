
"""All generic resource routers, with small domain hooks."""
from __future__ import annotations

import calendar
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models, schemas
from ..crud import build_crud_router, stamp_completion
from ..services import google_calendar


def advance_date(base: datetime, recurrence: str) -> datetime:
    if recurrence == "daily":
        return base + timedelta(days=1)
    if recurrence == "weekdays":
        nxt = base + timedelta(days=1)
        while nxt.weekday() >= 5:
            nxt += timedelta(days=1)
        return nxt
    if recurrence == "weekly":
        return base + timedelta(days=7)
    if recurrence == "monthly":
        year = base.year + (1 if base.month == 12 else 0)
        month = 1 if base.month == 12 else base.month + 1
        day = min(base.day, calendar.monthrange(year, month)[1])
        return base.replace(year=year, month=month, day=day)
    return base


def _task_post_create(db: Session, obj: models.Task, _data: dict) -> None:
    if obj.completed and obj.completed_at is None:
        obj.completed_at = datetime.utcnow()


def _task_post_update(
    db: Session,
    obj: models.Task,
    changes: dict,
    old_values: dict,
) -> None:
    stamp_completion(obj, changes, "completed", "completed_at")
    was_completed = bool(old_values.get("completed", False))

    if obj.completed and not was_completed and obj.recurrence and obj.recurrence != "none":
        base = obj.due_date or datetime.utcnow()
        next_due = advance_date(base, obj.recurrence)

        duplicate = db.scalar(
            select(models.Task.id).where(
                models.Task.title == obj.title,
                models.Task.recurrence == obj.recurrence,
                models.Task.due_date == next_due,
                models.Task.completed.is_(False),
                models.Task.owner_id == obj.owner_id,
            )
        )

        if duplicate is None:
            db.add(
                models.Task(
                    title=obj.title,
                    notes=obj.notes,
                    priority=obj.priority,
                    category=obj.category,
                    due_date=next_due,
                    recurrence=obj.recurrence,
                    parent_id=obj.parent_id,
                    project_id=obj.project_id,
                    owner_id=obj.owner_id,
                    completed=False,
                )
            )


def _goal_post_update(
    db: Session,
    obj: models.Goal,
    changes: dict,
    old: dict,
) -> None:
    if "progress" in changes:
        if obj.progress == 100:
            obj.status = "completed"
        elif old.get("status") == "completed" and "status" not in changes:
            obj.status = "active"


def _focus_post_update(
    db: Session,
    obj: models.FocusSession,
    changes: dict,
    old: dict,
) -> None:
    if "status" in changes:
        obj.completed = obj.status == "completed"
    elif "completed" in changes:
        if obj.completed:
            obj.status = "completed"
        elif old.get("status") == "completed":
            obj.status = "interrupted"


def _milestone_done(attr: str):
    def hook(_db: Session, obj, changes: dict, _old: dict) -> None:
        stamp_completion(obj, changes, attr, "done_at")

    return hook


def _milestone_create(attr: str):
    def hook(_db: Session, obj, _data: dict) -> None:
        if getattr(obj, attr) and getattr(obj, "done_at") is None:
            setattr(obj, "done_at", datetime.utcnow())

    return hook


def _photo_feature(db: Session, obj: models.Photo) -> None:
    if obj.featured:
        db.query(models.Photo).filter(
            models.Photo.month == obj.month,
            models.Photo.id != obj.id,
            models.Photo.owner_id == obj.owner_id,
        ).update({"featured": False}, synchronize_session=False)


def _photo_post_create(db: Session, obj: models.Photo, _data: dict) -> None:
    _photo_feature(db, obj)


def _photo_post_update(
    db: Session,
    obj: models.Photo,
    _changes: dict,
    _old: dict,
) -> None:
    _photo_feature(db, obj)


def _budget_pre_delete(_db: Session, _obj) -> None:
    return None


# Google Calendar synchronization hooks

def _calendar_post_create(
    db: Session,
    obj: models.CalendarEvent,
    _data: dict,
) -> None:
    if not google_calendar.status(db, obj.owner_id)["connected"]:
        return

    obj.external_id = google_calendar.create_event(db, obj, obj.owner_id)


def _calendar_post_update(
    db: Session,
    obj: models.CalendarEvent,
    _changes: dict,
    _old: dict,
) -> None:
    if obj.external_id:
        google_calendar.update_event(db, obj, obj.owner_id)
    elif google_calendar.status(db, obj.owner_id)["connected"]:
        obj.external_id = google_calendar.create_event(db, obj, obj.owner_id)


def _calendar_pre_delete(
    db: Session,
    obj: models.CalendarEvent,
) -> None:
    if obj.external_id and google_calendar.status(db)["connected"]:
        google_calendar.delete_event(db, obj, obj.owner_id)


routers = [
    build_crud_router(
        path="/tasks",
        model=models.Task,
        create_schema=schemas.TaskCreate,
        update_schema=schemas.TaskUpdate,
        read_schema=schemas.TaskRead,
        tag="Daily Planner",
        order_by=lambda: [models.Task.completed.asc(), models.Task.id.desc()],
        post_create=_task_post_create,
        post_update=_task_post_update,
    ),
    build_crud_router(
        path="/daily-notes",
        model=models.DailyNote,
        create_schema=schemas.DailyNoteCreate,
        update_schema=schemas.DailyNoteUpdate,
        read_schema=schemas.DailyNoteRead,
        tag="Daily Planner",
        order_by=lambda: [models.DailyNote.date.desc()],
    ),
    build_crud_router(
        path="/goals",
        model=models.Goal,
        create_schema=schemas.GoalCreate,
        update_schema=schemas.GoalUpdate,
        read_schema=schemas.GoalRead,
        tag="Goals",
        order_by=lambda: [
            models.Goal.kind.asc(),
            models.Goal.period.desc(),
            models.Goal.id.asc(),
        ],
        post_update=_goal_post_update,
    ),
    build_crud_router(
        path="/milestones",
        model=models.Milestone,
        create_schema=schemas.MilestoneCreate,
        update_schema=schemas.MilestoneUpdate,
        read_schema=schemas.MilestoneRead,
        tag="Goals",
        post_create=_milestone_create("done"),
        post_update=_milestone_done("done"),
    ),
    build_crud_router(
        path="/reflections",
        model=models.Reflection,
        create_schema=schemas.ReflectionCreate,
        update_schema=schemas.ReflectionUpdate,
        read_schema=schemas.ReflectionRead,
        tag="Goals",
    ),
    build_crud_router(
        path="/achievements",
        model=models.Achievement,
        create_schema=schemas.AchievementCreate,
        update_schema=schemas.AchievementUpdate,
        read_schema=schemas.AchievementRead,
        tag="Achievements",
        order_by=lambda: [
            models.Achievement.date.desc().nulls_last(),
            models.Achievement.id.desc(),
        ],
    ),
    build_crud_router(
        path="/courses",
        model=models.Course,
        create_schema=schemas.CourseCreate,
        update_schema=schemas.CourseUpdate,
        read_schema=schemas.CourseRead,
        tag="Academics",
    ),
    build_crud_router(
        path="/assignments",
        model=models.Assignment,
        create_schema=schemas.AssignmentCreate,
        update_schema=schemas.AssignmentUpdate,
        read_schema=schemas.AssignmentRead,
        tag="Academics",
        order_by=lambda: [
            models.Assignment.due_date.asc().nulls_last(),
            models.Assignment.id.desc(),
        ],
    ),
    build_crud_router(
        path="/attendance",
        model=models.AttendanceRecord,
        create_schema=schemas.AttendanceRecordCreate,
        update_schema=schemas.AttendanceRecordUpdate,
        read_schema=schemas.AttendanceRecordRead,
        tag="Academics",
        order_by=lambda: [models.AttendanceRecord.date.desc()],
    ),
    build_crud_router(
        path="/study-sessions",
        model=models.StudySession,
        create_schema=schemas.StudySessionCreate,
        update_schema=schemas.StudySessionUpdate,
        read_schema=schemas.StudySessionRead,
        tag="Academics",
        order_by=lambda: [
            models.StudySession.date.desc(),
            models.StudySession.id.desc(),
        ],
    ),
    build_crud_router(
        path="/coding-profiles",
        model=models.CodingProfile,
        create_schema=schemas.CodingProfileCreate,
        update_schema=schemas.CodingProfileUpdate,
        read_schema=schemas.CodingProfileRead,
        tag="Coding Progress",
    ),
    build_crud_router(
        path="/coding-problems",
        model=models.CodingProblem,
        create_schema=schemas.CodingProblemCreate,
        update_schema=schemas.CodingProblemUpdate,
        read_schema=schemas.CodingProblemRead,
        tag="Coding Progress",
        order_by=lambda: [
            models.CodingProblem.date_solved.desc().nulls_last(),
            models.CodingProblem.id.desc(),
        ],
    ),
    build_crud_router(
        path="/coding-contests",
        model=models.CodingContest,
        create_schema=schemas.CodingContestCreate,
        update_schema=schemas.CodingContestUpdate,
        read_schema=schemas.CodingContestRead,
        tag="Coding Progress",
        order_by=lambda: [
            models.CodingContest.date.desc().nulls_last(),
            models.CodingContest.id.desc(),
        ],
    ),
    build_crud_router(
        path="/projects",
        model=models.Project,
        create_schema=schemas.ProjectCreate,
        update_schema=schemas.ProjectUpdate,
        read_schema=schemas.ProjectRead,
        tag="Projects",
        order_by=lambda: [
            models.Project.archived.asc(),
            models.Project.id.desc(),
        ],
    ),
    build_crud_router(
        path="/project-milestones",
        model=models.ProjectMilestone,
        create_schema=schemas.ProjectMilestoneCreate,
        update_schema=schemas.ProjectMilestoneUpdate,
        read_schema=schemas.ProjectMilestoneRead,
        tag="Projects",
        order_by=lambda: [
            models.ProjectMilestone.due_date.asc().nulls_last(),
            models.ProjectMilestone.id.asc(),
        ],
        post_create=_milestone_create("done"),
        post_update=_milestone_done("done"),
    ),
    build_crud_router(
        path="/competitions",
        model=models.Competition,
        create_schema=schemas.CompetitionCreate,
        update_schema=schemas.CompetitionUpdate,
        read_schema=schemas.CompetitionRead,
        tag="Competitions",
        order_by=lambda: [models.Competition.id.desc()],
    ),
    build_crud_router(
        path="/transactions",
        model=models.Transaction,
        create_schema=schemas.TransactionCreate,
        update_schema=schemas.TransactionUpdate,
        read_schema=schemas.TransactionRead,
        tag="Expenses",
        order_by=lambda: [
            models.Transaction.date.desc(),
            models.Transaction.id.desc(),
        ],
    ),
    build_crud_router(
        path="/budgets",
        model=models.Budget,
        create_schema=schemas.BudgetCreate,
        update_schema=schemas.BudgetUpdate,
        read_schema=schemas.BudgetRead,
        tag="Expenses",
        order_by=lambda: [
            models.Budget.month.desc(),
            models.Budget.category.asc(),
        ],
        pre_delete=_budget_pre_delete,
    ),
    build_crud_router(
        path="/savings-goals",
        model=models.SavingsGoal,
        create_schema=schemas.SavingsGoalCreate,
        update_schema=schemas.SavingsGoalUpdate,
        read_schema=schemas.SavingsGoalRead,
        tag="Expenses",
    ),
    build_crud_router(
        path="/exercises",
        model=models.Exercise,
        create_schema=schemas.ExerciseCreate,
        update_schema=schemas.ExerciseUpdate,
        read_schema=schemas.ExerciseRead,
        tag="Fitness",
        order_by=lambda: [
            models.Exercise.muscle_group.asc(),
            models.Exercise.name.asc(),
        ],
    ),
    build_crud_router(
        path="/workouts",
        model=models.Workout,
        create_schema=schemas.WorkoutCreate,
        update_schema=schemas.WorkoutUpdate,
        read_schema=schemas.WorkoutRead,
        tag="Fitness",
        order_by=lambda: [
            models.Workout.date.desc(),
            models.Workout.id.desc(),
        ],
    ),
    build_crud_router(
        path="/workout-sets",
        model=models.WorkoutSet,
        create_schema=schemas.WorkoutSetCreate,
        update_schema=schemas.WorkoutSetUpdate,
        read_schema=schemas.WorkoutSetRead,
        tag="Fitness",
        order_by=lambda: [
            models.WorkoutSet.set_number.asc(),
            models.WorkoutSet.id.asc(),
        ],
    ),
    build_crud_router(
        path="/body-metrics",
        model=models.BodyMetric,
        create_schema=schemas.BodyMetricCreate,
        update_schema=schemas.BodyMetricUpdate,
        read_schema=schemas.BodyMetricRead,
        tag="Fitness",
        order_by=lambda: [
            models.BodyMetric.date.asc(),
            models.BodyMetric.id.asc(),
        ],
    ),
    build_crud_router(
        path="/fitness-goals",
        model=models.FitnessGoal,
        create_schema=schemas.FitnessGoalCreate,
        update_schema=schemas.FitnessGoalUpdate,
        read_schema=schemas.FitnessGoalRead,
        tag="Fitness",
    ),
    build_crud_router(
        path="/focus-sessions",
        model=models.FocusSession,
        create_schema=schemas.FocusSessionCreate,
        update_schema=schemas.FocusSessionUpdate,
        read_schema=schemas.FocusSessionRead,
        tag="Focus Studio",
        order_by=lambda: [
            models.FocusSession.started_at.desc(),
            models.FocusSession.id.desc(),
        ],
        post_update=_focus_post_update,
    ),
    build_crud_router(
        path="/memories",
        model=models.Memory,
        create_schema=schemas.MemoryCreate,
        update_schema=schemas.MemoryUpdate,
        read_schema=schemas.MemoryRead,
        tag="World Memories",
        order_by=lambda: [
            models.Memory.date.desc().nulls_last(),
            models.Memory.id.desc(),
        ],
    ),
    build_crud_router(
        path="/photos",
        model=models.Photo,
        create_schema=schemas.PhotoCreate,
        update_schema=schemas.PhotoUpdate,
        read_schema=schemas.PhotoRead,
        tag="Photo of the Month",
        order_by=lambda: [
            models.Photo.month.desc(),
            models.Photo.id.desc(),
        ],
        post_create=_photo_post_create,
        post_update=_photo_post_update,
    ),
    build_crud_router(
        path="/calendar-events",
        model=models.CalendarEvent,
        create_schema=schemas.CalendarEventCreate,
        update_schema=schemas.CalendarEventUpdate,
        read_schema=schemas.CalendarEventRead,
        tag="Calendar",
        order_by=lambda: [models.CalendarEvent.start_at.asc()],
        post_create=_calendar_post_create,
        post_update=_calendar_post_update,
        pre_delete=_calendar_pre_delete,
    ),
    build_crud_router(
        path="/youtube-channels",
        model=models.YouTubeChannel,
        create_schema=schemas.YouTubeChannelCreate,
        update_schema=schemas.YouTubeChannelUpdate,
        read_schema=schemas.YouTubeChannelRead,
        tag="YouTube Studio",
    ),
    build_crud_router(
        path="/youtube-videos",
        model=models.YouTubeVideo,
        create_schema=schemas.YouTubeVideoCreate,
        update_schema=schemas.YouTubeVideoUpdate,
        read_schema=schemas.YouTubeVideoRead,
        tag="YouTube Studio",
        order_by=lambda: [
            models.YouTubeVideo.published_at.desc().nulls_last(),
            models.YouTubeVideo.id.desc(),
        ],
    ),
]
