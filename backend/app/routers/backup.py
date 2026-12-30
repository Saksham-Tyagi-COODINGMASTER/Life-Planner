"""Backup export, preview and import endpoints."""
from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from sqlalchemy import Date, DateTime
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from .. import models
from ..cloud_auth import CloudUser, get_tenant_owner, require_local_workspace
from ..config import settings
from ..database import get_db
from ..services import backup as backup_service
from ..services import cloud_backup as cloud_backup_service
from ..services.backup import BackupError

router = APIRouter(prefix="/backup", tags=["Backup & Recovery"])


def _raise(exc: BackupError):
    raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.get("/export")
def export_backup(db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    try:
        blob = cloud_backup_service.export_cloud_backup(db, owner.id) if owner else backup_service.export_backup(db)
    except BackupError as exc:
        _raise(exc)
    stamp = datetime.utcnow().strftime("%Y%m%d-%H%M%S")
    filename = f"lifetime-planner-backup-{stamp}.zip"
    return Response(
        content=blob,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Content-Length": str(len(blob)),
            "X-Backup-Filename": filename,
        },
    )


async def _read_upload(file: UploadFile) -> bytes:
    limit = settings.max_backup_uncompressed_mb * 1024 * 1024
    raw = await file.read(limit + 1)
    if len(raw) > limit:
        raise HTTPException(status_code=413, detail="The backup file is too large.")
    return raw


@router.post("/preview")
async def preview_backup(file: UploadFile = File(...)):
    raw = await _read_upload(file)
    try:
        parsed = backup_service.parse_backup(raw)
    except BackupError as exc:
        _raise(exc)
    return backup_service.preview_backup(parsed)


@router.post("/import")
async def import_backup(
    file: UploadFile = File(...),
    mode: str = Form("merge"),
    confirm_replace: bool = Form(False),
    db: Session = Depends(get_db),
    owner: CloudUser | None = Depends(get_tenant_owner),
):
    raw = await _read_upload(file)
    try:
        parsed = backup_service.parse_backup(raw)
        if mode not in ("merge", "replace"):
            raise BackupError("Import mode must be 'merge' or 'replace'.")
        if mode == "replace" and not confirm_replace:
            raise BackupError(
                "Replace mode needs explicit confirmation. Nothing was changed."
            )
        preview = backup_service.preview_backup(parsed)
        result = cloud_backup_service.apply_cloud_backup(db, parsed, mode, owner.id) if owner else backup_service.apply_backup(db, parsed, mode)
    except BackupError as exc:
        _raise(exc)
    result["preview"] = preview
    result["message"] = (
        "Backup merged into your workspace." if mode == "merge" else "Workspace replaced from backup."
    )
    return result


def _row(model, data: dict, **overrides):
    """Build a model from a browser record, ignoring ids and unknown keys."""
    values = {}
    for column in model.__table__.columns:
        name = column.name
        if name == "id" or name not in data:
            continue
        value = data[name]
        if isinstance(value, str) and isinstance(column.type, (Date, DateTime)):
            if not value:
                value = None
            else:
                parsed = datetime.fromisoformat(value.removesuffix("Z"))
                value = parsed if isinstance(column.type, DateTime) else parsed.date()
        values[name] = value
    values.update(overrides)
    return model(**values)


@router.post("/import-browser")
def import_browser_data(payload: dict, db: Session = Depends(get_db), _local_only: None = Depends(require_local_workspace)):
    """Copy a browser-only planner into an empty workspace, all or nothing."""
    if db.get(models.Profile, 1) is not None:
        raise HTTPException(status_code=409, detail="This workspace already has a profile. Nothing was changed.")
    try:
        profile = payload["profile"]
        if not str(profile["name"]).strip():
            raise ValueError("The profile has no name.")
        tables = payload.get("tables") or {}
        db.add(_row(models.Profile, profile, id=1, photo_media_id=None))

        for item in tables.get("settings", []):
            db.merge(models.AppSetting(key=item["key"], value=item.get("value")))

        def add(name, model, refs=None):
            ids = {}
            for item in tables.get(name, []):
                links = {field: target.get(item.get(field)) for field, target in (refs or {}).items()}
                obj = _row(model, item, **links)
                db.add(obj)
                db.flush()
                ids[item.get("id")] = obj.id
            return ids

        projects = add("projects", models.Project)
        goals = add("goals", models.Goal)
        add("milestones", models.Milestone, {"goal_id": goals})
        tasks = add("tasks", models.Task, {"project_id": projects, "parent_id": {}})
        for item in tables.get("tasks", []):
            if item.get("parent_id") in tasks:
                db.get(models.Task, tasks[item["id"]]).parent_id = tasks[item["parent_id"]]
        add("daily_notes", models.DailyNote)
        add("reflections", models.Reflection)
        add("achievements", models.Achievement)
        add("calendar_events", models.CalendarEvent)
        db.commit()
    except (KeyError, TypeError, ValueError, AttributeError, SQLAlchemyError) as exc:
        db.rollback()
        raise HTTPException(status_code=422, detail="That browser data could not be imported. Nothing was changed.") from exc
    return {"message": "Your browser planner was copied to the server."}


@router.get("/safety-backups")
def list_safety_backups(db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    return cloud_backup_service.list_cloud_safety_backups(db, owner.id) if owner else backup_service.list_safety_backups()


@router.get("/safety-backups/{name}")
def download_safety_backup(name: str, db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    if owner:
        try:
            blob = cloud_backup_service.get_cloud_safety_backup(db, owner.id, name)
        except BackupError as exc:
            _raise(exc)
        return Response(content=blob, media_type="application/zip", headers={"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "private, no-store"})
    try:
        path = backup_service.safety_backup_path(name)
    except BackupError as exc:
        _raise(exc)
    return FileResponse(path, media_type="application/zip", filename=name)
