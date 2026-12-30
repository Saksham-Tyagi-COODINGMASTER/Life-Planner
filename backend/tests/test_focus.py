"""Focus Studio: schema, session lifecycle rules, video backgrounds and backups."""
from __future__ import annotations

import io
from datetime import datetime
from pathlib import Path

from sqlalchemy import text

from app.config import settings
from app.database import engine
from tests.conftest import seed_full_workspace, upload_image

FAKE_MP4 = b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 64
FAKE_WEBM = b"\x1a\x45\xdf\xa3" + b"\x00" * 64


def now_iso() -> str:
    return datetime.now().strftime("%Y-%m-%dT%H:%M:%S")


def test_focus_schema_columns_and_migration_version(client):
    with engine.connect() as conn:
        version = conn.execute(text("SELECT MAX(version) FROM schema_migrations")).scalar()
        columns = {row[1] for row in conn.execute(text("PRAGMA table_info(focus_sessions)")).fetchall()}
    assert version is not None and version >= 3
    assert {"session_type", "status", "task_id", "subject", "notes", "tags"} <= columns


def test_focus_session_status_rules_and_tags(client, workspace):
    # Legacy-style payload with completed=False becomes an interrupted session.
    legacy = client.post(
        "/api/focus-sessions",
        json={"mode": "custom", "planned_min": 40, "actual_min": 12, "started_at": now_iso(), "completed": False},
    )
    assert legacy.status_code == 201, legacy.text
    assert legacy.json()["status"] == "interrupted"
    assert legacy.json()["completed"] is False
    assert legacy.json()["session_type"] == "focus"

    # New payload: abandoned count-up session with cleaned tags and a subject.
    created = client.post(
        "/api/focus-sessions",
        json={
            "mode": "stopwatch",
            "session_type": "focus",
            "label": "Essay draft",
            "planned_min": 0,
            "actual_min": 0.4,
            "started_at": now_iso(),
            "ended_at": now_iso(),
            "status": "abandoned",
            "subject": "History",
            "notes": "Stopped to answer a call",
            "tags": [" writing ", "Writing", "", "deep work", "x" * 80],
        },
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["status"] == "abandoned"
    assert body["completed"] is False
    assert body["subject"] == "History"
    assert body["notes"] == "Stopped to answer a call"
    assert body["tags"] == ["writing", "deep work", "x" * 30]

    # Status updates keep the completed flag in sync.
    sid = body["id"]
    patched = client.patch(f"/api/focus-sessions/{sid}", json={"status": "completed"})
    assert patched.status_code == 200
    assert patched.json()["completed"] is True

    # Editing notes and tags later (history editing) works.
    edited = client.patch(f"/api/focus-sessions/{sid}", json={"notes": "Finished later", "tags": ["essay"]})
    assert edited.json()["notes"] == "Finished later"
    assert edited.json()["tags"] == ["essay"]

    invalid = client.post(
        "/api/focus-sessions",
        json={"started_at": now_iso(), "status": "cancelled"},
    )
    assert invalid.status_code == 422


def test_focus_task_link_is_cleared_when_task_is_deleted(client, workspace):
    task = client.post("/api/tasks", json={"title": "Read chapter 4"}).json()
    session = client.post(
        "/api/focus-sessions",
        json={"label": "Reading", "planned_min": 25, "actual_min": 25, "started_at": now_iso(), "task_id": task["id"], "status": "completed"},
    ).json()
    assert session["task_id"] == task["id"]
    assert client.delete(f"/api/tasks/{task['id']}").status_code == 200
    after = client.get(f"/api/focus-sessions/{session['id']}").json()
    assert after["task_id"] is None

    missing = client.post("/api/focus-sessions", json={"started_at": now_iso(), "task_id": 999999})
    assert missing.status_code == 409


def test_dashboard_counts_focus_blocks_but_not_breaks(client, workspace):
    start = now_iso()
    for payload in (
        {"label": "Study", "planned_min": 25, "actual_min": 25, "started_at": start, "session_type": "focus", "status": "completed"},
        {"label": "Interrupted", "planned_min": 50, "actual_min": 10, "started_at": start, "session_type": "focus", "status": "interrupted"},
        {"label": "Short break", "mode": "break", "planned_min": 5, "actual_min": 5, "started_at": start, "session_type": "break", "status": "completed"},
    ):
        assert client.post("/api/focus-sessions", json=payload).status_code == 201
    focus = client.get("/api/dashboard").json()["focus"]
    assert focus["sessions_total"] == 2
    assert focus["minutes_today"] == 35
    assert focus["sessions_week"] == 2


def test_video_background_upload_rules(client, workspace):
    # The image uploader still rejects videos.
    rejected = client.post("/api/media", files={"file": ("bg.mp4", io.BytesIO(FAKE_MP4), "video/mp4")})
    assert rejected.status_code == 400

    # The focus video uploader accepts real MP4 / WebM containers only.
    fake = client.post("/api/media/video", files={"file": ("fake.mp4", io.BytesIO(b"not a video"), "video/mp4")})
    assert fake.status_code == 400
    png = client.post("/api/media/video", files={"file": ("photo.png", io.BytesIO(b"\x89PNG\r\n\x1a\n" + b"\x00" * 32), "image/png")})
    assert png.status_code == 400

    mp4 = client.post("/api/media/video", files={"file": ("loop.mp4", io.BytesIO(FAKE_MP4), "video/mp4")})
    assert mp4.status_code == 201, mp4.text
    assert mp4.json()["mime"] == "video/mp4"
    assert mp4.json()["url"].endswith("/file")

    webm = client.post("/api/media/video", files={"file": ("loop.webm", io.BytesIO(FAKE_WEBM), "video/webm")})
    assert webm.status_code == 201
    assert webm.json()["mime"] == "video/webm"

    served = client.get(mp4.json()["url"])
    assert served.status_code == 200
    assert served.headers["content-type"] == "video/mp4"
    assert served.content == FAKE_MP4


def test_video_background_survives_backup_replace(client):
    seed_full_workspace(client)
    video = client.post("/api/media/video", files={"file": ("loop.mp4", io.BytesIO(FAKE_MP4), "video/mp4")}).json()
    image = upload_image(client)
    client.put("/api/settings/focus_studio", json={"value": {"visual": {"background": {"type": "video", "mediaId": video["id"]}}}})

    exported = client.get("/api/backup/export")
    assert exported.status_code == 200, exported.text

    # Wipe media files and data by replacing from the archive.
    replaced = client.post(
        "/api/backup/import",
        files={"file": ("backup.zip", io.BytesIO(exported.content), "application/zip")},
        data={"mode": "replace", "confirm_replace": "true"},
    )
    assert replaced.status_code == 200, replaced.text

    restored = client.get(f"/api/media/{video['id']}/file")
    assert restored.status_code == 200
    assert restored.headers["content-type"] == "video/mp4"
    assert restored.content == FAKE_MP4
    assert client.get(f"/api/media/{image['id']}/file").status_code == 200
    rows = client.get("/api/settings").json()
    setting = next(r for r in rows if r["key"] == "focus_studio")
    assert setting["value"]["visual"]["background"]["mediaId"] == video["id"]

    # Restored files keep safe extensions.
    extensions = sorted(p.suffix for p in Path(settings.media_dir).iterdir() if p.is_file())
    assert ".mp4" in extensions
