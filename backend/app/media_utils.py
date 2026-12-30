"""Validated image upload handling."""
from __future__ import annotations

import hashlib
import uuid

from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session

from .config import settings
from .models import Media
from .storage import upload_private_object, delete_private_object, storage_ready

MAGIC: list[tuple[bytes, str, str]] = [
    (b"\xff\xd8\xff", "image/jpeg", ".jpg"),
    (b"\x89PNG\r\n\x1a\n", "image/png", ".png"),
    (b"GIF87a", "image/gif", ".gif"),
    (b"GIF89a", "image/gif", ".gif"),
]


def detect_video(data: bytes) -> tuple[str, str] | None:
    """Return (mime, extension) for MP4 or WebM containers, checked by content."""
    if len(data) >= 12 and data[4:8] == b"ftyp":
        return "video/mp4", ".mp4"
    if data[:4] == b"\x1a\x45\xdf\xa3":
        return "video/webm", ".webm"
    return None


def detect_image(data: bytes) -> tuple[str, str] | None:
    """Return (mime, extension) based on file content, never on the client name."""
    for magic, mime, ext in MAGIC:
        if data.startswith(magic):
            return mime, ext
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp", ".webp"
    return None


async def store_upload(db: Session, upload: UploadFile, kind: str = "image", owner_id: str | None = None) -> Media:
    video = kind == "video"
    max_mb = settings.max_video_mb if video else settings.max_upload_mb
    limit = max_mb * 1024 * 1024
    data = await upload.read(limit + 1)
    if not data:
        raise HTTPException(status_code=400, detail="The uploaded file is empty.")
    if len(data) > limit:
        raise HTTPException(status_code=413, detail=f"File is larger than the {max_mb} MB limit.")
    detected = detect_video(data) if video else detect_image(data)
    if detected is None:
        raise HTTPException(
            status_code=400,
            detail=(
                "Only real MP4 or WebM video files are accepted."
                if video
                else "Only real JPEG, PNG, WebP or GIF images are accepted."
            ),
        )
    mime, ext = detected
    settings.ensure_dirs()
    object_name = f"{uuid.uuid4().hex}{ext}"
    filename = f"{owner_id}/{object_name}" if owner_id else object_name
    if owner_id:
        if not storage_ready():
            raise HTTPException(
                status_code=503,
                detail="Cloud media storage is not configured. Uploads are disabled until private storage is ready.",
            )
        await upload_private_object(filename, data, mime)
    else:
        target = (settings.media_dir / filename).resolve()
        if target.parent != settings.media_dir.resolve():
            raise HTTPException(status_code=400, detail="Invalid file path.")
        target.write_bytes(data)
    media = Media(
        owner_id=owner_id,
        filename=filename,
        original_name=(upload.filename or "image")[:255],
        mime=mime,
        size=len(data),
        sha256=hashlib.sha256(data).hexdigest(),
    )
    try:
        db.add(media)
        db.commit()
    except Exception:
        db.rollback()
        # If the metadata transaction fails, do not leave an uploaded object
        # (or local file) behind without a corresponding Media row.
        if owner_id:
            try:
                await delete_private_object(filename)
            except Exception:
                pass  # A private orphan is safer than masking the DB failure.
        else:
            try:
                target.unlink(missing_ok=True)
            except OSError:
                pass
        raise
    db.refresh(media)
    return media


def media_path(filename: str):
    path = (settings.media_dir / filename).resolve()
    if path.parent != settings.media_dir.resolve():
        raise HTTPException(status_code=400, detail="Invalid media path.")
    return path
