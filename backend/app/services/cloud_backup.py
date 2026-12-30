"""Account-scoped ZIP backup workflows for cloud workspaces.

The legacy backup service remains unchanged for local mode. This module reuses
its validated ZIP format while deriving ownership exclusively from the
verified Supabase subject and storing cloud media/snapshots privately.
"""
from __future__ import annotations

import io
import json
import uuid
import zipfile
from datetime import datetime
from pathlib import PurePosixPath
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from .. import models
from ..config import settings
from ..services.backup import BackupError, TABLE_SPECS, SPEC_BY_NAME, _iso, _row_to_dict, _sha256
PRIVATE_CLOUD_SETTING_KEYS = {
    # Provider credentials and OAuth state are server-encrypted or short-lived;
    # they must never enter portable planner ZIPs and survive replace imports.
    "google_tokens", "google_oauth_tokens", "google_oauth_state",
    "google_calendar_sync_token", "google_calendar_sync_version",
    "youtube_oauth_tokens", "youtube_oauth_state",
}


from ..storage import (
    delete_private_object_sync,
    download_private_object_sync,
    upload_private_object_sync,
)


def _model(spec, owner_id: str):
    if spec.name == "profile":
        return models.CloudProfile
    if spec.name == "app_settings":
        return models.CloudAppSetting
    return spec.model


def _owned_query(model, owner_id: str):
    query = select(model)
    if hasattr(model, "owner_id"):
        query = query.where(model.owner_id == owner_id)
    elif model is models.Exercise:
        query = query.where(model.is_custom.is_(False))
    return query


def export_cloud_backup(db: Session, owner_id: str) -> bytes:
    tables: dict[str, list[dict[str, Any]]] = {}
    media_objects: list[tuple[str, bytes]] = []
    media_rows: list[models.Media] = []

    for spec in TABLE_SPECS:
        model = _model(spec, owner_id)
        rows = db.scalars(_owned_query(model, owner_id)).all()
        if spec.name == "app_settings":
            rows = [row for row in rows if row.key not in PRIVATE_CLOUD_SETTING_KEYS]
        serialized = []
        for row in rows:
            item = _row_to_dict(model, row)
            item.pop("owner_id", None)
            if spec.name == "media":
                media_rows.append(row)
                item["url"] = f"/api/media/{row.id}/file"
            serialized.append(item)
        tables[spec.name] = serialized

    files_meta = []
    for media in media_rows:
        if not media.filename.startswith(f"{owner_id}/"):
            raise BackupError("A media record has an invalid private object path.", status_code=500)
        try:
            blob = download_private_object_sync(media.filename)
        except RuntimeError as exc:
            raise BackupError(str(exc), status_code=502) from exc
        archive_path = f"media/{media.id}_{PurePosixPath(media.filename).name}"
        files_meta.append({
            "media_id": media.id,
            "path": archive_path,
            "sha256": _sha256(blob),
            "size": len(blob),
        })
        media_objects.append((archive_path, blob))

    exported_at = datetime.utcnow().isoformat() + "Z"
    counts = {name: len(rows) for name, rows in tables.items()}
    data = {
        "format": settings.backup_format,
        "version": settings.backup_version,
        "app_version": settings.app_version,
        "exported_at": exported_at,
        "tables": tables,
    }
    data_bytes = json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    manifest = {
        "format": settings.backup_format,
        "version": settings.backup_version,
        "app_version": settings.app_version,
        "exported_at": exported_at,
        "data_file": "data.json",
        "data_sha256": _sha256(data_bytes),
        "counts": counts,
        "files": files_meta,
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(manifest, indent=2, sort_keys=True).encode("utf-8"))
        archive.writestr("data.json", data_bytes)
        for archive_path, blob in media_objects:
            archive.writestr(archive_path, blob)
    return buffer.getvalue()


def _upload_media(owner_id: str, raw: dict, blob: bytes) -> str:
    from ..media_utils import detect_image, detect_video

    ext = settings.allowed_image_types.get(raw["mime"]) or settings.allowed_video_types.get(raw["mime"])
    if ext is None:
        raise BackupError("Backup contains a media type that is not allowed.")
    detected = detect_video(blob) if raw["mime"].startswith("video/") else detect_image(blob)
    if detected is None or detected[0] != raw["mime"]:
        raise BackupError("Backup media content does not match its declared file type.")
    filename = f"{owner_id}/{uuid.uuid4().hex}{ext}"
    try:
        upload_private_object_sync(filename, blob, raw["mime"])
    except RuntimeError as exc:
        raise BackupError(str(exc), status_code=502) from exc
    return filename


def _delete_objects(paths: list[str]) -> None:
    for path in paths:
        try:
            delete_private_object_sync(path)
        except RuntimeError:
            # A failed cleanup leaves a private orphan, never another account's data.
            pass


def _resolve_reference(
    db: Session,
    owner_id: str,
    table_name: str,
    old_id: int,
    id_map: dict[str, dict[int, int]],
) -> int:
    mapped = id_map[table_name].get(old_id)
    if mapped is not None:
        return mapped
    spec = SPEC_BY_NAME[table_name]
    model = _model(spec, owner_id)
    row = db.scalar(_owned_query(model, owner_id).where(model.id == old_id))
    if row is None:
        raise BackupError(f"Backup contains a reference to a missing or unowned {table_name} record.")
    return old_id


def _apply_replace(db: Session, parsed, owner_id: str) -> dict[str, Any]:
    old_media = [m.filename for m in db.scalars(
        select(models.Media).where(models.Media.owner_id == owner_id)
    ).all()]
    uploaded: list[str] = []
    id_map: dict[str, dict[int, int]] = {spec.name: {} for spec in TABLE_SPECS}
    try:
        db.execute(delete(models.CloudProfile).where(models.CloudProfile.owner_id == owner_id))
        for setting in db.scalars(select(models.CloudAppSetting).where(
            models.CloudAppSetting.owner_id == owner_id,
        )).all():
            if setting.key not in PRIVATE_CLOUD_SETTING_KEYS:
                db.delete(setting)
        for spec in reversed(TABLE_SPECS):
            # Account settings were already selectively cleared above. Keep
            # encrypted provider credentials and in-flight OAuth state intact
            # when replacing planner data from a portable ZIP backup.
            if spec.name == "app_settings":
                continue
            model = _model(spec, owner_id)
            if hasattr(model, "owner_id"):
                db.execute(delete(model).where(model.owner_id == owner_id))
        db.flush()

        for spec in TABLE_SPECS:
            model = _model(spec, owner_id)
            deferred_tasks: list[tuple[Any, int]] = []
            for raw_data in parsed.data[spec.name]:
                row = dict(raw_data)
                old_id = row.pop("id", None)
                row.pop("owner_id", None)
                if spec.name == "app_settings" and row.get("key") in PRIVATE_CLOUD_SETTING_KEYS:
                    continue
                if spec.name == "exercises" and not row.get("is_custom"):
                    continue  # The shared seeded catalogue is never imported.
                if spec.name == "exercises":
                    row["is_custom"] = True
                if spec.name == "media":
                    filename = _upload_media(owner_id, row, parsed.files[old_id])
                    uploaded.append(filename)
                    row["filename"] = filename
                    row["sha256"] = _sha256(parsed.files[old_id])
                    row["size"] = len(parsed.files[old_id])
                    row["owner_id"] = owner_id
                for column, parent_table in spec.fks.items():
                    if row.get(column) is not None:
                        if spec.name == "tasks" and column == "parent_id":
                            continue
                        row[column] = _resolve_reference(db, owner_id, parent_table, row[column], id_map)
                for column, parent_table in spec.json_fks.items():
                    if row.get(column):
                        row[column] = [
                            _resolve_reference(db, owner_id, parent_table, value, id_map)
                            for value in row[column]
                        ]
                if hasattr(model, "owner_id"):
                    row["owner_id"] = owner_id
                deferred_parent = row.get("parent_id") if spec.name == "tasks" else None
                if deferred_parent is not None:
                    row["parent_id"] = None
                obj = model(**row)
                db.add(obj)
                db.flush()
                if old_id is not None:
                    id_map[spec.name][old_id] = obj.id
                if deferred_parent is not None:
                    deferred_tasks.append((obj, deferred_parent))
            if spec.name == "tasks":
                for obj, parent_id in deferred_tasks:
                    obj.parent_id = _resolve_reference(db, owner_id, "tasks", parent_id, id_map)
                db.flush()
        db.commit()
    except BackupError:
        db.rollback()
        _delete_objects(uploaded)
        raise
    except (IntegrityError, SQLAlchemyError) as exc:
        db.rollback()
        _delete_objects(uploaded)
        raise BackupError("The account backup could not be restored. Existing account data was kept.") from exc
    _delete_objects(old_media)
    return {
        "added": {spec.name: len(parsed.data[spec.name]) for spec in TABLE_SPECS if parsed.data[spec.name]},
        "skipped": {"exercises": len(parsed.data["exercises"])} if parsed.data["exercises"] else {},
        "media_files_written": len(uploaded),
    }


def _apply_merge(db: Session, parsed, owner_id: str) -> dict[str, Any]:
    id_map: dict[str, dict[int, int]] = {spec.name: {} for spec in TABLE_SPECS}
    added: dict[str, int] = {}
    skipped: dict[str, int] = {}
    uploaded: list[str] = []

    def bump(bucket: dict[str, int], key: str) -> None:
        bucket[key] = bucket.get(key, 0) + 1

    try:
        for spec in TABLE_SPECS:
            model = _model(spec, owner_id)
            rows = parsed.data[spec.name]
            if spec.name == "exercises":
                rows = [row for row in rows if row.get("is_custom")]
            if not rows:
                continue
            deferred_tasks: list[tuple[Any, int]] = []
            for raw_data in rows:
                row = dict(raw_data)
                old_id = row.pop("id", None)
                row.pop("owner_id", None)
                if spec.name == "app_settings" and row.get("key") in PRIVATE_CLOUD_SETTING_KEYS:
                    bump(skipped, spec.name)
                    continue
                if spec.name == "exercises":
                    if not row.get("is_custom"):
                        bump(skipped, spec.name)
                        continue
                    row["is_custom"] = True

                if spec.name == "profile":
                    existing = db.scalar(select(model).where(model.owner_id == owner_id))
                    if existing is not None:
                        if old_id is not None:
                            id_map[spec.name][old_id] = existing.id
                        bump(skipped, spec.name)
                        continue
                elif spec.name == "app_settings":
                    existing = db.scalar(select(model).where(model.owner_id == owner_id, model.key == row["key"]))
                    if existing is not None:
                        bump(skipped, spec.name)
                        continue
                elif spec.name == "exercises":
                    existing = db.scalar(select(model).where(
                        model.owner_id == owner_id,
                        model.name == row["name"],
                        model.is_custom.is_(True),
                    ))
                    if existing is not None:
                        if old_id is not None:
                            id_map[spec.name][old_id] = existing.id
                        bump(skipped, spec.name)
                        continue
                elif spec.name == "media":
                    existing = db.scalar(select(model).where(model.owner_id == owner_id, model.sha256 == row["sha256"]))
                    if existing is not None:
                        if old_id is not None:
                            id_map[spec.name][old_id] = existing.id
                        bump(skipped, spec.name)
                        continue
                    blob = parsed.files[old_id]
                    filename = _upload_media(owner_id, row, blob)
                    uploaded.append(filename)
                    row["filename"] = filename
                    row["sha256"] = _sha256(blob)
                    row["size"] = len(blob)

                if spec.natural and spec.name not in ("app_settings", "exercises"):
                    filters = {key: row.get(key) for key in spec.natural}
                    if all(value is not None for value in filters.values()):
                        query = select(model).filter_by(**filters)
                        if hasattr(model, "owner_id"):
                            query = query.where(model.owner_id == owner_id)
                        existing = db.scalar(query)
                        if existing is not None:
                            if old_id is not None:
                                id_map[spec.name][old_id] = existing.id
                            bump(skipped, spec.name)
                            continue

                for column, parent_table in spec.fks.items():
                    if row.get(column) is not None:
                        row[column] = _resolve_reference(db, owner_id, parent_table, row[column], id_map)
                for column, parent_table in spec.json_fks.items():
                    if row.get(column):
                        row[column] = [
                            _resolve_reference(db, owner_id, parent_table, value, id_map)
                            for value in row[column]
                        ]
                if hasattr(model, "owner_id"):
                    row["owner_id"] = owner_id
                deferred_parent = row.get("parent_id") if spec.name == "tasks" else None
                if deferred_parent is not None:
                    row["parent_id"] = None
                obj = model(**row)
                db.add(obj)
                db.flush()
                if old_id is not None:
                    id_map[spec.name][old_id] = obj.id
                if deferred_parent is not None:
                    deferred_tasks.append((obj, deferred_parent))
                bump(added, spec.name)
            if spec.name == "tasks":
                for obj, parent_id in deferred_tasks:
                    obj.parent_id = _resolve_reference(db, owner_id, "tasks", parent_id, id_map)
                db.flush()
        db.commit()
    except BackupError:
        db.rollback()
        _delete_objects(uploaded)
        raise
    except (IntegrityError, SQLAlchemyError) as exc:
        db.rollback()
        _delete_objects(uploaded)
        raise BackupError("The account backup conflicts with existing data and was not imported.") from exc
    return {"added": added, "skipped": skipped, "media_files_written": len(uploaded), "warnings": list(parsed.warnings)}


def _create_safety_backup(db: Session, owner_id: str) -> str | None:
    has_data = False
    for spec in TABLE_SPECS:
        if spec.name == "exercises":
            continue
        model = _model(spec, owner_id)
        if db.scalar(_owned_query(model, owner_id).limit(1)) is not None:
            has_data = True
            break
    if not has_data:
        return None
    blob = export_cloud_backup(db, owner_id)
    stamp = datetime.utcnow().strftime("%Y%m%d-%H%M%S")
    filename = f"cloud-safety-{stamp}-{uuid.uuid4().hex[:8]}.zip"
    object_path = f"{owner_id}/safety-backups/{filename}"
    try:
        upload_private_object_sync(object_path, blob, "application/zip")
    except RuntimeError as exc:
        raise BackupError(f"Could not create the pre-import safety snapshot: {exc}", status_code=502) from exc
    db.add(models.CloudSafetyBackup(
        owner_id=owner_id,
        filename=filename,
        object_path=object_path,
        size=len(blob),
    ))
    try:
        db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        _delete_objects([object_path])
        raise BackupError("Could not record the pre-import safety snapshot. Nothing was replaced.", status_code=500) from exc
    return filename


def apply_cloud_backup(db: Session, parsed, mode: str, owner_id: str) -> dict[str, Any]:
    if mode not in ("merge", "replace"):
        raise BackupError("Import mode must be 'merge' or 'replace'.")
    safety_name = _create_safety_backup(db, owner_id) if mode == "replace" else None
    result = _apply_replace(db, parsed, owner_id) if mode == "replace" else _apply_merge(db, parsed, owner_id)
    result["mode"] = mode
    result["safety_backup"] = safety_name
    return result


def list_cloud_safety_backups(db: Session, owner_id: str) -> list[dict[str, Any]]:
    rows = db.scalars(
        select(models.CloudSafetyBackup)
        .where(models.CloudSafetyBackup.owner_id == owner_id)
        .order_by(models.CloudSafetyBackup.created_at.desc())
    ).all()
    return [{
        "name": row.filename,
        "size": row.size,
        "created_at": row.created_at.isoformat() + "Z",
    } for row in rows]


def get_cloud_safety_backup(db: Session, owner_id: str, name: str) -> bytes:
    row = db.scalar(select(models.CloudSafetyBackup).where(
        models.CloudSafetyBackup.owner_id == owner_id,
        models.CloudSafetyBackup.filename == name,
    ))
    if row is None or not row.object_path.startswith(f"{owner_id}/safety-backups/"):
        raise BackupError("Safety backup not found.", status_code=404)
    try:
        return download_private_object_sync(row.object_path)
    except RuntimeError as exc:
        raise BackupError(str(exc), status_code=502) from exc
