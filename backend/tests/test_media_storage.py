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
