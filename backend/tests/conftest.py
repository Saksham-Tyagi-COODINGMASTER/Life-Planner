from __future__ import annotations

import io
import os
import shutil
import struct
import tempfile
import zlib

_TEST_DATA_DIR = tempfile.mkdtemp(prefix="lifetime-planner-tests-")
os.environ["LP_DATA_DIR"] = _TEST_DATA_DIR
os.environ["LP_FRONTEND_DIST"] = os.path.join(_TEST_DATA_DIR, "no-frontend")
os.environ["LP_PUBLIC_URL"] = "http://127.0.0.1:8000"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import delete  # noqa: E402

from app import models  # noqa: E402
from app.config import settings  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.services.backup import TABLE_SPECS  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as test_client:
        yield test_client


def clear_workspace() -> None:
    db = SessionLocal()
    try:
        db.execute(delete(models.CloudProfile))
        db.execute(delete(models.CloudAppSetting))
        db.execute(delete(models.CloudSafetyBackup))
        db.execute(delete(models.Exercise).where(models.Exercise.is_custom.is_(True)))
        for spec in reversed(TABLE_SPECS):
            if spec.name == "exercises":
                # Preserve the shared seeded catalogue, but remove private/local
                # custom rows so they cannot leak between regression tests.
                db.execute(delete(models.Exercise).where(models.Exercise.is_custom.is_(True)))
                continue
            db.execute(delete(spec.model))
        db.commit()
    finally:
        db.close()
    for directory in (settings.media_dir, settings.safety_backup_dir):
        if directory.exists():
            for path in directory.iterdir():
                if path.is_file():
                    path.unlink()


@pytest.fixture(autouse=True)
def clean_workspace(client):
    clear_workspace()
    yield
    clear_workspace()


def make_png(color: tuple[int, int, int] = (124, 108, 255), size: int = 8) -> bytes:
    """Create a tiny, valid PNG image without external libraries."""
    width = height = size
    raw = b"".join(b"\x00" + bytes(color) * width for _ in range(height))

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


@pytest.fixture
def png_bytes() -> bytes:
    return make_png()


@pytest.fixture
def workspace(client):
    response = client.post("/api/profile", json={"name": "Ada Lovelace", "timezone": "UTC", "country": "UK"})
    assert response.status_code == 201
    return response.json()


def upload_image(client, data: bytes | None = None, filename: str = "photo.png") -> dict:
    blob = data if data is not None else make_png()
    response = client.post("/api/media", files={"file": (filename, io.BytesIO(blob), "image/png")})
    assert response.status_code == 201, response.text
    return response.json()


def seed_full_workspace(client) -> dict:
    """Create records in every module, including two uploaded images."""
    client.post("/api/profile", json={"name": "Ada Lovelace", "timezone": "UTC", "country": "UK", "bio": "Builder"})
    media1 = upload_image(client)
    media2 = upload_image(client, make_png((255, 180, 90)))
    client.patch("/api/profile", json={"photo_media_id": media1["id"]})

    ids: dict[str, int] = {}
    ids["task"] = client.post(
        "/api/tasks",
        json={"title": "Write chapter", "priority": "high", "category": "Study", "due_date": "2027-01-01T23:00:00"},
    ).json()["id"]
    ids["subtask"] = client.post(
        "/api/tasks", json={"title": "Outline", "parent_id": ids["task"], "due_date": "2027-01-01T22:00:00"}
    ).json()["id"]
    client.post("/api/daily-notes", json={"date": "2026-12-29", "content": "A good day"})
    ids["goal"] = client.post(
        "/api/goals",
        json={"kind": "monthly", "period": "2026-12", "title": "Read 2 books", "progress": 50},
    ).json()["id"]
    client.post("/api/milestones", json={"goal_id": ids["goal"], "title": "Finish book one", "due_date": "2026-12-31"})
    client.post(
        "/api/reflections",
        json={"kind": "monthly", "period": "2026-12", "content": "Reflection", "wins": "Consistency"},
    )
    client.post("/api/achievements", json={"title": "First hackathon", "date": "2026-03-01", "category": "Tech"})
    ids["course"] = client.post(
        "/api/courses", json={"name": "Algorithms", "code": "CS201", "semester": "2026-Fall", "credits": 4}
    ).json()["id"]
    client.post(
        "/api/assignments",
        json={"course_id": ids["course"], "title": "Midterm", "kind": "exam", "due_date": "2027-01-10T10:00:00"},
    )
    client.post("/api/attendance", json={"course_id": ids["course"], "date": "2026-12-28", "present": True})
    client.post("/api/study-sessions", json={"course_id": ids["course"], "date": "2026-12-28", "minutes": 90, "topic": "Graphs"})
    ids["coding_profile"] = client.post(
        "/api/coding-profiles", json={"platform": "leetcode", "handle": "ada", "note": "Manual"}
    ).json()["id"]
    client.post(
        "/api/coding-problems",
        json={"platform": "LeetCode", "title": "Two Sum", "difficulty": "Easy", "topic": "Arrays", "date_solved": "2026-12-29"},
    )
    client.post(
        "/api/coding-contests",
        json={"platform": "Codeforces", "name": "Round 1000", "date": "2026-12-20T15:00:00", "rank": 1200, "rating_change": 45},
    )
    ids["project"] = client.post(
        "/api/projects", json={"name": "Lifetime Planner", "tech": ["React", "FastAPI"], "status": "active"}
    ).json()["id"]
    client.post("/api/project-milestones", json={"project_id": ids["project"], "title": "Ship v1", "due_date": "2027-01-01"})
    ids["competition"] = client.post(
        "/api/competitions",
        json={
            "name": "Global Hack",
            "kind": "Hackathon",
            "registration_deadline": "2027-01-15T23:59:00",
            "team_members": ["Ada", "Grace"],
            "status": "registered",
        },
    ).json()["id"]
    client.post("/api/transactions", json={"kind": "income", "amount": 500, "category": "Salary", "date": "2026-12-01"})
    client.post("/api/transactions", json={"kind": "expense", "amount": 120, "category": "Food", "date": "2026-12-10"})
    client.post("/api/budgets", json={"category": "Food", "month": "2026-12", "limit_amount": 300})
    client.post("/api/savings-goals", json={"name": "Laptop", "target_amount": 1200, "saved_amount": 400})
    exercises = client.get("/api/exercises").json()
    ids["workout"] = client.post(
        "/api/workouts", json={"date": "2026-12-29", "name": "Push day", "kind": "strength", "duration_min": 60}
    ).json()["id"]
    client.post(
        "/api/workout-sets",
        json={"workout_id": ids["workout"], "exercise_name": exercises[0]["name"], "muscle_group": exercises[0]["muscle_group"], "reps": 8, "weight": 60},
    )
    client.post("/api/body-metrics", json={"date": "2026-12-29", "weight_kg": 72.5, "height_cm": 178})
    client.post("/api/fitness-goals", json={"title": "100 workouts", "target": 100, "current": 12, "unit": "workouts"})
    client.post(
        "/api/focus-sessions",
        json={"label": "Deep work", "planned_min": 25, "actual_min": 25, "started_at": "2026-12-29T09:00:00", "ended_at": "2026-12-29T09:25:00", "completed": True},
    )
    client.post(
        "/api/memories",
        json={"title": "Paris trip", "place_name": "Paris", "country": "France", "lat": 48.8566, "lng": 2.3522, "date": "2026-06-01", "media_ids": [media2["id"]]},
    )
    client.post(
        "/api/photos",
        json={"title": "December light", "caption": "Winter", "month": "2026-12", "media_id": media1["id"], "featured": True},
    )
    client.post(
        "/api/photos",
        json={"title": "Second photo", "caption": "More", "month": "2026-12", "media_id": media2["id"], "featured": True},
    )
    client.post(
        "/api/calendar-events",
        json={"title": "Dentist", "start_at": "2027-01-05T09:00:00", "end_at": "2027-01-05T10:00:00", "category": "Health"},
    )
    ids["channel"] = client.post(
        "/api/youtube-channels", json={"name": "Ada Codes", "handle": "@adacodes", "subscribers": 100, "total_videos": 5}
    ).json()["id"]
    client.post(
        "/api/youtube-videos",
        json={"channel_id": ids["channel"], "title": "My first video", "url": "https://youtube.com/watch?v=abc", "views": 2000, "likes": 100},
    )
    client.put("/api/settings/theme", json={"value": "midnight"})
    client.put("/api/settings/focus", json={"value": {"work_min": 25, "break_min": 5}})
    ids["media1"] = media1["id"]
    ids["media2"] = media2["id"]
    return ids
