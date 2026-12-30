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
