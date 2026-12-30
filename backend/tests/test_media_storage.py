from __future__ import annotations

import asyncio
from io import BytesIO
from unittest.mock import MagicMock

import pytest
from starlette.datastructures import UploadFile

from app import media_utils
from app.config import settings


def test_local_upload_removes_file_when_metadata_commit_fails(png_bytes):
    db = MagicMock()
    db.commit.side_effect = RuntimeError("database unavailable")
    upload = UploadFile(filename="avatar.png", file=BytesIO(png_bytes))

    with pytest.raises(RuntimeError, match="database unavailable"):
        asyncio.run(media_utils.store_upload(db, upload))

    assert list(settings.media_dir.iterdir()) == []
    db.rollback.assert_called_once()


def test_cloud_upload_removes_private_object_when_metadata_commit_fails(png_bytes, monkeypatch):
    stored: dict[str, bytes] = {}

    async def upload_object(path, data, mime):
        stored[path] = data

    async def delete_object(path):
        stored.pop(path, None)

    monkeypatch.setattr(media_utils, "storage_ready", lambda: True)
    monkeypatch.setattr(media_utils, "upload_private_object", upload_object)
    monkeypatch.setattr(media_utils, "delete_private_object", delete_object)

    db = MagicMock()
    db.commit.side_effect = RuntimeError("database unavailable")
    upload = UploadFile(filename="avatar.png", file=BytesIO(png_bytes))

    with pytest.raises(RuntimeError, match="database unavailable"):
        asyncio.run(media_utils.store_upload(
            db,
            upload,
            owner_id="11111111-1111-4111-8111-111111111111",
        ))

    assert stored == {}
    db.rollback.assert_called_once()


def test_cloud_media_delete_removes_metadata_even_if_private_object_cleanup_fails(client, png_bytes, monkeypatch):
    from app import models
    from app.cloud_auth import CloudUser, get_tenant_owner
    from app.database import SessionLocal
    from app.main import app
    from app.routers import core

    user = CloudUser(id="11111111-1111-4111-8111-111111111111", email="one@example.test")
    stored: dict[str, bytes] = {}

    async def upload_object(path, data, mime):
        stored[path] = data

    async def fail_delete(_path):
        raise RuntimeError("storage unavailable")

    monkeypatch.setattr(media_utils, "storage_ready", lambda: True)
    monkeypatch.setattr(media_utils, "upload_private_object", upload_object)
    monkeypatch.setattr(core, "delete_private_object", fail_delete)
    app.dependency_overrides[get_tenant_owner] = lambda: user
    try:
        uploaded = client.post("/api/media", files={"file": ("private.png", png_bytes, "image/png")})
        assert uploaded.status_code == 201, uploaded.text
        media_id = uploaded.json()["id"]
        object_path = uploaded.json()["filename"]

        deleted = client.delete(f"/api/media/{media_id}")
        assert deleted.status_code == 200
        assert "maintenance cleanup" in deleted.json()["message"]
        assert client.get("/api/media").json() == []
        db = SessionLocal()
        try:
            assert db.get(models.Media, media_id) is None
        finally:
            db.close()
        # A failed cleanup leaves only an unreferenced private object, not a
        # broken Media row or an object accessible through the application API.
        assert object_path in stored
    finally:
        app.dependency_overrides.pop(get_tenant_owner, None)
