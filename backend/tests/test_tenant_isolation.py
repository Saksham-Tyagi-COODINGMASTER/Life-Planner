from app import models
from app.cloud_auth import CloudUser, get_tenant_owner
from app.main import app


def test_generic_crud_isolates_accounts(client):
    app.dependency_overrides[get_tenant_owner] = lambda: CloudUser(
        id="11111111-1111-4111-8111-111111111111", email="one@example.test"
    )
    try:
        created = client.post("/api/tasks", json={"title": "Account one's task"})
        assert created.status_code == 201, created.text
        task_id = created.json()["id"]

        app.dependency_overrides[get_tenant_owner] = lambda: CloudUser(
            id="22222222-2222-4222-8222-222222222222", email="two@example.test"
        )
        assert client.get("/api/tasks").json() == []
        assert client.get(f"/api/tasks/{task_id}").status_code == 404
        assert client.post("/api/tasks", json={"title": "cross-tenant child", "parent_id": task_id}).status_code == 404
        assert client.patch(f"/api/tasks/{task_id}", json={"title": "stolen"}).status_code == 404
        assert client.delete(f"/api/tasks/{task_id}").status_code == 404

        app.dependency_overrides[get_tenant_owner] = lambda: CloudUser(
            id="11111111-1111-4111-8111-111111111111", email="one@example.test"
        )
        own = client.get(f"/api/tasks/{task_id}")
        assert own.status_code == 200
        assert own.json()["title"] == "Account one's task"
        db = __import__("app.database", fromlist=["SessionLocal"]).SessionLocal()
        try:
            row = db.get(models.Task, task_id)
            assert row.owner_id == "11111111-1111-4111-8111-111111111111"
        finally:
            db.close()
    finally:
        app.dependency_overrides.pop(get_tenant_owner, None)

def test_profile_settings_media_and_dashboard_are_account_scoped(client, png_bytes, monkeypatch):
    from app.cloud_auth import get_tenant_owner
    from app.main import app
    from app import media_utils
    from app.routers import core

    async def fake_upload(path, data, mime):
        return None

    async def fake_download(path):
        return png_bytes

    async def fake_delete(path):
        return None

    monkeypatch.setattr(media_utils, "storage_ready", lambda: True)
    monkeypatch.setattr(media_utils, "upload_private_object", fake_upload)
    monkeypatch.setattr(core, "download_private_object", fake_download)
    monkeypatch.setattr(core, "delete_private_object", fake_delete)

    user_one = CloudUser(id="11111111-1111-4111-8111-111111111111", email="one@example.test")
    user_two = CloudUser(id="22222222-2222-4222-8222-222222222222", email="two@example.test")
    app.dependency_overrides[get_tenant_owner] = lambda: user_one
    try:
        profile = client.post("/api/profile", json={"name": "Account One", "timezone": "UTC"})
        assert profile.status_code == 201, profile.text
        client.put("/api/settings/theme", json={"value": "violet"})
        media = client.post("/api/media", files={"file": ("avatar.png", png_bytes, "image/png")})
        assert media.status_code == 201, media.text
        media_id = media.json()["id"]
        assert client.patch("/api/profile", json={"photo_media_id": media_id}).status_code == 200
        task = client.post("/api/tasks", json={"title": "Private task"})
        assert task.status_code == 201, task.text

        app.dependency_overrides[get_tenant_owner] = lambda: user_two
        assert client.get("/api/profile").status_code == 404
        assert client.get("/api/settings").json() == []
        assert client.get("/api/media").json() == []
        assert client.get(f"/api/media/{media_id}/file").status_code == 404
        assert client.delete(f"/api/media/{media_id}").status_code == 404
        dashboard = client.get("/api/dashboard")
        assert dashboard.status_code == 200, dashboard.text
        assert dashboard.json()["profile"] is None
        assert dashboard.json()["tasks"]["open"] == 0
        assert client.get("/api/workspace").json()["counts"]["media"] == 0

        app.dependency_overrides[get_tenant_owner] = lambda: user_one
        assert client.get("/api/profile").json()["name"] == "Account One"
        assert client.get("/api/settings").json()[0]["value"] == "violet"
        assert client.get("/api/media").json()[0]["id"] == media_id
        assert client.get("/api/dashboard").json()["tasks"]["open"] == 1
    finally:
        app.dependency_overrides.pop(get_tenant_owner, None)

def test_backup_and_integration_routes_require_account_auth_in_cloud_mode(client, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "cloud_auth_enabled", True)
    backup = client.get("/api/backup/export")
    calendar = client.get("/api/integrations/google/status")
    youtube = client.get("/api/integrations/youtube/status")
    assert backup.status_code == 401
    assert calendar.status_code == 401
    assert youtube.status_code == 401
    assert "Sign in is required" in backup.json()["detail"]

def test_cloud_media_uses_private_storage_and_enforces_owner(client, png_bytes, monkeypatch):
    import asyncio
    from app.cloud_auth import get_tenant_owner
    from app.main import app
    from app import media_utils
    from app.routers import core

    user_one = CloudUser(id="11111111-1111-4111-8111-111111111111", email="one@example.test")
    user_two = CloudUser(id="22222222-2222-4222-8222-222222222222", email="two@example.test")
    stored = {}

    async def fake_upload(path, data, mime):
        stored[path] = (data, mime)

    async def fake_download(path):
        assert path in stored
        return stored[path][0]

    async def fake_delete(path):
        stored.pop(path, None)

    monkeypatch.setattr(media_utils, "storage_ready", lambda: True)
    monkeypatch.setattr(media_utils, "upload_private_object", fake_upload)
    monkeypatch.setattr(core, "download_private_object", fake_download)
    monkeypatch.setattr(core, "delete_private_object", fake_delete)

    app.dependency_overrides[get_tenant_owner] = lambda: user_one
    try:
        uploaded = client.post("/api/media", files={"file": ("private.png", png_bytes, "image/png")})
        assert uploaded.status_code == 201, uploaded.text
        media_id = uploaded.json()["id"]
        from app.config import settings
        assert uploaded.json()["url"] == f"{settings.public_url}/api/media/{media_id}/file"

        db = __import__("app.database", fromlist=["SessionLocal"]).SessionLocal()
        try:
            row = db.get(models.Media, media_id)
            assert row.owner_id == user_one.id
            assert row.filename.startswith(f"{user_one.id}/")
            assert not (media_utils.settings.media_dir / row.filename).exists()
        finally:
            db.close()

        app.dependency_overrides[get_tenant_owner] = lambda: user_two
        assert client.get(f"/api/media/{media_id}/file").status_code == 404
        assert client.delete(f"/api/media/{media_id}").status_code == 404

        app.dependency_overrides[get_tenant_owner] = lambda: user_one
        downloaded = client.get(f"/api/media/{media_id}/file")
        assert downloaded.status_code == 200
        assert downloaded.content == png_bytes
        assert downloaded.headers["cache-control"] == "private, no-store"
        assert client.delete(f"/api/media/{media_id}").status_code == 200
        assert not stored
    finally:
        app.dependency_overrides.pop(get_tenant_owner, None)

def test_tenants_can_reuse_daily_reflection_coding_and_budget_unique_values(client):
    user_one = CloudUser(id="11111111-1111-4111-8111-111111111111", email="one@example.test")
    user_two = CloudUser(id="22222222-2222-4222-8222-222222222222", email="two@example.test")

    payloads = [
        ("/api/daily-notes", {"date": "2026-12-30", "content": "private note"}),
        ("/api/reflections", {"kind": "monthly", "period": "2026-12", "content": "private reflection"}),
        ("/api/coding-profiles", {"platform": "leetcode", "handle": "private-handle"}),
        ("/api/budgets", {"category": "Food", "month": "2026-12", "limit_amount": 300}),
    ]
    app.dependency_overrides[get_tenant_owner] = lambda: user_one
    try:
        for path, payload in payloads:
            response = client.post(path, json=payload)
            assert response.status_code == 201, f"{path}: {response.text}"

        app.dependency_overrides[get_tenant_owner] = lambda: user_two
        for path, payload in payloads:
            response = client.post(path, json=payload)
            assert response.status_code == 201, f"{path}: {response.text}"
    finally:
        app.dependency_overrides.pop(get_tenant_owner, None)

def test_codeforces_sync_is_scoped_to_each_cloud_account(client, monkeypatch):
    from app.services import codeforces

    user_one = CloudUser(id="11111111-1111-4111-8111-111111111111", email="one@example.test")
    user_two = CloudUser(id="22222222-2222-4222-8222-222222222222", email="two@example.test")

    def fake_cf_get(method, **params):
        if method == "user.info":
            return [{"handle": params["handles"], "rating": 1400, "maxRating": 1500}]
        if method == "user.rating":
            return [{
                "contestId": 1234, "contestName": "Sample Round",
                "ratingUpdateTimeSeconds": 1798588800, "rank": 50,
                "oldRating": 1300, "newRating": 1400,
            }]
        if method == "user.status":
            return [{
                "verdict": "OK", "creationTimeSeconds": 1798588800,
                "problem": {"contestId": 1234, "index": "A", "name": "Sample Problem", "rating": 800, "tags": ["implementation"]},
            }]
        raise AssertionError(method)

    monkeypatch.setattr(codeforces, "_cf_get", fake_cf_get)
    app.dependency_overrides[get_tenant_owner] = lambda: user_one
    try:
        first = client.post("/api/coding/sync/codeforces", json={"handle": "same-handle"})
        assert first.status_code == 200, first.text
        app.dependency_overrides[get_tenant_owner] = lambda: user_two
        second = client.post("/api/coding/sync/codeforces", json={"handle": "same-handle"})
        assert second.status_code == 200, second.text

        first_profile = client.get("/api/coding-profiles").json()
        first_problems = client.get("/api/coding-problems").json()
        assert len(first_profile) == 1
        assert len(first_problems) == 1

        app.dependency_overrides[get_tenant_owner] = lambda: user_one
        assert len(client.get("/api/coding-profiles").json()) == 1
        assert len(client.get("/api/coding-problems").json()) == 1
    finally:
        app.dependency_overrides.pop(get_tenant_owner, None)

def test_custom_exercises_are_private_and_shared_catalogue_is_read_only(client):
    user_one = CloudUser(id="11111111-1111-4111-8111-111111111111", email="one@example.test")
    user_two = CloudUser(id="22222222-2222-4222-8222-222222222222", email="two@example.test")
    payload = {"name": "My Private Exercise", "muscle_group": "Legs", "equipment": "Bodyweight", "is_custom": False}

    app.dependency_overrides[get_tenant_owner] = lambda: user_one
    try:
        first = client.post("/api/exercises", json=payload)
        assert first.status_code == 201, first.text
        first_id = first.json()["id"]
        assert first.json()["is_custom"] is True

        app.dependency_overrides[get_tenant_owner] = lambda: user_two
        second = client.post("/api/exercises", json=payload)
        assert second.status_code == 201, second.text
        second_id = second.json()["id"]
        assert second_id != first_id

        # Each account sees the shared catalogue plus only its own custom rows.
        app.dependency_overrides[get_tenant_owner] = lambda: user_one
        one_exercises = client.get("/api/exercises").json()
        assert any(item["id"] == first_id for item in one_exercises) is True
        assert any(item["id"] == second_id for item in one_exercises) is False
        app.dependency_overrides[get_tenant_owner] = lambda: user_two
        two_exercises = client.get("/api/exercises").json()
        assert any(item["id"] == second_id for item in two_exercises) is True
        assert any(item["id"] == first_id for item in two_exercises) is False

        app.dependency_overrides[get_tenant_owner] = lambda: user_one
        assert client.patch(f"/api/exercises/{first_id}", json={"description": "Updated"}).status_code == 200
        app.dependency_overrides[get_tenant_owner] = lambda: user_two
        assert client.patch(f"/api/exercises/{first_id}", json={"description": "Intrusion"}).status_code == 404
        assert client.delete(f"/api/exercises/{first_id}").status_code == 404
    finally:
        app.dependency_overrides.pop(get_tenant_owner, None)
