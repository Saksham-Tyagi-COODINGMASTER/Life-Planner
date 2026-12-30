from sqlalchemy import create_engine, inspect, text

from app.migrations import _m004_add_tenant_owner_columns


def test_tenant_owner_migration_preserves_existing_local_rows():
    engine = create_engine("sqlite://")
    with engine.begin() as connection:
        connection.execute(text("CREATE TABLE tasks (id INTEGER PRIMARY KEY, title VARCHAR(255))"))
        connection.execute(text("INSERT INTO tasks (id, title) VALUES (1, 'local task')"))

    _m004_add_tenant_owner_columns(engine)
    _m004_add_tenant_owner_columns(engine)  # migration is safe to retry

    inspector = inspect(engine)
    columns = {column["name"] for column in inspector.get_columns("tasks")}
    assert "owner_id" in columns
    with engine.connect() as connection:
        row = connection.execute(text("SELECT id, title, owner_id FROM tasks")).one()
    assert row == (1, "local task", None)
    assert "ix_tasks_owner_id" in {index["name"] for index in inspector.get_indexes("tasks")}
    engine.dispose()


def test_shared_exercise_catalog_is_not_tenant_migrated():
    engine = create_engine("sqlite://")
    with engine.begin() as connection:
        connection.execute(text("CREATE TABLE exercises (id INTEGER PRIMARY KEY, name VARCHAR(160))"))

    _m004_add_tenant_owner_columns(engine)

    columns = {column["name"] for column in inspect(engine).get_columns("exercises")}
    assert "owner_id" not in columns
    engine.dispose()

def test_owner_scoped_unique_migration_preserves_local_rules_and_allows_duplicate_tenant_values():
    import pytest
    from datetime import date, datetime
    from sqlalchemy import MetaData, Table, UniqueConstraint
    from sqlalchemy.exc import IntegrityError

    from app import models
    from app.migrations import _m007_owner_scoped_uniqueness

    engine = create_engine("sqlite://")
    old_definitions = {
        "daily_notes": (models.DailyNote, ("date",)),
        "reflections": (models.Reflection, ("kind", "period")),
        "coding_profiles": (models.CodingProfile, ("platform",)),
        "budgets": (models.Budget, ("category", "month")),
    }
    old_tables = {}
    for name, (model, old_unique) in old_definitions.items():
        metadata = MetaData()
        cloned_columns = [column.copy() for column in model.__table__.columns]
        old_table = Table(name, metadata, *cloned_columns, UniqueConstraint(*old_unique))
        old_table.create(engine)
        old_tables[name] = old_table

    with engine.begin() as conn:
        conn.execute(old_tables["daily_notes"].insert(), {
            "id": 1, "owner_id": None, "date": date(2026, 12, 30), "content": "local", "updated_at": datetime(2026, 12, 30)
        })
        conn.execute(old_tables["reflections"].insert(), {
            "id": 1, "owner_id": None, "kind": "monthly", "period": "2026-12",
            "content": "", "wins": "", "challenges": "", "lessons": "", "updated_at": datetime(2026, 12, 30)
        })
        conn.execute(old_tables["coding_profiles"].insert(), {
            "id": 1, "owner_id": None, "platform": "leetcode", "handle": "local",
            "auto_sync": False, "last_sync": None, "stats": None, "note": ""
        })
        conn.execute(old_tables["budgets"].insert(), {
            "id": 1, "owner_id": None, "category": "Food", "month": "2026-12",
            "limit_amount": 100.0, "created_at": datetime(2026, 12, 30)
        })

    _m007_owner_scoped_uniqueness(engine)

    with engine.connect() as conn:
        assert conn.execute(text("SELECT content FROM daily_notes WHERE id=1")).scalar_one() == "local"
        assert conn.execute(text("SELECT handle FROM coding_profiles WHERE id=1")).scalar_one() == "local"

    tenant_values = [
        ("daily_notes", "(id, owner_id, date, content, updated_at)", "(2, 'user-one', '2026-12-30', 'one', '2026-12-30 00:00:00')", "(3, 'user-two', '2026-12-30', 'two', '2026-12-30 00:00:00')", "(4, 'user-one', '2026-12-30', 'duplicate', '2026-12-30 00:00:00')"),
        ("reflections", "(id, owner_id, kind, period, content, wins, challenges, lessons, updated_at)", "(2, 'user-one', 'monthly', '2026-12', '', '', '', '', '2026-12-30 00:00:00')", "(3, 'user-two', 'monthly', '2026-12', '', '', '', '', '2026-12-30 00:00:00')", "(4, 'user-one', 'monthly', '2026-12', '', '', '', '', '2026-12-30 00:00:00')"),
        ("coding_profiles", "(id, owner_id, platform, handle, auto_sync, last_sync, stats, note)", "(2, 'user-one', 'leetcode', 'one', 0, NULL, NULL, '')", "(3, 'user-two', 'leetcode', 'two', 0, NULL, NULL, '')", "(4, 'user-one', 'leetcode', 'duplicate', 0, NULL, NULL, '')"),
        ("budgets", "(id, owner_id, category, month, limit_amount, created_at)", "(2, 'user-one', 'Food', '2026-12', 100, '2026-12-30 00:00:00')", "(3, 'user-two', 'Food', '2026-12', 100, '2026-12-30 00:00:00')", "(4, 'user-one', 'Food', '2026-12', 100, '2026-12-30 00:00:00')"),
    ]
    for table, columns, first, second, duplicate in tenant_values:
        with engine.begin() as conn:
            conn.execute(text(f"INSERT INTO {table} {columns} VALUES {first}"))
            conn.execute(text(f"INSERT INTO {table} {columns} VALUES {second}"))
        with pytest.raises(IntegrityError):
            with engine.begin() as conn:
                conn.execute(text(f"INSERT INTO {table} {columns} VALUES {duplicate}"))

    local_duplicates = [
        ("daily_notes", "(id, owner_id, date, content, updated_at)", "(5, NULL, '2026-12-30', 'duplicate', '2026-12-30 00:00:00')"),
        ("reflections", "(id, owner_id, kind, period, content, wins, challenges, lessons, updated_at)", "(5, NULL, 'monthly', '2026-12', '', '', '', '', '2026-12-30 00:00:00')"),
        ("coding_profiles", "(id, owner_id, platform, handle, auto_sync, last_sync, stats, note)", "(5, NULL, 'leetcode', 'duplicate', 0, NULL, NULL, '')"),
        ("budgets", "(id, owner_id, category, month, limit_amount, created_at)", "(5, NULL, 'Food', '2026-12', 100, '2026-12-30 00:00:00')"),
    ]
    for table, columns, values in local_duplicates:
        with pytest.raises(IntegrityError):
            with engine.begin() as conn:
                conn.execute(text(f"INSERT INTO {table} {columns} VALUES {values}"))
    engine.dispose()
