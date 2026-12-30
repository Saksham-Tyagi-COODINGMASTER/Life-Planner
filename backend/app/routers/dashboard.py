"""Dashboard aggregate computed from real stored records only."""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date, datetime, time, timedelta
from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models
from ..database import get_db
from ..cloud_auth import CloudUser, get_tenant_owner
from ..schemas import ProfileRead

router = APIRouter(tags=["Dashboard"])

TOPIC_LIMIT = 8


def _owned(statement, model, owner: CloudUser | None):
    if not hasattr(model, "owner_id"):
        return statement
    return statement.where(model.owner_id == owner.id) if owner else statement.where(model.owner_id.is_(None))


def _profile_for(db: Session, owner: CloudUser | None):
    if owner is None:
        return db.get(models.Profile, 1)
    return db.scalar(select(models.CloudProfile).where(models.CloudProfile.owner_id == owner.id))


def _iso(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return value


def _compute_streak(days: set[date], today: date) -> tuple[int, int]:
    """Return (current streak ending today/yesterday, longest streak)."""
    current = 0
    cursor = today
    if cursor not in days and (cursor - timedelta(days=1)) in days:
        cursor -= timedelta(days=1)
    while cursor in days:
        current += 1
        cursor -= timedelta(days=1)
    longest = 0
    run = 0
    previous: date | None = None
    for day in sorted(days):
        if previous is not None and (day - previous).days == 1:
            run += 1
        else:
            run = 1
        longest = max(longest, run)
        previous = day
    return current, longest


@router.get("/dashboard")
def get_dashboard(db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    today = date.today()
    now = datetime.now()
    week_start_date = today - timedelta(days=today.weekday())
    month = today.strftime("%Y-%m")
    year = str(today.year)

    profile = _profile_for(db, owner)

    # ---------------- tasks
    tasks = db.scalars(_owned(select(models.Task), models.Task, owner)).all()
    tasks_today = [t for t in tasks if t.due_date and t.due_date.date() == today and t.parent_id is None]
    done_today = [t for t in tasks if t.completed and t.completed_at and t.completed_at.date() == today and t.parent_id is None]
    overdue = [t for t in tasks if not t.completed and t.due_date and t.due_date < now and t.parent_id is None]
    upcoming_tasks = sorted(
        [t for t in tasks if not t.completed and t.due_date and t.due_date >= now],
        key=lambda t: t.due_date,
    )
    productivity = []
    for offset in range(6, -1, -1):
        day = today - timedelta(days=offset)
        count = sum(
            1 for t in tasks if t.completed and t.completed_at and t.completed_at.date() == day and t.parent_id is None
        )
        productivity.append({"date": day.isoformat(), "label": day.strftime("%a"), "completed": count})

    # ---------------- goals + milestones
    goals = db.scalars(_owned(select(models.Goal), models.Goal, owner)).all()
    milestones = db.scalars(_owned(select(models.Milestone), models.Milestone, owner)).all()
    milestones_by_goal: dict[int, list[models.Milestone]] = defaultdict(list)
    for m in milestones:
        milestones_by_goal[m.goal_id].append(m)

    def goal_dict(g: models.Goal) -> dict[str, Any]:
        ms = milestones_by_goal.get(g.id, [])
        return {
            "id": g.id,
            "kind": g.kind,
            "period": g.period,
            "title": g.title,
            "description": g.description,
            "progress": g.progress,
            "status": g.status,
            "milestones_total": len(ms),
            "milestones_done": sum(1 for m in ms if m.done),
        }

    monthly_goals = [goal_dict(g) for g in goals if g.kind == "monthly" and g.period == month and g.status != "archived"]
    yearly_goals = [goal_dict(g) for g in goals if g.kind == "yearly" and g.period == year and g.status != "archived"]
    active_goal_progress = [g["progress"] for g in monthly_goals + yearly_goals if g["status"] == "active"]

    # ---------------- academics
    courses = db.scalars(_owned(select(models.Course), models.Course, owner)).all()
    course_by_id = {c.id: c for c in courses}
    assignments = db.scalars(_owned(select(models.Assignment), models.Assignment, owner)).all()
    graded = [a for a in assignments if a.grade is not None and a.max_grade]
    weighted_total = sum(a.weight for a in graded)
    avg_grade = (
        round(sum((a.grade / a.max_grade) * a.weight for a in graded) / weighted_total * 100, 2)
        if weighted_total > 0
        else None
    )
    attendance = db.scalars(_owned(select(models.AttendanceRecord), models.AttendanceRecord, owner)).all()
    attendance_rate = (
        round(sum(1 for a in attendance if a.present) / len(attendance) * 100, 1) if attendance else None
    )
    study_sessions = db.scalars(_owned(select(models.StudySession), models.StudySession, owner)).all()
    study_minutes_week = sum(s.minutes for s in study_sessions if s.date >= week_start_date)
    upcoming_academics = sorted(
        [a for a in assignments if a.due_date and a.due_date >= now and a.status in ("todo", "in_progress")],
        key=lambda a: a.due_date,
    )

    # ---------------- coding
    problems = db.scalars(_owned(select(models.CodingProblem), models.CodingProblem, owner)).all()
    solved = [p for p in problems if p.status == "solved"]
    by_difficulty = Counter(p.difficulty for p in solved)
    by_topic = Counter(p.topic or "General" for p in solved)
    solved_days = {p.date_solved for p in solved if p.date_solved}
    current_streak, longest_streak = _compute_streak(solved_days, today)
    coding_last_30 = []
    for offset in range(29, -1, -1):
        day = today - timedelta(days=offset)
        coding_last_30.append(
            {"date": day.isoformat(), "solved": sum(1 for p in solved if p.date_solved == day)}
        )
    solved_week = sum(1 for p in solved if p.date_solved and p.date_solved >= week_start_date)
    contests = sorted(
        db.scalars(_owned(select(models.CodingContest), models.CodingContest, owner)).all(),
        key=lambda c: (c.date or datetime.min),
    )
    coding_profiles = db.scalars(_owned(select(models.CodingProfile), models.CodingProfile, owner)).all()

    # ---------------- finance
    transactions = db.scalars(_owned(select(models.Transaction), models.Transaction, owner)).all()
    month_tx = [t for t in transactions if t.date.strftime("%Y-%m") == month]
    income = round(sum(t.amount for t in month_tx if t.kind == "income"), 2)
    expense = round(sum(t.amount for t in month_tx if t.kind == "expense"), 2)
    expense_categories = Counter()
    for t in month_tx:
        if t.kind == "expense":
            expense_categories[t.category] += t.amount
    monthly_trend = []
    cursor = today.replace(day=1)
    months: list[date] = []
    for _ in range(6):
        months.append(cursor)
        cursor = (cursor - timedelta(days=1)).replace(day=1)
    for m in reversed(months):
        key = m.strftime("%Y-%m")
        rows = [t for t in transactions if t.date.strftime("%Y-%m") == key]
        monthly_trend.append(
            {
                "month": key,
                "income": round(sum(t.amount for t in rows if t.kind == "income"), 2),
                "expense": round(sum(t.amount for t in rows if t.kind == "expense"), 2),
            }
        )
    budgets = db.scalars(_owned(select(models.Budget), models.Budget, owner).where(models.Budget.month == month)).all()
    savings = db.scalars(_owned(select(models.SavingsGoal), models.SavingsGoal, owner)).all()

    # ---------------- fitness
    workouts = db.scalars(_owned(select(models.Workout), models.Workout, owner)).all()
    week_workouts = [w for w in workouts if w.date >= week_start_date]
    workout_sets = db.scalars(_owned(select(models.WorkoutSet), models.WorkoutSet, owner)).all()
    workout_by_id = {w.id: w for w in workouts}
    muscle_sets: Counter = Counter()
    muscle_volume: Counter = Counter()
    for s in workout_sets:
        w = workout_by_id.get(s.workout_id)
        if w and w.date >= today - timedelta(days=29):
            muscle_sets[s.muscle_group] += 1
            muscle_volume[s.muscle_group] += (s.weight or 0) * (s.reps or 0)
    metrics = db.scalars(_owned(select(models.BodyMetric), models.BodyMetric, owner)).all()
    metrics_sorted = sorted(metrics, key=lambda m: (m.date, m.id))
    fitness_goals = db.scalars(_owned(select(models.FitnessGoal), models.FitnessGoal, owner)).all()

    # ---------------- focus
    # Focus analytics count focus blocks only; breaks are stored separately.
    focus_sessions = [
        f for f in db.scalars(_owned(select(models.FocusSession), models.FocusSession, owner)).all() if f.session_type == "focus"
    ]
    week_start_dt = datetime.combine(week_start_date, time.min)
    focus_week = [f for f in focus_sessions if f.started_at >= week_start_dt]
    focus_today = [f for f in focus_sessions if f.started_at.date() == today]

    # ---------------- projects
    projects = db.scalars(_owned(select(models.Project), models.Project, owner)).all()
    project_ms = db.scalars(_owned(select(models.ProjectMilestone), models.ProjectMilestone, owner)).all()
    pms_by_project: dict[int, list[models.ProjectMilestone]] = defaultdict(list)
    for m in project_ms:
        pms_by_project[m.project_id].append(m)
    project_cards = []
    for p in sorted([p for p in projects if not p.archived], key=lambda p: p.updated_at, reverse=True)[:4]:
        ms = pms_by_project.get(p.id, [])
        done = sum(1 for m in ms if m.done)
        project_cards.append(
            {
                "id": p.id,
                "name": p.name,
                "description": p.description,
                "tech": p.tech,
                "status": p.status,
                "color": p.color,
                "github_url": p.github_url,
                "milestones_total": len(ms),
                "milestones_done": done,
                "progress": round(done / len(ms) * 100) if ms else (100 if p.status == "completed" else 0),
                "updated_at": p.updated_at.isoformat(),
            }
        )

    # ---------------- calendar
    events = db.scalars(_owned(select(models.CalendarEvent), models.CalendarEvent, owner)).all()
    horizon = now + timedelta(days=14)
    upcoming_events = sorted(
        [e for e in events if e.start_at >= now - timedelta(hours=12) and e.start_at <= horizon],
        key=lambda e: e.start_at,
    )

    # ---------------- photos / memories
    photos = db.scalars(_owned(select(models.Photo), models.Photo, owner)).all()
    latest_photo = sorted(
        [p for p in photos if p.featured], key=lambda p: p.month, reverse=True
    )
    memories = db.scalars(_owned(select(models.Memory), models.Memory, owner)).all()

    # ---------------- upcoming deadlines
    upcoming: list[dict[str, Any]] = []
    for t in upcoming_tasks:
        upcoming.append(
            {
                "type": "task",
                "id": t.id,
                "title": t.title,
                "date": t.due_date.isoformat(),
                "meta": f"{t.category} · {t.priority} priority",
                "link": "/app/daily",
            }
        )
    for a in upcoming_academics:
        course = course_by_id.get(a.course_id)
        upcoming.append(
            {
                "type": "academic",
                "id": a.id,
                "title": a.title,
                "date": a.due_date.isoformat(),
                "meta": f"{course.name if course else 'Course'} · {a.kind}",
                "link": "/app/academics",
            }
        )
    goal_by_id = {g.id: g for g in goals}
    for m in milestones:
        g = goal_by_id.get(m.goal_id)
        if g and not m.done and m.due_date and m.due_date >= today:
            upcoming.append(
                {
                    "type": "milestone",
                    "id": m.id,
                    "title": m.title,
                    "date": datetime.combine(m.due_date, time.min).isoformat(),
                    "meta": f"{g.kind.title()} goal · {g.title}",
                    "link": "/app/monthly" if g.kind == "monthly" else "/app/yearly",
                }
            )
    project_by_id = {p.id: p for p in projects}
    for m in project_ms:
        p = project_by_id.get(m.project_id)
        if p and not m.done and m.due_date and m.due_date >= today:
            upcoming.append(
                {
                    "type": "project",
                    "id": m.id,
                    "title": m.title,
                    "date": datetime.combine(m.due_date, time.min).isoformat(),
                    "meta": f"Project · {p.name}",
                    "link": "/app/projects",
                }
            )
    for c in db.scalars(_owned(select(models.Competition), models.Competition, owner)).all():
        if c.registration_deadline and c.registration_deadline >= now and c.status in ("planned", "registered"):
            upcoming.append(
                {
                    "type": "competition",
                    "id": c.id,
                    "title": f"Register: {c.name}",
                    "date": c.registration_deadline.isoformat(),
                    "meta": f"{c.kind} · registration deadline",
                    "link": "/app/competitions",
                }
            )
    upcoming.sort(key=lambda item: item["date"])
    upcoming = upcoming[:12]

    active_projects_count = sum(1 for p in projects if not p.archived and p.status == "active")

    return {
        "today": today.isoformat(),
        "now": now.isoformat(),
        "month": month,
        "profile": ProfileRead.model_validate(profile).model_dump(mode="json") if profile else None,
        "tasks": {
            "today_total": len(tasks_today),
            "today_done": sum(1 for t in tasks_today if t.completed),
            "done_today": len(done_today),
            "overdue": len(overdue),
            "open": sum(1 for t in tasks if not t.completed and t.parent_id is None),
            "today_list": [
                {
                    "id": t.id,
                    "title": t.title,
                    "priority": t.priority,
                    "category": t.category,
                    "due_date": _iso(t.due_date),
                    "completed": t.completed,
                    "recurrence": t.recurrence,
                }
                for t in tasks_today
            ],
            "productivity": productivity,
        },
        "upcoming_deadlines": upcoming,
        "goals": {
            "monthly": monthly_goals,
            "yearly": yearly_goals,
            "avg_progress": round(sum(active_goal_progress) / len(active_goal_progress)) if active_goal_progress else 0,
            "active": sum(1 for g in goals if g.status == "active"),
            "completed": sum(1 for g in goals if g.status == "completed"),
        },
        "academics": {
            "courses": len(courses),
            "avg_grade": avg_grade,
            "graded_count": len(graded),
            "attendance_rate": attendance_rate,
            "study_minutes_week": study_minutes_week,
            "upcoming": [
                {
                    "id": a.id,
                    "title": a.title,
                    "kind": a.kind,
                    "due_date": _iso(a.due_date),
                    "course": course_by_id[a.course_id].name if a.course_id in course_by_id else "Course",
                }
                for a in upcoming_academics[:4]
            ],
        },
        "coding": {
            "solved_total": len(solved),
            "solved_week": solved_week,
            "streak": current_streak,
            "longest_streak": longest_streak,
            "by_difficulty": {k: by_difficulty.get(k, 0) for k in ("Easy", "Medium", "Hard")},
            "top_topics": by_topic.most_common(TOPIC_LIMIT),
            "last_30_days": coding_last_30,
            "profiles": [
                {"platform": p.platform, "handle": p.handle, "stats": p.stats, "last_sync": _iso(p.last_sync)}
                for p in coding_profiles
            ],
            "ratings": [
                {
                    "name": c.name,
                    "date": _iso(c.date),
                    "rating_change": c.rating_change,
                    "rank": c.rank,
                }
                for c in contests
                if c.platform == "Codeforces"
            ][-20:],
        },
        "finance": {
            "month": month,
            "income": income,
            "expense": expense,
            "net": round(income - expense, 2),
            "savings_rate": round((income - expense) / income * 100, 1) if income > 0 else None,
            "categories": [{"name": k, "value": round(v, 2)} for k, v in expense_categories.most_common()],
            "monthly_trend": monthly_trend,
            "budgets": [
                {
                    "id": b.id,
                    "category": b.category,
                    "limit": b.limit_amount,
                    "spent": round(expense_categories.get(b.category, 0), 2),
                }
                for b in budgets
            ],
            "savings_goals": len(savings),
            "saved_total": round(sum(s.saved_amount for s in savings), 2),
            "savings_target_total": round(sum(s.target_amount for s in savings), 2),
        },
        "fitness": {
            "workouts_week": len(week_workouts),
            "minutes_week": sum(w.duration_min for w in week_workouts),
            "last_workout": max((w.date.isoformat() for w in workouts), default=None),
            "weight_latest": next(
                (m.weight_kg for m in reversed(metrics_sorted) if m.weight_kg is not None), None
            ),
            "weight_series": [
                {"date": m.date.isoformat(), "weight": m.weight_kg}
                for m in metrics_sorted
                if m.weight_kg is not None
            ][-30:],
            "muscle_groups": [
                {"group": g, "sets": muscle_sets[g], "volume": round(muscle_volume[g])}
                for g in muscle_sets
            ],
            "goals": [
                {
                    "id": g.id,
                    "title": g.title,
                    "target": g.target,
                    "current": g.current,
                    "unit": g.unit,
                    "status": g.status,
                }
                for g in fitness_goals
            ],
        },
        "focus": {
            "minutes_week": round(sum(f.actual_min for f in focus_week), 1),
            "sessions_week": len(focus_week),
            "minutes_today": round(sum(f.actual_min for f in focus_today), 1),
            "sessions_total": len(focus_sessions),
        },
        "projects": {
            "active": active_projects_count,
            "total": len(projects),
            "recent": project_cards,
        },
        "calendar": {
            "upcoming": [
                {
                    "id": e.id,
                    "title": e.title,
                    "start_at": _iso(e.start_at),
                    "end_at": _iso(e.end_at),
                    "all_day": e.all_day,
                    "category": e.category,
                    "source": e.source,
                    "location": e.location,
                }
                for e in upcoming_events
            ]
        },
        "memories": {
            "count": len(memories),
            "countries": len({m.country for m in memories if m.country}),
            "photos": len(photos),
            "latest_photo": (
                {
                    "id": latest_photo[0].id,
                    "title": latest_photo[0].title,
                    "month": latest_photo[0].month,
                    "caption": latest_photo[0].caption,
                    "media_id": latest_photo[0].media_id,
                }
                if latest_photo
                else None
            ),
        },
    }
