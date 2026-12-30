"""Profile, settings, media and workspace info endpoints."""
from __future__ import annotations
from datetime import datetime
from typing import Any
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from .. import models
from ..cloud_auth import CloudUser, get_tenant_owner
from ..config import settings
from ..database import Base, engine, get_db
from ..media_utils import media_path, store_upload
from ..storage import download_private_object, delete_private_object
from ..migrations import current_version
from ..schemas import MediaRead, Message, ProfileCreate, ProfileRead, ProfileUpdate, SettingRead, SettingWrite
router = APIRouter()

def _profile(db: Session, owner: CloudUser | None):
    return db.get(models.Profile, 1) if owner is None else db.scalar(select(models.CloudProfile).where(models.CloudProfile.owner_id == owner.id))

def _owned_media(db: Session, media_id: int, owner: CloudUser | None):
    q = select(models.Media).where(models.Media.id == media_id)
    return db.scalar(q.where(models.Media.owner_id == owner.id) if owner else q.where(models.Media.owner_id.is_(None)))

def _serialize_media(media: models.Media) -> dict[str, Any]:
    return {"id": media.id, "filename": media.filename, "original_name": media.original_name, "mime": media.mime, "size": media.size, "sha256": media.sha256, "created_at": media.created_at, "url": (f"{settings.public_url}/api/media/{media.id}/file" if media.owner_id else f"/api/media/{media.id}/file")}

@router.get("/profile", response_model=ProfileRead)
def get_profile(db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    profile = _profile(db, owner)
    if profile is None: raise HTTPException(status_code=404, detail="No workspace profile exists yet.")
    return profile

@router.post("/profile", response_model=ProfileRead, status_code=status.HTTP_201_CREATED)
def create_profile(payload: ProfileCreate, db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    if _profile(db, owner) is not None: raise HTTPException(status_code=409, detail="A workspace profile already exists.")
    if payload.photo_media_id is not None and _owned_media(db, payload.photo_media_id, owner) is None: raise HTTPException(status_code=422, detail="Profile photograph does not exist.")
    profile = models.CloudProfile(owner_id=owner.id, **payload.model_dump()) if owner else models.Profile(id=1, **payload.model_dump())
    db.add(profile); db.commit(); db.refresh(profile)
    return profile

@router.patch("/profile", response_model=ProfileRead)
def update_profile(payload: ProfileUpdate, db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    profile = _profile(db, owner)
    if profile is None: raise HTTPException(status_code=404, detail="No workspace profile exists yet.")
    changes = payload.model_dump(exclude_unset=True)
    if changes.get("photo_media_id") is not None and _owned_media(db, changes["photo_media_id"], owner) is None: raise HTTPException(status_code=422, detail="Profile photograph does not exist.")
    for key, value in changes.items(): setattr(profile, key, value)
    profile.updated_at = datetime.utcnow(); db.commit(); db.refresh(profile)
    return profile

@router.get("/settings", response_model=list[SettingRead])
def list_settings(db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    q = select(models.CloudAppSetting).where(models.CloudAppSetting.owner_id == owner.id).order_by(models.CloudAppSetting.key) if owner else select(models.AppSetting).order_by(models.AppSetting.key)
    return [SettingRead(key=r.key, value=r.value, updated_at=r.updated_at) for r in db.scalars(q).all()]

@router.put("/settings/{key}", response_model=SettingRead)
def put_setting(key: str, payload: SettingWrite, db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    if not key or len(key) > 120: raise HTTPException(status_code=422, detail="Invalid setting key.")
    if owner:
        row = db.scalar(select(models.CloudAppSetting).where(models.CloudAppSetting.owner_id == owner.id, models.CloudAppSetting.key == key))
        if row is None: row = models.CloudAppSetting(owner_id=owner.id, key=key, value=payload.value); db.add(row)
        else: row.value = payload.value; row.updated_at = datetime.utcnow()
    else:
        row = db.get(models.AppSetting, key)
        if row is None: row = models.AppSetting(key=key, value=payload.value); db.add(row)
        else: row.value = payload.value; row.updated_at = datetime.utcnow()
    db.commit(); db.refresh(row)
    return SettingRead(key=row.key, value=row.value, updated_at=row.updated_at)

@router.delete("/settings/{key}", response_model=Message)
def delete_setting(key: str, db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    row = db.scalar(select(models.CloudAppSetting).where(models.CloudAppSetting.owner_id == owner.id, models.CloudAppSetting.key == key)) if owner else db.get(models.AppSetting, key)
    if row is not None: db.delete(row); db.commit()
    return Message(message="Setting removed")

@router.get("/media", response_model=list[MediaRead])
def list_media(db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    q = select(models.Media).where(models.Media.owner_id == owner.id) if owner else select(models.Media).where(models.Media.owner_id.is_(None))
    return [_serialize_media(m) for m in db.scalars(q.order_by(models.Media.id.desc())).all()]

@router.post("/media", response_model=MediaRead, status_code=status.HTTP_201_CREATED)
async def upload_media(file: UploadFile = File(...), db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    return _serialize_media(await store_upload(db, file, owner_id=owner.id if owner else None))

@router.post("/media/video", response_model=MediaRead, status_code=status.HTTP_201_CREATED)
async def upload_video(file: UploadFile = File(...), db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    return _serialize_media(await store_upload(db, file, kind="video", owner_id=owner.id if owner else None))

@router.get("/media/{media_id}/file")
async def get_media_file(media_id: int, db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    media = _owned_media(db, media_id, owner)
    if media is None: raise HTTPException(status_code=404, detail="Media not found.")
    headers = {"Cache-Control": "private, no-store" if owner else "private, max-age=86400", "X-Content-Type-Options": "nosniff"}
    if owner:
        # The database lookup is owner-scoped; also reject malformed object keys.
        if not media.filename.startswith(f"{owner.id}/"):
            raise HTTPException(status_code=404, detail="Media not found.")
        content = await download_private_object(media.filename)
        return Response(content=content, media_type=media.mime, headers=headers)
    path = media_path(media.filename)
    if not path.is_file(): raise HTTPException(status_code=404, detail="Media file is missing from disk.")
    return FileResponse(path, media_type=media.mime, headers=headers)

@router.delete("/media/{media_id}", response_model=Message)
async def delete_media(media_id: int, db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    media = _owned_media(db, media_id, owner)
    if media is None: raise HTTPException(status_code=404, detail="Media not found.")
    profile = _profile(db, owner)
    if profile and profile.photo_media_id == media_id: raise HTTPException(status_code=409, detail="This image is the profile photograph.")
    pq = select(func.count()).select_from(models.Photo).where(models.Photo.media_id == media_id)
    mq = select(models.Memory)
    if owner: pq = pq.where(models.Photo.owner_id == owner.id); mq = mq.where(models.Memory.owner_id == owner.id)
    else: pq = pq.where(models.Photo.owner_id.is_(None)); mq = mq.where(models.Memory.owner_id.is_(None))
    if db.scalar(pq): raise HTTPException(status_code=409, detail="This image is used by a Photo of the Month entry.")
    if any(media_id in (m.media_ids or []) for m in db.scalars(mq).all()): raise HTTPException(status_code=409, detail="This image is used by a World Memory.")
    object_path = None
    local_path = None
    if owner:
        if not media.filename.startswith(f"{owner.id}/"):
            raise HTTPException(status_code=404, detail="Media not found.")
        object_path = media.filename
    else:
        local_path = media_path(media.filename)

    # Commit the metadata deletion first. If the database transaction fails,
    # the existing file/object remains available instead of leaving a broken row.
    db.delete(media)
    db.commit()

    if object_path:
        try:
            await delete_private_object(object_path)
        except Exception:
            # The object remains private and has no metadata row/API URL. Report
            # the cleanup state without pretending the workspace delete failed.
            return Message(message="Media deleted. A private storage object remains for maintenance cleanup.")
    elif local_path and local_path.is_file():
        try:
            local_path.unlink()
        except OSError:
            return Message(message="Media deleted. A local file remains for maintenance cleanup.")
    return Message(message="Media deleted")

@router.get("/workspace")
def workspace_info(db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    profile = _profile(db, owner); counts = {}
    for name in ("tasks", "goals", "courses", "projects", "competitions", "transactions", "workouts", "focus_sessions", "memories", "photos", "media"):
        table = Base.metadata.tables[name]; q = select(func.count()).select_from(table)
        if "owner_id" in table.c: q = q.where(table.c.owner_id == owner.id) if owner else q.where(table.c.owner_id.is_(None))
        counts[name] = db.scalar(q) or 0
    return {"app": settings.app_name, "app_version": settings.app_version, "schema_version": current_version(engine), "profile_exists": profile is not None, "profile_name": profile.name if profile else None, "counts": counts, "backup_format": settings.backup_format, "backup_version": settings.backup_version}
