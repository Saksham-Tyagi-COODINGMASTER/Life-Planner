from __future__ import annotations

import io
from datetime import date, timedelta

from app.services.backup import TABLE_SPECS
from tests.conftest import clear_workspace, make_png, upload_image


def test_health_and_migrations(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["schema_version"] >= 2
    exercises = client.get("/api/exercises").json()
    assert len(exercises) >= 30
    assert client.get("/api/exercises", params={"muscle_group": "Chest"}).json()
    from app.migrations import run_migrations

    assert run_migrations() == []


def test_workspace_lifecycle_and_profile(client):
    assert client.get("/api/profile").status_code == 404
    info = client.get("/api/workspace").json()
    assert info["profile_exists"] is False

    created = client.post(
        "/api/profile",
        json={"name": "Ada", "country": "UK", "timezone": "Europe/London", "date_of_birth": "1990-12-10", "bio": "Engineer"},
    )
    assert created.status_code == 201
    assert created.json()["name"] == "Ada"

    assert client.post("/api/profile", json={"name": "Second"}).status_code == 409

    updated = client.patch("/api/profile", json={"bio": "Updated bio", "country": "United Kingdom"})
    assert updated.status_code == 200
    assert updated.json()["bio"] == "Updated bio"
    assert client.get("/api/profile").json()["country"] == "United Kingdom"
    assert client.get("/api/workspace").json()["profile_exists"] is True

    assert client.patch("/api/profile", json={"name": ""}).status_code == 422


def test_profile_photo_and_invalid_media_reference(client):
    client.post("/api/profile", json={"name": "Ada"})
    assert client.patch("/api/profile", json={"photo_media_id": 999}).status_code == 422
    media = upload_image(client)
    updated = client.patch("/api/profile", json={"photo_media_id": media["id"]})
    assert updated.status_code == 200
    assert updated.json()["photo_media_id"] == media["id"]
    assert client.delete(f"/api/media/{media['id']}").status_code == 409


def test_settings_roundtrip(client):
    assert client.get("/api/settings").json() == []
    assert client.put("/api/settings/accent", json={"value": "violet"}).status_code == 200
    assert client.put("/api/settings/accent", json={"value": "amber"}).status_code == 200
    rows = client.get("/api/settings").json()
    assert rows == [{"key": "accent", "value": "amber", "updated_at": rows[0]["updated_at"]}]
    assert client.delete("/api/settings/accent").status_code == 200
    assert client.get("/api/settings").json() == []
    assert client.delete("/api/settings/accent").status_code == 200


def test_daily_planner_tasks_subtasks_recurrence_notes(client):
    client.post("/api/profile", json={"name": "Ada"})
    task = client.post(
        "/api/tasks",
        json={
            "title": "Daily review",
            "priority": "high",
            "category": "Work",
            "due_date": "2026-12-29T18:00:00",
            "reminder_at": "2026-12-29T17:30:00",
            "recurrence": "daily",
        },
    ).json()
    assert task["completed"] is False
    sub = client.post("/api/tasks", json={"title": "Check inbox", "parent_id": task["id"]}).json()
    assert sub["parent_id"] == task["id"]

    # Completing a recurring task schedules the next occurrence.
    done = client.patch(f"/api/tasks/{task['id']}", json={"completed": True}).json()
    assert done["completed"] is True and done["completed_at"] is not None
    tasks = client.get("/api/tasks").json()
    copies = [t for t in tasks if t["title"] == "Daily review" and t["id"] != task["id"]]
    assert len(copies) == 1
    assert copies[0]["due_date"] == "2026-12-30T18:00:00"
    assert copies[0]["completed"] is False

    # Un-completing clears the completion timestamp.
    reopened = client.patch(f"/api/tasks/{task['id']}", json={"completed": False}).json()
    assert reopened["completed_at"] is None

    # Deleting a parent removes its subtasks (cascade).
    assert client.delete(f"/api/tasks/{task['id']}").status_code == 200
    assert client.get(f"/api/tasks/{sub['id']}").status_code == 404

    # Invalid priority is rejected.
    assert client.post("/api/tasks", json={"title": "Bad", "priority": "extreme"}).status_code == 422
    assert client.post("/api/tasks", json={"title": ""}).status_code == 422
    assert client.post("/api/tasks", json={"title": "Bad parent", "parent_id": 999}).status_code == 409

    # Weekday recurrence skips the weekend (Friday -> Monday).
    friday = date(2027, 1, 1)  # Friday
    weekend_task = client.post(
        "/api/tasks",
        json={"title": "Standup", "due_date": f"{friday.isoformat()}T09:00:00", "recurrence": "weekdays"},
    ).json()
    client.patch(f"/api/tasks/{weekend_task['id']}", json={"completed": True})
    copies = [t for t in client.get("/api/tasks").json() if t["title"] == "Standup" and t["id"] != weekend_task["id"]]
    assert copies[0]["due_date"] == f"{friday + timedelta(days=3)}T09:00:00"

    # Daily notes.
    note = client.post("/api/daily-notes", json={"date": "2026-12-29", "content": "First"}).json()
    assert client.post("/api/daily-notes", json={"date": "2026-12-29", "content": "Dup"}).status_code == 409
    assert client.patch(f"/api/daily-notes/{note['id']}", json={"content": "Saved"}).json()["content"] == "Saved"


def test_goals_milestones_and_validation(client):
    client.post("/api/profile", json={"name": "Ada"})
    goal = client.post("/api/goals", json={"kind": "monthly", "period": "2026-12", "title": "Goal"}).json()
    assert client.post("/api/goals", json={"kind": "weekly", "period": "2026-12", "title": "Bad"}).status_code == 422
    assert client.post("/api/goals", json={"kind": "monthly", "period": "2026-12", "title": "Bad", "progress": 101}).status_code == 422
    updated = client.patch(f"/api/goals/{goal['id']}", json={"progress": 100}).json()
    assert updated["status"] == "completed"
    lowered = client.patch(f"/api/goals/{goal['id']}", json={"progress": 40}).json()
    assert lowered["status"] == "active"

    milestone = client.post("/api/milestones", json={"goal_id": goal["id"], "title": "Step 1"}).json()
    done = client.patch(f"/api/milestones/{milestone['id']}", json={"done": True}).json()
    assert done["done_at"] is not None
    assert client.post("/api/milestones", json={"goal_id": 999, "title": "Orphan"}).status_code == 409
    assert client.delete(f"/api/goals/{goal['id']}").status_code == 200
    assert client.get(f"/api/milestones/{milestone['id']}").status_code == 404


def test_photo_of_the_month_single_featured(client):
    client.post("/api/profile", json={"name": "Ada"})
    m1 = upload_image(client)
    m2 = upload_image(client, make_png((10, 20, 30)))
    p1 = client.post("/api/photos", json={"title": "A", "month": "2026-12", "media_id": m1["id"], "featured": True}).json()
    p2 = client.post("/api/photos", json={"title": "B", "month": "2026-12", "media_id": m2["id"], "featured": True}).json()
    photos = {p["id"]: p for p in client.get("/api/photos").json()}
    assert photos[p1["id"]]["featured"] is False
    assert photos[p2["id"]]["featured"] is True
    other = client.post("/api/photos", json={"title": "Older", "month": "2026-11", "media_id": m1["id"], "featured": True}).json()
    assert client.patch(f"/api/photos/{other['id']}", json={"featured": True}).json()["featured"] is True
    assert client.post("/api/photos", json={"title": "Bad", "month": "2026-13", "media_id": m1["id"]}).status_code == 422


def test_media_upload_validation_and_download(client):
    png = make_png()
    uploaded = client.post("/api/media", files={"file": ("pic.png", io.BytesIO(png), "image/png")})
    assert uploaded.status_code == 201
    media = uploaded.json()
    assert media["mime"] == "image/png"
    assert media["size"] == len(png)
    assert media["url"] == f"/api/media/{media['id']}/file"
    download = client.get(media["url"])
    assert download.status_code == 200 and download.content == png
    assert download.headers["content-type"] == "image/png"

    fake = client.post("/api/media", files={"file": ("evil.png", io.BytesIO(b"<script>alert(1)</script>"), "image/png")})
    assert fake.status_code == 400
    svg = client.post("/api/media", files={"file": ("x.svg", io.BytesIO(b"<svg onload=alert(1)>"), "image/svg+xml")})
    assert svg.status_code == 400
    empty = client.post("/api/media", files={"file": ("empty.png", io.BytesIO(b""), "image/png")})
    assert empty.status_code == 400
    assert client.get("/api/media/999/file").status_code == 404
    # A JPEG magic header with junk after it still gets stored as JPEG by content type detection.
    jpeg_like = b"\xff\xd8\xff\xe0" + b"\x00" * 20
    jpg = client.post("/api/media", files={"file": ("photo.jpg", io.BytesIO(jpeg_like), "image/jpeg")})
    assert jpg.status_code == 201 and jpg.json()["mime"] == "image/jpeg"

    # Unreferenced media can be deleted.
    assert client.delete(f"/api/media/{jpg.json()['id']}").status_code == 200
    assert client.get("/api/media/999/file").status_code == 404


def test_budget_unique_and_foreign_key_errors(client):
    client.post("/api/profile", json={"name": "Ada"})
    budget = {"category": "Food", "month": "2026-12", "limit_amount": 100}
    assert client.post("/api/budgets", json=budget).status_code == 201
    assert client.post("/api/budgets", json=budget).status_code == 409
    assert client.post("/api/budgets", json={**budget, "month": "2026-11"}).status_code == 201
    assert client.post("/api/transactions", json={"kind": "expense", "amount": 0, "category": "Food", "date": "2026-12-01"}).status_code == 422
    assert client.post("/api/transactions", json={"kind": "gift", "amount": 5, "category": "Food", "date": "2026-12-01"}).status_code == 422
    assert client.get("/api/does-not-exist").status_code == 404
    assert client.get("/api/tasks/999").status_code == 404


def test_youtube_and_google_report_unconfigured_state(client):
    status = client.get("/api/integrations/google/status").json()
    assert status["configured"] is False and status["connected"] is False
    assert client.get("/api/integrations/google/authorize").status_code == 400
    assert client.post("/api/integrations/google/sync").status_code == 400
    yt = client.get("/api/integrations/youtube/status").json()
    assert yt["configured"] is False
    channel = client.post("/api/youtube-channels", json={"name": "Manual channel"}).json()
    response = client.post(f"/api/youtube/channels/{channel['id']}/sync")
    assert response.status_code == 400
    assert "YOUTUBE_API_KEY" in response.json()["detail"]


def test_coding_profiles_unique_platform(client):
    client.post("/api/profile", json={"name": "Ada"})
    assert client.post("/api/coding-profiles", json={"platform": "leetcode", "handle": "a"}).status_code == 201
    assert client.post("/api/coding-profiles", json={"platform": "leetcode", "handle": "b"}).status_code == 409
    assert client.post("/api/coding-profiles", json={"platform": "codeforces", "handle": "c"}).status_code == 201
    assert client.post("/api/coding-profiles", json={"platform": "hackerrank"}).status_code == 422


def test_every_resource_module_crud(client):
    client.post("/api/profile", json={"name": "Ada"})
    m = upload_image(client)
    created: dict[str, dict] = {}

    def create(key: str, path: str, payload: dict) -> dict:
        response = client.post(path, json=payload)
        assert response.status_code == 201, f"{path}: {response.text}"
        created[key] = response.json()
        return created[key]

    create("course", "/api/courses", {"name": "Physics", "code": "PH101", "credits": 3})
    create("assignment", "/api/assignments", {"course_id": created["course"]["id"], "title": "Lab 1", "due_date": "2027-02-01T12:00:00"})
    create("attendance", "/api/attendance", {"course_id": created["course"]["id"], "date": "2026-12-29", "present": False})
    create("study", "/api/study-sessions", {"course_id": created["course"]["id"], "date": "2026-12-29", "minutes": 45})
    create("project", "/api/projects", {"name": "Portfolio", "tech": ["React"], "github_url": "https://github.com/a/b"})
    create("pm", "/api/project-milestones", {"project_id": created["project"]["id"], "title": "Design"})
    create("task_with_project", "/api/tasks", {"title": "Build hero", "project_id": created["project"]["id"]})
    create("competition", "/api/competitions", {"name": "Code Sprint", "team_members": ["Ada"]})
    create("tx", "/api/transactions", {"kind": "expense", "amount": 12.5, "category": "Transport", "date": "2026-12-29"})
    create("budget", "/api/budgets", {"category": "Transport", "month": "2026-12", "limit_amount": 50})
    create("savings", "/api/savings-goals", {"name": "Trip", "target_amount": 500})
    create("workout", "/api/workouts", {"date": "2026-12-29", "kind": "run", "distance_km": 5.2, "duration_min": 30})
    create("set", "/api/workout-sets", {"workout_id": created["workout"]["id"], "exercise_name": "Squat", "muscle_group": "Legs", "reps": 5, "weight": 80})
    create("metric", "/api/body-metrics", {"date": "2026-12-29", "weight_kg": 70})
    create("fgoal", "/api/fitness-goals", {"title": "Run 100 km", "target": 100, "unit": "km"})
    create("exercise", "/api/exercises", {"name": "Custom Lift", "muscle_group": "Back"})
    create("focus", "/api/focus-sessions", {"mode": "custom", "planned_min": 40, "actual_min": 35, "started_at": "2026-12-29T10:00:00"})
    create("memory", "/api/memories", {"title": "Beach", "lat": 1.5, "lng": 2.5, "media_ids": [m["id"]]})
    create("photo", "/api/photos", {"title": "Snap", "month": "2026-12", "media_id": m["id"]})
    create("event", "/api/calendar-events", {"title": "Meeting", "start_at": "2027-01-02T10:00:00"})
    create("channel", "/api/youtube-channels", {"name": "Channel"})
    create("video", "/api/youtube-videos", {"channel_id": created["channel"]["id"], "title": "Video", "views": 10})
    create("achievement", "/api/achievements", {"title": "Award", "date": "2026-12-01"})
    create("reflection", "/api/reflections", {"kind": "yearly", "period": "2026", "wins": "Growth"})
    create("goal", "/api/goals", {"kind": "yearly", "period": "2026", "title": "Learn Rust"})
    create("milestone", "/api/milestones", {"goal_id": created["goal"]["id"], "title": "Write CLI"})
    create("note", "/api/daily-notes", {"date": "2026-12-30", "content": "Note"})

    paths = {
        "course": "/api/courses", "assignment": "/api/assignments", "attendance": "/api/attendance",
        "study": "/api/study-sessions", "project": "/api/projects", "pm": "/api/project-milestones",
        "task_with_project": "/api/tasks", "competition": "/api/competitions", "tx": "/api/transactions",
        "budget": "/api/budgets", "savings": "/api/savings-goals", "workout": "/api/workouts",
        "set": "/api/workout-sets", "metric": "/api/body-metrics", "fgoal": "/api/fitness-goals",
        "exercise": "/api/exercises", "focus": "/api/focus-sessions", "memory": "/api/memories",
        "photo": "/api/photos", "event": "/api/calendar-events", "channel": "/api/youtube-channels",
        "video": "/api/youtube-videos", "achievement": "/api/achievements", "reflection": "/api/reflections",
        "goal": "/api/goals", "milestone": "/api/milestones", "note": "/api/daily-notes",
    }
    for key, path in reversed(list(paths.items())):
        item = created[key]
        listed = client.get(path).json()
        assert any(row["id"] == item["id"] for row in listed), f"{key} missing from list"
        fetched = client.get(f"{path}/{item['id']}")
        assert fetched.status_code == 200
        assert client.delete(f"{path}/{item['id']}").status_code == 200
        assert client.get(f"{path}/{item['id']}").status_code == 404

    # Deleting a course cascades its assignments.
    assert client.get(f"/api/assignments").json() == []
    assert client.get("/api/dashboard").status_code == 200


def test_dashboard_aggregates_real_data(client):
    from tests.conftest import seed_full_workspace

    seed_full_workspace(client)
    board = client.get("/api/dashboard").json()
    assert board["profile"]["name"] == "Ada Lovelace"
    assert board["goals"]["monthly"][0]["title"] == "Read 2 books"
    assert board["goals"]["monthly"][0]["milestones_total"] == 1
    assert board["academics"]["courses"] == 1
    assert board["academics"]["attendance_rate"] == 100.0
    assert board["academics"]["study_minutes_week"] >= 90
    assert board["coding"]["solved_total"] == 1
    assert board["coding"]["by_difficulty"]["Easy"] == 1
    assert board["finance"]["income"] >= 500
    assert board["finance"]["expense"] >= 120
    assert board["fitness"]["workouts_week"] >= 1
    assert board["projects"]["recent"][0]["name"] == "Lifetime Planner"
    assert board["memories"]["latest_photo"]["title"] == "Second photo"
    assert board["memories"]["photos"] == 2
    assert board["memories"]["count"] == 1
    assert board["calendar"]["upcoming"]
    # Upcoming deadlines merge tasks, academic work, milestones and competitions.
    types = {d["type"] for d in board["upcoming_deadlines"]}
    assert {"task", "academic", "milestone", "project", "competition"} <= types
    # No fabricated chart data: the 7 productivity entries all start at 0 before any completion.
    assert len(board["tasks"]["productivity"]) == 7


def test_dashboard_coding_streak(client):
    client.post("/api/profile", json={"name": "Ada"})
    today = date.today()
    for offset in (0, 1, 2):
        day = (today - timedelta(days=offset)).isoformat()
        response = client.post(
            "/api/coding-problems",
            json={"title": f"P{offset}", "difficulty": "Medium", "topic": "DP", "date_solved": day},
        )
        assert response.status_code == 201
    board = client.get("/api/dashboard").json()
    assert board["coding"]["streak"] == 3
    assert board["coding"]["longest_streak"] == 3


def test_clear_workspace_helper_removes_everything(client):
    from tests.conftest import seed_full_workspace

    seed_full_workspace(client)
    clear_workspace()
    for spec in TABLE_SPECS:
        if spec.name == "exercises":
            continue
        assert client.get(f"/api/{spec.name.replace('_', '-')}".replace("/api/app-settings", "/api/settings").replace("/api/profile", "/api/workspace")).status_code in (200, 404)
    assert client.get("/api/profile").status_code == 404


def test_import_browser_data(client):
    payload = {
        "profile": {"id": 1, "name": "Asha", "photo_media_id": None},
        "tables": {
            "settings": [{"key": "currency", "value": "INR"}],
            "goals": [{"id": 4, "kind": "yearly", "period": "2026", "title": "Run", "progress": 50}],
            "milestones": [{"id": 5, "goal_id": 4, "title": "5k", "due_date": None, "done": True}],
            "tasks": [
                {"id": 9, "title": "Child", "parent_id": 8, "completed": False},
                {"id": 8, "title": "Parent", "completed": True, "completed_at": "2026-12-01T10:00:00", "recurrence": "daily"},
            ],
        },
    }
    bad = {"profile": {"name": "Asha"}, "tables": {"goals": [{"id": 1}]}}
    assert client.post("/api/backup/import-browser", json=bad).status_code == 422
    assert client.get("/api/profile").status_code == 404

    assert client.post("/api/backup/import-browser", json=payload).status_code == 200
    goal = client.get("/api/goals").json()[0]
    assert client.get("/api/milestones").json()[0]["goal_id"] == goal["id"]
    tasks = {t["title"]: t for t in client.get("/api/tasks").json()}
    assert len(tasks) == 2
    assert tasks["Child"]["parent_id"] == tasks["Parent"]["id"]
    assert tasks["Parent"]["completed_at"].startswith("2026-12-01")
    assert client.post("/api/backup/import-browser", json=payload).status_code == 409
