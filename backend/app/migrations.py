"""Ordered, versioned database migrations.

Each migration runs once and is recorded in schema_migrations. Migration 1
creates the full initial schema from SQLAlchemy models; later migrations
alter or seed data in place on both SQLite and PostgreSQL.
"""
from __future__ import annotations

from datetime import datetime
from typing import Callable

from sqlalchemy import MetaData, Table, inspect, text
from sqlalchemy.engine import Engine

from . import models  # noqa: F401
from .database import Base, engine

EXERCISE_SEED: list[tuple[str, str, str, str]] = [
    ("Bench Press", "Chest", "Barbell", "Flat barbell press for the chest, shoulders and triceps."),
    ("Incline Dumbbell Press", "Chest", "Dumbbells", "Upper-chest press with dumbbells."),
    ("Push-Up", "Chest", "Bodyweight", "Bodyweight pressing movement."),
    ("Cable Fly", "Chest", "Cable", "Chest isolation with cables."),
    ("Pull-Up", "Back", "Bodyweight", "Vertical pull for lats and upper back."),
    ("Lat Pulldown", "Back", "Machine", "Vertical pull on the lat pulldown machine."),
    ("Barbell Row", "Back", "Barbell", "Bent-over row for back thickness."),
    ("Seated Cable Row", "Back", "Cable", "Horizontal row for the mid-back."),
    ("Overhead Press", "Shoulders", "Barbell", "Standing strict press."),
    ("Lateral Raise", "Shoulders", "Dumbbells", "Side raise for the lateral deltoid."),
    ("Face Pull", "Shoulders", "Cable", "Rear-delt and upper-back pull."),
    ("Bicep Curl", "Arms", "Dumbbells", "Elbow flexion for the biceps."),
    ("Tricep Pushdown", "Arms", "Cable", "Elbow extension for the triceps."),
    ("Hammer Curl", "Arms", "Dumbbells", "Neutral-grip curl."),
    ("Squat", "Legs", "Barbell", "Back squat for quads, glutes and core."),
    ("Deadlift", "Legs", "Barbell", "Hip hinge for the posterior chain."),
    ("Romanian Deadlift", "Legs", "Barbell", "Stiff-leg hinge for hamstrings and glutes."),
    ("Leg Press", "Legs", "Machine", "Seated leg press."),
    ("Lunge", "Legs", "Dumbbells", "Single-leg lunge pattern."),
    ("Leg Curl", "Legs", "Machine", "Knee flexion for the hamstrings."),
    ("Calf Raise", "Legs", "Machine", "Plantar flexion for the calves."),
    ("Plank", "Core", "Bodyweight", "Isometric anti-extension hold."),
    ("Hanging Leg Raise", "Core", "Bodyweight", "Hanging knee or leg raise."),
    ("Cable Crunch", "Core", "Cable", "Loaded spinal flexion."),
    ("Russian Twist", "Core", "Bodyweight", "Rotational core movement."),
    ("Running", "Cardio", "Outdoor", "Steady or interval running."),
    ("Cycling", "Cardio", "Bike", "Outdoor or stationary cycling."),
    ("Rowing", "Cardio", "Machine", "Rowing ergometer session."),
    ("Jump Rope", "Cardio", "Rope", "Skipping for conditioning."),
    ("Swimming", "Cardio", "Pool", "Swimming session."),
    ("Burpee", "Full Body", "Bodyweight", "Full-body conditioning movement."),
    ("Kettlebell Swing", "Full Body", "Kettlebell", "Ballistic hip hinge."),
]


def _m001_initial_schema(target: Engine) -> None:
    Base.metadata.create_all(bind=target)


def _m002_seed_exercises(target: Engine) -> None:
    with target.begin() as conn:
        count = conn.execute(text("SELECT COUNT(*) FROM exercises")).scalar() or 0
        if count:
            return
        conn.execute(
            text(
                "INSERT INTO exercises (name, muscle_group, equipment, description, is_custom, created_at) "
                "VALUES (:name, :muscle_group, :equipment, :description, :is_custom, :created_at)"
            ),
            [
                {
                    "name": name,
                    "muscle_group": group,
                    "equipment": equipment,
                    "description": description,
                    "is_custom": False,
                    "created_at": datetime.utcnow(),
                }
                for name, group, equipment, description in EXERCISE_SEED
            ],
        )


def _m003_focus_studio_sessions(target: Engine) -> None:
    """Extend focus_sessions using SQLAlchemy's dialect-independent inspector."""
    inspector = inspect(target)
    if not inspector.has_table("focus_sessions"):
        return
    existing = {column["name"] for column in inspector.get_columns("focus_sessions")}
    additions = {
        "session_type": "VARCHAR(20) NOT NULL DEFAULT 'focus'",
        "status": "VARCHAR(20) NOT NULL DEFAULT 'completed'",
        "task_id": "INTEGER REFERENCES tasks(id) ON DELETE SET NULL",
        "subject": "VARCHAR(120) NOT NULL DEFAULT ''",
        "notes": "TEXT NOT NULL DEFAULT ''",
        "tags": "TEXT NOT NULL DEFAULT '[]'",
    }
    with target.begin() as conn:
        for column, ddl in additions.items():
            if column not in existing:
                conn.execute(text(f"ALTER TABLE focus_sessions ADD COLUMN {column} {ddl}"))
        conn.execute(text("UPDATE focus_sessions SET session_type = 'break' WHERE mode = 'break'"))
        conn.execute(
            text(
                "UPDATE focus_sessions SET status = CASE WHEN completed THEN 'completed' "
                "ELSE 'interrupted' END"
            )
        )


def _m004_add_tenant_owner_columns(target: Engine) -> None:
    """Add nullable account keys while preserving ownerless local records."""
    tenant_tables = [
        "media",
        "tasks",
        "daily_notes",
        "goals",
        "milestones",
        "reflections",
        "achievements",
        "courses",
        "assignments",
        "attendance",
        "study_sessions",
        "coding_profiles",
        "coding_problems",
        "coding_contests",
        "projects",
        "project_milestones",
        "competitions",
        "transactions",
        "budgets",
        "savings_goals",
        "workouts",
        "workout_sets",
        "body_metrics",
        "fitness_goals",
        "focus_sessions",
        "memories",
        "photos",
        "calendar_events",
        "youtube_channels",
        "youtube_videos",
    ]
    inspector = inspect(target)
    with target.begin() as conn:
        for table in tenant_tables:
            if not inspector.has_table(table):
                continue
            columns = {column["name"] for column in inspector.get_columns(table)}
            if "owner_id" not in columns:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN owner_id VARCHAR(36)"))
            conn.execute(text(
                f"CREATE INDEX IF NOT EXISTS ix_{table}_owner_id ON {table} (owner_id)"
            ))



def _m005_cloud_profile_settings(target: Engine) -> None:
    """Create separate account-owned profile/settings tables without changing local tables."""
    Base.metadata.create_all(bind=target, tables=[
        models.CloudProfile.__table__,
        models.CloudAppSetting.__table__,
    ])


def _m006_cloud_safety_backups(target: Engine) -> None:
    """Create account-scoped safety backup metadata without touching local snapshots."""
    Base.metadata.create_all(bind=target, tables=[models.CloudSafetyBackup.__table__])


def _m008_exercise_tenant_owner(target: Engine) -> None:
    """Add nullable ownership to custom exercises; seeded catalogue rows stay shared."""
    inspector = inspect(target)
    if not inspector.has_table("exercises"):
        return
    columns = {column["name"] for column in inspector.get_columns("exercises")}
    with target.begin() as conn:
        if "owner_id" not in columns:
            conn.execute(text("ALTER TABLE exercises ADD COLUMN owner_id VARCHAR(36)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_exercises_owner_id ON exercises (owner_id)"))


def _m007_owner_scoped_uniqueness(target: Engine) -> None:
    """Replace global per-workspace uniqueness with tenant + local partial uniqueness."""
    definitions = {
        "daily_notes": ("daily_notes_date_key", "uq_daily_note_owner_date", "owner_id, date"),
        "reflections": ("uq_reflection_period", "uq_reflection_owner_period", "owner_id, kind, period"),
        "coding_profiles": ("coding_profiles_platform_key", "uq_coding_profile_owner_platform", "owner_id, platform"),
        "budgets": ("uq_budget_category_month", "uq_budget_owner_category_month", "owner_id, category, month"),
    }
    inspector = inspect(target)
    if target.dialect.name == "sqlite":
        for table_name in definitions:
            if not inspector.has_table(table_name):
                continue
            table = Base.metadata.tables[table_name]
            backup_name = f"{table_name}_m007_backup"
            columns = ", ".join(column.name for column in table.columns)
            # Keep the rebuild atomic: if any DDL/copy step fails, SQLite rolls
            # back to the original table and the migration can be retried safely.
            with target.begin() as conn:
                conn.execute(text(f"DROP TABLE IF EXISTS {backup_name}"))
                conn.execute(text(f"CREATE TABLE {backup_name} AS SELECT * FROM {table_name}"))
                conn.execute(text(f"DROP TABLE {table_name}"))
                table.create(bind=conn, checkfirst=False)
                conn.execute(text(
                    f"INSERT INTO {table_name} ({columns}) SELECT {columns} FROM {backup_name}"
                ))
                conn.execute(text(f"DROP TABLE {backup_name}"))
    elif target.dialect.name == "postgresql":
        with target.begin() as conn:
            for table_name, (old_constraint, new_constraint, columns) in definitions.items():
                if not inspector.has_table(table_name):
                    continue
                existing = {
                    item.get("name")
                    for item in inspector.get_unique_constraints(table_name)
                }
                conn.execute(text(
                    f"ALTER TABLE {table_name} DROP CONSTRAINT IF EXISTS {old_constraint}"
                ))
                if new_constraint not in existing:
                    conn.execute(text(
                        f"ALTER TABLE {table_name} ADD CONSTRAINT {new_constraint} UNIQUE ({columns})"
                    ))
        for table_name in definitions:
            if inspector.has_table(table_name):
                for index in Base.metadata.tables[table_name].indexes:
                    index.create(bind=target, checkfirst=True)
    else:
        raise RuntimeError("Tenant uniqueness migration supports SQLite and PostgreSQL only.")




def _m009_exercise_owner_uniqueness(target: Engine) -> None:
    """Allow duplicate custom exercise names across accounts; preserve local global uniqueness."""
    inspector = inspect(target)
    if not inspector.has_table("exercises"):
        return
    table = Base.metadata.tables["exercises"]
    if target.dialect.name == "sqlite":
        backup_name = "exercises_m009_backup"
        columns = ", ".join(column.name for column in table.columns)
        with target.begin() as conn:
            conn.execute(text(f"DROP TABLE IF EXISTS {backup_name}"))
            conn.execute(text(f"CREATE TABLE {backup_name} AS SELECT * FROM exercises"))
            conn.execute(text("DROP TABLE exercises"))
            table.create(bind=conn, checkfirst=False)
            conn.execute(text(f"INSERT INTO exercises ({columns}) SELECT {columns} FROM {backup_name}"))
            conn.execute(text(f"DROP TABLE {backup_name}"))
    elif target.dialect.name == "postgresql":
        existing = {item.get("name") for item in inspector.get_unique_constraints("exercises")}
        with target.begin() as conn:
            conn.execute(text("ALTER TABLE exercises DROP CONSTRAINT IF EXISTS exercises_name_key"))
            if "uq_exercise_owner_name" not in existing:
                conn.execute(text(
                    "ALTER TABLE exercises ADD CONSTRAINT uq_exercise_owner_name UNIQUE (owner_id, name)"
                ))
        for index in table.indexes:
            index.create(bind=target, checkfirst=True)
    else:
        raise RuntimeError("Exercise ownership migration supports SQLite and PostgreSQL only.")


MIGRATIONS: list[tuple[int, str, Callable[[Engine], None]]] = [
    (1, "initial_schema", _m001_initial_schema),
    (2, "seed_exercise_library", _m002_seed_exercises),
    (3, "focus_studio_sessions", _m003_focus_studio_sessions),
    (4, "tenant_owner_columns", _m004_add_tenant_owner_columns),
    (5, "cloud_profile_settings", _m005_cloud_profile_settings),
    (6, "cloud_safety_backups", _m006_cloud_safety_backups),
    (7, "owner_scoped_uniqueness", _m007_owner_scoped_uniqueness),
    (8, "exercise_tenant_owner", _m008_exercise_tenant_owner),
    (9, "exercise_owner_uniqueness", _m009_exercise_owner_uniqueness),
]


def run_migrations(target: Engine | None = None) -> list[int]:
    target = target or engine
    with target.begin() as conn:
        conn.execute(
            text(
                "CREATE TABLE IF NOT EXISTS schema_migrations ("
                "version INTEGER PRIMARY KEY, name VARCHAR(120) NOT NULL, applied_at VARCHAR(40) NOT NULL)"
            )
        )
        applied = {row[0] for row in conn.execute(text("SELECT version FROM schema_migrations"))}
    newly: list[int] = []
    for version, name, fn in MIGRATIONS:
        if version in applied:
            continue
        fn(target)
        with target.begin() as conn:
            conn.execute(
                text("INSERT INTO schema_migrations (version, name, applied_at) VALUES (:v, :n, :a)"),
                {"v": version, "n": name, "a": datetime.utcnow().isoformat(sep=" ")},
            )
        newly.append(version)
    return newly


def current_version(target: Engine | None = None) -> int:
    target = target or engine
    with target.connect() as conn:
        row = conn.execute(text("SELECT MAX(version) FROM schema_migrations")).scalar()
        return int(row or 0)
