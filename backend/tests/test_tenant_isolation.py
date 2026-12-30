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

def test_profile_settings_media_and_dashboard_are_account_scoped(client, png_bytes):
    from app.cloud_auth import get_tenant_owner
    from app.main import app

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

def test_legacy_global_backup_and_integrations_fail_closed_in_cloud_mode(client, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "cloud_auth_enabled", True)
    backup = client.get("/api/backup/export")
    calendar = client.get("/api/integrations/google/status")
    youtube = client.get("/api/integrations/youtube/status")
    assert backup.status_code == 503
    assert calendar.status_code == 503
    assert youtube.status_code == 503
    assert "account isolation" in backup.json()["detail"]
