from __future__ import annotations

import io
import zipfile

from app import models
from app.cloud_auth import CloudUser, get_tenant_owner
from app.main import app
from app.database import SessionLocal


def test_cloud_backup_export_replace_and_safety_snapshots_are_account_scoped(client, png_bytes, monkeypatch):
    from app import media_utils
    from app.routers import core
    from app.services import cloud_backup

    user_one = CloudUser(id="11111111-1111-4111-8111-111111111111", email="one@example.test")
    user_two = CloudUser(id="22222222-2222-4222-8222-222222222222", email="two@example.test")
    objects: dict[str, bytes] = {}

    async def async_upload(path, data, mime):
        objects[path] = data

    async def async_download(path):
        return objects[path]

    def sync_upload(path, data, mime):
        objects[path] = data

    def sync_download(path):
        return objects[path]

    def sync_delete(path):
        objects.pop(path, None)

    monkeypatch.setattr(media_utils, "storage_ready", lambda: True)
    monkeypatch.setattr(media_utils, "upload_private_object", async_upload)
    monkeypatch.setattr(core, "download_private_object", async_download)
    monkeypatch.setattr(cloud_backup, "upload_private_object_sync", sync_upload)
    monkeypatch.setattr(cloud_backup, "download_private_object_sync", sync_download)
    monkeypatch.setattr(cloud_backup, "delete_private_object_sync", sync_delete)

    app.dependency_overrides[get_tenant_owner] = lambda: user_one
    try:
        assert client.post("/api/profile", json={"name": "Account One", "timezone": "UTC"}).status_code == 201
        parent = client.post("/api/tasks", json={"title": "One's parent"}).json()
        child = client.post("/api/tasks", json={"title": "One's child", "parent_id": parent["id"]}).json()
        media = client.post("/api/media", files={"file": ("one.png", png_bytes, "image/png")})
        assert media.status_code == 201, media.text
        assert client.patch("/api/profile", json={"photo_media_id": media.json()["id"]}).status_code == 200
        exercise = client.post("/api/exercises", json={"name": "Account Custom Lift", "muscle_group": "Legs", "equipment": "Bodyweight"})
        assert exercise.status_code == 201, exercise.text
        db = SessionLocal()
        try:
            db.add(models.CloudAppSetting(owner_id=user_one.id, key="google_tokens", value={"_encrypted_tokens": "one-secret"}))
            db.commit()
        finally:
            db.close()

        exported = client.get("/api/backup/export")
        assert exported.status_code == 200, exported.text
        parsed = __import__("app.services.backup", fromlist=["parse_backup"]).parse_backup(exported.content)
        assert parsed.data["profile"][0]["name"] == "Account One"
        assert [row["title"] for row in parsed.data["tasks"]] == ["One's parent", "One's child"]
        assert len(parsed.files) == 1
        assert next(iter(parsed.files.values())) == png_bytes
        assert not ({"google_tokens", "google_oauth_tokens", "youtube_oauth_tokens"} & {row["key"] for row in parsed.data["app_settings"]})

        app.dependency_overrides[get_tenant_owner] = lambda: user_two
        assert client.post("/api/profile", json={"name": "Account Two", "timezone": "UTC"}).status_code == 201
        assert client.post("/api/tasks", json={"title": "Two's old task"}).status_code == 201
        old_exercise = client.post("/api/exercises", json={"name": "Account Custom Lift", "muscle_group": "Legs", "equipment": "Bodyweight"})
        assert old_exercise.status_code == 201, old_exercise.text
        db = SessionLocal()
        try:
            db.add(models.CloudAppSetting(owner_id=user_two.id, key="youtube_oauth_tokens", value={"_encrypted_tokens": "two-secret"}))
            db.commit()
        finally:
            db.close()
        db = SessionLocal()
        try:
            from sqlalchemy import select
            assert db.scalar(select(models.CloudAppSetting).where(
                models.CloudAppSetting.owner_id == user_two.id,
                models.CloudAppSetting.key == "youtube_oauth_tokens",
            )) is not None
        finally:
            db.close()

        imported = client.post(
            "/api/backup/import",
            files={"file": ("account-one.zip", exported.content, "application/zip")},
            data={"mode": "replace", "confirm_replace": "true"},
        )
        assert imported.status_code == 200, imported.text
        result = imported.json()
        assert result["safety_backup"]
        assert result["mode"] == "replace"
        assert client.get("/api/profile").json()["name"] == "Account One"
        imported_tasks = client.get("/api/tasks").json()
        assert {row["title"] for row in imported_tasks} == {"One's parent", "One's child"}
        imported_parent = next(row for row in imported_tasks if row["title"] == "One's parent")
        imported_child = next(row for row in imported_tasks if row["title"] == "One's child")
        assert imported_child["parent_id"] == imported_parent["id"]
        imported_media = client.get("/api/media").json()
        assert len(imported_media) == 1
        custom_exercises = [item for item in client.get("/api/exercises").json() if item["name"] == "Account Custom Lift"]
        assert len(custom_exercises) == 1
        assert custom_exercises[0]["is_custom"] is True
        assert imported_media[0]["filename"].startswith(f"{user_two.id}/")
        assert client.get(f"/api/media/{imported_media[0]['id']}/file").content == png_bytes
        db = SessionLocal()
        try:
            from sqlalchemy import select
            preserved = db.scalar(select(models.CloudAppSetting).where(
                models.CloudAppSetting.owner_id == user_two.id,
                models.CloudAppSetting.key == "youtube_oauth_tokens",
            ))
            assert preserved.value == {"_encrypted_tokens": "two-secret"}
        finally:
            db.close()

        snapshots = client.get("/api/backup/safety-backups").json()
        assert len(snapshots) == 1
        snapshot_name = snapshots[0]["name"]
        snapshot = client.get(f"/api/backup/safety-backups/{snapshot_name}")
        assert snapshot.status_code == 200
        assert zipfile.is_zipfile(io.BytesIO(snapshot.content))

        app.dependency_overrides[get_tenant_owner] = lambda: user_one
        assert client.get("/api/backup/safety-backups").json() == []
        assert client.get(f"/api/backup/safety-backups/{snapshot_name}").status_code == 404
        assert client.get("/api/profile").json()["name"] == "Account One"
    finally:
        app.dependency_overrides.pop(get_tenant_owner, None)

def test_local_backup_never_exports_or_deletes_cloud_account_rows(client):
    from sqlalchemy import select
    from app.services.backup import parse_backup

    owner_id = "11111111-1111-4111-8111-111111111111"
    client.post("/api/tasks", json={"title": "Local task"})
    db = SessionLocal()
    try:
        db.add(models.Task(owner_id=owner_id, title="Cloud-only task"))
        db.add(models.Exercise(
            owner_id=owner_id, name="Cloud-only custom exercise", muscle_group="Core",
            equipment="Bodyweight", description="", is_custom=True,
        ))
        db.commit()
        from app.services.backup import export_backup
        local_zip = export_backup(db)
    finally:
        db.close()

    parsed = parse_backup(local_zip)
    assert [row["title"] for row in parsed.data["tasks"]] == ["Local task"]
    assert "Cloud-only custom exercise" not in {row["name"] for row in parsed.data["exercises"]}

    imported = client.post(
        "/api/backup/import",
        files={"file": ("local.zip", local_zip, "application/zip")},
        data={"mode": "replace", "confirm_replace": "true"},
    )
    assert imported.status_code == 200, imported.text
    db = SessionLocal()
    try:
        assert db.scalar(select(models.Task).where(models.Task.owner_id == owner_id, models.Task.title == "Cloud-only task")) is not None
        assert db.scalar(select(models.Exercise).where(models.Exercise.owner_id == owner_id, models.Exercise.name == "Cloud-only custom exercise")) is not None
    finally:
        db.close()
