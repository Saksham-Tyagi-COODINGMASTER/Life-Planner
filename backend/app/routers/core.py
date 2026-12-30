"""Profile, settings, media and workspace info endpoints."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import models
from ..config import settings
from ..database import Base, engine, get_db
from ..media_utils import media_path, store_upload
from ..migrations import current_version
from ..schemas import (
    MediaRead,
    Message,
    ProfileCreate,
    ProfileRead,
    ProfileUpdate,
    SettingRead,
    SettingWrite,
)

router = APIRouter()


# ------------------------------------------------------------------ profile
def _serialize_media(media: models.Media) -> dict[str, Any]:
    return {
        "id": media.id,
        "filename": media.filename,
        "original_name": media.original_name,
        "mime": media.mime,
        "size": media.size,
        "sha256": media.sha256,
        "created_at": media.created_at,
        "url": f"/api/media/{media.id}/file",
    }


@router.get("/profile", response_model=ProfileRead)
def get_profile(db: Session = Depends(get_db)):
    profile = db.get(models.Profile, 1)
    if profile is None:
        raise HTTPException(status_code=404, detail="No workspace profile exists yet.")
    return profile


@router.post("/profile", response_model=ProfileRead, status_code=status.HTTP_201_CREATED)
def create_profile(payload: ProfileCreate, db: Session = Depends(get_db)):
    if db.get(models.Profile, 1) is not None:
        raise HTTPException(status_code=409, detail="A workspace profile already exists.")
    if payload.photo_media_id is not None and db.get(models.Media, payload.photo_media_id) is None:
        raise HTTPException(status_code=422, detail="Profile photograph does not exist.")
    profile = models.Profile(id=1, **payload.model_dump())
    db.add(profile)
    db.commit()
    db.refresh(profile)
    return profile


@router.patch("/profile", response_model=ProfileRead)
def update_profile(payload: ProfileUpdate, db: Session = Depends(get_db)):
    profile = db.get(models.Profile, 1)
    if profile is None:
        raise HTTPException(status_code=404, detail="No workspace profile exists yet.")
    changes = payload.model_dump(exclude_unset=True)
    if changes.get("photo_media_id") is not None and db.get(models.Media, changes["photo_media_id"]) is None:
        raise HTTPException(status_code=422, detail="Profile photograph does not exist.")
    for key, value in changes.items():
        setattr(profile, key, value)
    profile.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(profile)
    return profile


# ------------------------------------------------------------------ settings
@router.get("/settings", response_model=list[SettingRead])
def list_settings(db: Session = Depends(get_db)):
    rows = db.scalars(select(models.AppSetting).order_by(models.AppSetting.key)).all()
    return [SettingRead(key=r.key, value=r.value, updated_at=r.updated_at) for r in rows]


@router.put("/settings/{key}", response_model=SettingRead)
def put_setting(key: str, payload: SettingWrite, db: Session = Depends(get_db)):
    if not key or len(key) > 120:
        raise HTTPException(status_code=422, detail="Invalid setting key.")
    row = db.get(models.AppSetting, key)
    if row is None:
        row = models.AppSetting(key=key, value=payload.value)
        db.add(row)
    else:
        row.value = payload.value
        row.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(row)
    return SettingRead(key=row.key, value=row.value, updated_at=row.updated_at)


@router.delete("/settings/{key}", response_model=Message)
def delete_setting(key: str, db: Session = Depends(get_db)):
    row = db.get(models.AppSetting, key)
    if row is not None:
        db.delete(row)
        db.commit()
    return Message(message="Setting removed")


# ------------------------------------------------------------------ media
@router.get("/media", response_model=list[MediaRead])
def list_media(db: Session = Depends(get_db)):
    rows = db.scalars(select(models.Media).order_by(models.Media.id.desc())).all()
    return [_serialize_media(m) for m in rows]


@router.post("/media", response_model=MediaRead, status_code=status.HTTP_201_CREATED)
async def upload_media(file: UploadFile = File(...), db: Session = Depends(get_db)):
    media = await store_upload(db, file)
    return _serialize_media(media)


@router.post("/media/video", response_model=MediaRead, status_code=status.HTTP_201_CREATED)
async def upload_video(file: UploadFile = File(...), db: Session = Depends(get_db)):
    """Upload a short MP4 or WebM clip for Focus Studio backgrounds (max LP_MAX_VIDEO_MB)."""
    media = await store_upload(db, file, kind="video")
    return _serialize_media(media)


@router.get("/media/{media_id}/file")
def get_media_file(media_id: int, db: Session = Depends(get_db)):
    media = db.get(models.Media, media_id)
    if media is None:
        raise HTTPException(status_code=404, detail="Media not found.")
    path = media_path(media.filename)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Media file is missing from disk.")
    return FileResponse(
        path,
        media_type=media.mime,
        headers={
            "Cache-Control": "private, max-age=86400",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.delete("/media/{media_id}", response_model=Message)
def delete_media(media_id: int, db: Session = Depends(get_db)):
    media = db.get(models.Media, media_id)
    if media is None:
        raise HTTPException(status_code=404, detail="Media not found.")
    profile = db.get(models.Profile, 1)
    if profile and profile.photo_media_id == media_id:
        raise HTTPException(status_code=409, detail="This image is the profile photograph.")
    if db.scalar(select(func.count()).select_from(models.Photo).where(models.Photo.media_id == media_id)):
        raise HTTPException(status_code=409, detail="This image is used by a Photo of the Month entry.")
    memories = db.scalars(select(models.Memory)).all()
    if any(media_id in (m.media_ids or []) for m in memories):
        raise HTTPException(status_code=409, detail="This image is used by a World Memory.")
    path = media_path(media.filename)
    if path.is_file():
        path.unlink()
    db.delete(media)
    db.commit()
    return Message(message="Media deleted")


# ------------------------------------------------------------------ workspace info
@router.get("/workspace")
def workspace_info(db: Session = Depends(get_db)):
    profile = db.get(models.Profile, 1)
    counts = {}
    for table in (
        "tasks",
        "goals",
        "courses",
        "projects",
        "competitions",
        "transactions",
        "workouts",
        "focus_sessions",
        "memories",
        "photos",
        "media",
    ):
        counts[table] = db.scalar(select(func.count()).select_from(Base.metadata.tables[table])) or 0
    return {
        "app": settings.app_name,
        "app_version": settings.app_version,
        "schema_version": current_version(engine),
        "profile_exists": profile is not None,
        "profile_name": profile.name if profile else None,
        "counts": counts,
        "backup_format": settings.backup_format,
        "backup_version": settings.backup_version,
    }
