"""Versioned backup export / validation / import (ZIP with JSON + media files)."""
from __future__ import annotations

import hashlib
import io
import json
import re
import uuid
import zipfile
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path, PurePosixPath
from typing import Any

from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from .. import models, schemas
from ..config import settings

SAFE_MEDIA_NAME = re.compile(r"^[A-Za-z0-9._-]+$")
MAX_MANIFEST_BYTES = 5 * 1024 * 1024
MAX_DATA_BYTES = 512 * 1024 * 1024

class BackupError(Exception):
    def __init__(self, detail: str, status_code: int = 400) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


@dataclass
class TableSpec:
    name: str
    model: type
    schema: type[BaseModel]
    fks: dict[str, str] = field(default_factory=dict)
    json_fks: dict[str, str] = field(default_factory=dict)
    natural: tuple[str, ...] = ()


# Parent-first order. Reversed for deletion.
TABLE_SPECS: list[TableSpec] = [
    TableSpec("media", models.Media, schemas.MediaRead),
    TableSpec("profile", models.Profile, schemas.ProfileRead, fks={"photo_media_id": "media"}),
    TableSpec("app_settings", models.AppSetting, schemas.SettingRead, natural=("key",)),
    TableSpec("projects", models.Project, schemas.ProjectRead),
    TableSpec(
        "tasks",
        models.Task,
        schemas.TaskRead,
        fks={"project_id": "projects", "parent_id": "tasks"},
    ),
    TableSpec("daily_notes", models.DailyNote, schemas.DailyNoteRead, natural=("date",)),
    TableSpec("goals", models.Goal, schemas.GoalRead),
    TableSpec("milestones", models.Milestone, schemas.MilestoneRead, fks={"goal_id": "goals"}),
    TableSpec("reflections", models.Reflection, schemas.ReflectionRead, natural=("kind", "period")),
    TableSpec("achievements", models.Achievement, schemas.AchievementRead),
    TableSpec("courses", models.Course, schemas.CourseRead),
    TableSpec("assignments", models.Assignment, schemas.AssignmentRead, fks={"course_id": "courses"}),
    TableSpec("attendance", models.AttendanceRecord, schemas.AttendanceRecordRead, fks={"course_id": "courses"}),
    TableSpec("study_sessions", models.StudySession, schemas.StudySessionRead, fks={"course_id": "courses"}),
    TableSpec("coding_profiles", models.CodingProfile, schemas.CodingProfileRead, natural=("platform",)),
    TableSpec("coding_problems", models.CodingProblem, schemas.CodingProblemRead, natural=("external_id",)),
    TableSpec("coding_contests", models.CodingContest, schemas.CodingContestRead, natural=("external_id",)),
    TableSpec("project_milestones", models.ProjectMilestone, schemas.ProjectMilestoneRead, fks={"project_id": "projects"}),
    TableSpec("competitions", models.Competition, schemas.CompetitionRead),
    TableSpec("transactions", models.Transaction, schemas.TransactionRead),
    TableSpec("budgets", models.Budget, schemas.BudgetRead, natural=("category", "month")),
    TableSpec("savings_goals", models.SavingsGoal, schemas.SavingsGoalRead),
    TableSpec("exercises", models.Exercise, schemas.ExerciseRead, natural=("name",)),
    TableSpec("workouts", models.Workout, schemas.WorkoutRead),
    TableSpec("workout_sets", models.WorkoutSet, schemas.WorkoutSetRead, fks={"workout_id": "workouts"}),
    TableSpec("body_metrics", models.BodyMetric, schemas.BodyMetricRead),
    TableSpec("fitness_goals", models.FitnessGoal, schemas.FitnessGoalRead),
    TableSpec("focus_sessions", models.FocusSession, schemas.FocusSessionRead),
    TableSpec("memories", models.Memory, schemas.MemoryRead, json_fks={"media_ids": "media"}),
    TableSpec("photos", models.Photo, schemas.PhotoRead, fks={"media_id": "media"}),
    TableSpec("calendar_events", models.CalendarEvent, schemas.CalendarEventRead),
    TableSpec("youtube_channels", models.YouTubeChannel, schemas.YouTubeChannelRead),
    TableSpec("youtube_videos", models.YouTubeVideo, schemas.YouTubeVideoRead, fks={"channel_id": "youtube_channels"}),
]
SPEC_BY_NAME = {spec.name: spec for spec in TABLE_SPECS}


def _iso(value: Any) -> Any:
    if isinstance(value, (datetime,)):
        return value.isoformat()
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return value


def _row_to_dict(model, obj) -> dict[str, Any]:
    return {c.name: _iso(getattr(obj, c.name)) for c in model.__table__.columns}


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


# ------------------------------------------------------------------ export
def export_backup(db: Session) -> bytes:
    tables: dict[str, list[dict[str, Any]]] = {}
    for spec in TABLE_SPECS:
        query = select(spec.model)
        if hasattr(spec.model, "owner_id"):
            query = query.where(spec.model.owner_id.is_(None))
        rows = db.scalars(query).all()
        tables[spec.name] = [_row_to_dict(spec.model, row) for row in rows]

    files_meta: list[dict[str, Any]] = []
    media_blobs: list[tuple[str, bytes]] = []
    local_media = db.scalars(select(models.Media).where(models.Media.owner_id.is_(None))).all()
    for media_row, media in zip(tables["media"], local_media, strict=True):
        path = (settings.media_dir / media.filename).resolve()
        if path.parent != settings.media_dir.resolve() or not path.is_file():
            raise BackupError(
                f"Media file for image #{media.id} ({media.original_name}) is missing on disk. "
                "Restore the file or remove the broken reference before exporting.",
                status_code=500,
            )
        blob = path.read_bytes()
        archive_path = f"media/{media.id}_{media.filename}"
        files_meta.append(
            {"media_id": media.id, "path": archive_path, "sha256": _sha256(blob), "size": len(blob)}
        )
        media_blobs.append((archive_path, blob))
        media_row["url"] = f"/api/media/{media.id}/file"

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
    manifest_bytes = json.dumps(manifest, indent=2, sort_keys=True).encode("utf-8")

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", manifest_bytes)
        archive.writestr("data.json", data_bytes)
        for archive_path, blob in media_blobs:
            archive.writestr(archive_path, blob)
    return buffer.getvalue()


# ------------------------------------------------------------------ parse / validate
@dataclass
class ParsedBackup:
    manifest: dict[str, Any]
    data: dict[str, list[dict[str, Any]]]
    files: dict[int, bytes]
    warnings: list[str]


def _check_entry_name(name: str) -> None:
    if "\x00" in name or "\\" in name:
        raise BackupError("Backup archive contains an unsafe file path.")
    if name.startswith("/") or (len(name) >= 2 and name[1] == ":"):
        raise BackupError("Backup archive contains an absolute path.")
    parts = PurePosixPath(name).parts
    if not parts or any(part in ("", ".", "..") for part in parts):
        raise BackupError("Backup archive contains a path traversal entry.")
    if name in ("manifest.json", "data.json"):
        return
    if len(parts) == 2 and parts[0] == "media" and SAFE_MEDIA_NAME.fullmatch(parts[1]):
        return
    raise BackupError(f"Backup archive contains an unexpected entry: {name[:80]}")


def parse_backup(raw: bytes) -> ParsedBackup:
    if not raw:
        raise BackupError("The uploaded file is empty.")
    max_compressed = settings.max_backup_uncompressed_mb * 1024 * 1024
    if len(raw) > max_compressed:
        raise BackupError("The backup file is too large.")
    if not zipfile.is_zipfile(io.BytesIO(raw)):
        raise BackupError("This is not a valid Lifetime Planner backup archive (ZIP expected).")
    warnings: list[str] = []
    try:
        archive = zipfile.ZipFile(io.BytesIO(raw))
    except zipfile.BadZipFile as exc:
        raise BackupError("The backup archive is damaged and cannot be opened.") from exc

    with archive:
        infos = archive.infolist()
        names: list[str] = []
        total_uncompressed = 0
        for info in infos:
            _check_entry_name(info.filename)
            if info.flag_bits & 0x1:
                raise BackupError("Encrypted archives are not supported.")
            if info.is_dir():
                raise BackupError("Backup archive contains unexpected directory entries.")
            total_uncompressed += info.file_size
            if total_uncompressed > max_compressed:
                raise BackupError("The backup archive expands beyond the allowed size limit.")
            names.append(info.filename)
        if len(set(names)) != len(names):
            raise BackupError("Backup archive contains duplicate entries.")
        if "manifest.json" not in names:
            raise BackupError("Backup archive is missing manifest.json.")
        if "data.json" not in names:
            raise BackupError("Backup archive is missing data.json.")

        manifest_info = archive.getinfo("manifest.json")
        if manifest_info.file_size > MAX_MANIFEST_BYTES:
            raise BackupError("Backup manifest is too large.")
        try:
            manifest = json.loads(archive.read("manifest.json").decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise BackupError("Backup manifest is not valid JSON.") from exc
        if not isinstance(manifest, dict):
            raise BackupError("Backup manifest has an invalid structure.")
        if manifest.get("format") != settings.backup_format:
            raise BackupError("This ZIP is not a Lifetime Planner backup.")
        version = manifest.get("version")
        if not isinstance(version, int) or version < 1:
            raise BackupError("Backup manifest has an invalid format version.")
        if version > settings.backup_version:
            raise BackupError(
                f"This backup was made by a newer version (format v{version}) than this app supports "
                f"(v{settings.backup_version}). Update Lifetime Planner before importing it."
            )

        data_info = archive.getinfo("data.json")
        if data_info.file_size > MAX_DATA_BYTES:
            raise BackupError("Backup data is too large.")
        data_bytes = archive.read("data.json")
        if manifest.get("data_sha256") != _sha256(data_bytes):
            raise BackupError("Integrity check failed: data.json does not match its checksum in the manifest.")
        try:
            data = json.loads(data_bytes.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise BackupError("Backup data.json is not valid JSON.") from exc
        if not isinstance(data, dict) or data.get("format") != settings.backup_format:
            raise BackupError("Backup data has an invalid format marker.")
        if data.get("version") != version:
            raise BackupError("Backup data version does not match the manifest version.")

        raw_tables = data.get("tables")
        if not isinstance(raw_tables, dict):
            raise BackupError("Backup data is missing the tables section.")
        unknown = set(raw_tables) - set(SPEC_BY_NAME)
        if unknown:
            raise BackupError(f"Backup contains unknown tables: {', '.join(sorted(unknown))}")
        tables: dict[str, list[dict[str, Any]]] = {}
        counts: dict[str, int] = {}
        for spec in TABLE_SPECS:
            rows = raw_tables.get(spec.name, [])
            if not isinstance(rows, list):
                raise BackupError(f"Table '{spec.name}' has an invalid structure.")
            validated: list[dict[str, Any]] = []
            seen_ids: set[Any] = set()
            for index, row in enumerate(rows):
                if not isinstance(row, dict):
                    raise BackupError(f"Table '{spec.name}' row {index + 1} is not an object.")
                try:
                    model = spec.schema.model_validate(row)
                except Exception as exc:  # pydantic ValidationError
                    message = str(exc).splitlines()[0]
                    raise BackupError(f"Invalid data in table '{spec.name}' row {index + 1}: {message}") from exc
                dumped = model.model_dump()
                if spec.name == "media":
                    dumped.pop("url", None)
                if spec.name == "app_settings":
                    pk = dumped.get("key")
                else:
                    pk = dumped.get("id")
                if pk in seen_ids:
                    raise BackupError(f"Table '{spec.name}' contains duplicate primary keys.")
                seen_ids.add(pk)
                validated.append(dumped)
            tables[spec.name] = validated
            counts[spec.name] = len(validated)

        manifest_counts = manifest.get("counts")
        if isinstance(manifest_counts, dict):
            for name, expected in manifest_counts.items():
                if counts.get(name, 0) != expected:
                    raise BackupError(
                        f"Integrity check failed: row count for '{name}' is {counts.get(name, 0)} but the manifest says {expected}."
                    )
        else:
            raise BackupError("Backup manifest is missing record counts.")

        manifest_files = manifest.get("files")
        if not isinstance(manifest_files, list):
            raise BackupError("Backup manifest is missing the files list.")
        files: dict[int, bytes] = {}
        listed_paths: set[str] = set()
        for entry in manifest_files:
            if not isinstance(entry, dict):
                raise BackupError("Backup manifest contains an invalid file entry.")
            media_id = entry.get("media_id")
            path = entry.get("path")
            if not isinstance(media_id, int) or not isinstance(path, str):
                raise BackupError("Backup manifest contains an invalid file entry.")
            _check_entry_name(path)
            if not path.startswith("media/"):
                raise BackupError("Backup manifest references a file outside the media folder.")
            if path not in names:
                raise BackupError(f"Integrity check failed: {path} is listed in the manifest but missing from the archive.")
            if path in listed_paths:
                raise BackupError("Backup manifest lists the same file twice.")
            listed_paths.add(path)
            blob = archive.read(path)
            if _sha256(blob) != entry.get("sha256") or len(blob) != entry.get("size"):
                raise BackupError(f"Integrity check failed: {path} is damaged or does not match its checksum.")
            files[media_id] = blob

        extra_media_entries = [n for n in names if n.startswith("media/") and n not in listed_paths]
        if extra_media_entries:
            raise BackupError("Backup archive contains media files that are not listed in the manifest.")

        media_ids = {row["id"] for row in tables["media"]}
        missing = sorted(media_ids - set(files))
        if missing:
            raise BackupError(
                "Backup is incomplete: media files are missing for image ids " + ", ".join(map(str, missing))
            )
        orphan_files = sorted(set(files) - media_ids)
        if orphan_files:
            warnings.append("The archive contains unreferenced media files; they will be ignored.")
            for media_id in orphan_files:
                files.pop(media_id, None)

        profile_rows = tables["profile"]
        if len(profile_rows) > 1:
            raise BackupError("Backup contains more than one profile, which is not valid.")
        return ParsedBackup(manifest=manifest, data=tables, files=files, warnings=warnings)


def preview_backup(parsed: ParsedBackup) -> dict[str, Any]:
    profile = parsed.data["profile"][0] if parsed.data["profile"] else None
    counts = {spec.name: len(parsed.data[spec.name]) for spec in TABLE_SPECS if parsed.data[spec.name]}
    total_records = sum(len(rows) for rows in parsed.data.values())
    profile_out = None
    if profile:
        profile_out = {
            "name": profile["name"],
            "country": profile.get("country", ""),
            "date_of_birth": _iso(profile.get("date_of_birth")),
            "bio": profile.get("bio", ""),
        }
    return {
        "valid": True,
        "format": parsed.manifest.get("format"),
        "version": parsed.manifest.get("version"),
        "app_version": parsed.manifest.get("app_version"),
        "exported_at": parsed.manifest.get("exported_at"),
        "counts": counts,
        "total_records": total_records,
        "media_files": len(parsed.files),
        "media_bytes": sum(len(b) for b in parsed.files.values()),
        "profile": profile_out,
        "warnings": parsed.warnings,
    }


# ------------------------------------------------------------------ apply
def _write_new_media_file(blob: bytes, ext: str) -> str:
    settings.ensure_dirs()
    filename = f"{uuid.uuid4().hex}{ext}"
    target = (settings.media_dir / filename).resolve()
    if target.parent != settings.media_dir.resolve():
        raise BackupError("Invalid media target path.")
    target.write_bytes(blob)
    return filename


def _remove_files(filenames: list[str]) -> None:
    root = settings.media_dir.resolve()
    for filename in filenames:
        path = (root / filename).resolve()
        if path.parent == root and path.is_file():
            try:
                path.unlink()
            except OSError:
                pass


def _ext_for_mime(mime: str) -> str:
    return (
        settings.allowed_image_types.get(mime)
        or settings.allowed_video_types.get(mime)
        or ".bin"
    )


def _rewrite_json_ids(value: Any, id_map: dict[int, int]) -> Any:
    if isinstance(value, dict):
        return {k: _rewrite_json_ids(v, id_map) for k, v in value.items()}
    if isinstance(value, list):
        return [_rewrite_json_ids(v, id_map) for v in value]
    if isinstance(value, int) and not isinstance(value, bool):
        return id_map.get(value, value)
    return value


def _apply_replace(db: Session, parsed: ParsedBackup) -> dict[str, Any]:
    old_media = [m.filename for m in db.scalars(select(models.Media).where(models.Media.owner_id.is_(None))).all()]
    written: list[str] = []
    try:
        for spec in reversed(TABLE_SPECS):
            if hasattr(spec.model, "owner_id"):
                db.execute(delete(spec.model).where(spec.model.owner_id.is_(None)))
            else:
                db.execute(delete(spec.model))
        db.flush()

        for spec in TABLE_SPECS:
            deferred: list[tuple[Any, int]] = []
            for raw in parsed.data[spec.name]:
                row = dict(raw)
                if spec.name == "media":
                    blob = parsed.files[row["id"]]
                    filename = _write_new_media_file(blob, _ext_for_mime(row["mime"]))
                    written.append(filename)
                    row["filename"] = filename
                    row["sha256"] = _sha256(blob)
                    row["size"] = len(blob)
                obj = spec.model(**row)
                if spec.name == "tasks" and row.get("parent_id") is not None:
                    obj.parent_id = None
                    deferred.append((obj, row["parent_id"]))
                db.add(obj)
            db.flush()
            for obj, parent_id in deferred:
                obj.parent_id = parent_id
            db.flush()

        db.commit()
    except BackupError:
        db.rollback()
        _remove_files(written)
        raise
    except IntegrityError as exc:
        db.rollback()
        _remove_files(written)
        raise BackupError(f"The backup contains references to records that do not exist, so it was not imported: {exc}") from exc
    except SQLAlchemyError as exc:
        db.rollback()
        _remove_files(written)
        raise BackupError("The backup could not be written to the database. Existing data was kept.") from exc

    _remove_files(old_media)
    added = {spec.name: len(parsed.data[spec.name]) for spec in TABLE_SPECS if parsed.data[spec.name]}
    return {"added": added, "skipped": {}, "media_files_written": len(written)}


def _apply_merge(db: Session, parsed: ParsedBackup) -> dict[str, Any]:
    id_map: dict[str, dict[int, int]] = {spec.name: {} for spec in TABLE_SPECS}
    added: dict[str, int] = {}
    skipped: dict[str, int] = {}
    warnings = list(parsed.warnings)
    written: list[str] = []
    existing_profile = db.get(models.Profile, 1)

    def bump(bucket: dict[str, int], key: str, amount: int = 1) -> None:
        bucket[key] = bucket.get(key, 0) + amount

    try:
        for spec in TABLE_SPECS:
            rows = parsed.data[spec.name]
            if not rows:
                continue

            if spec.name == "profile":
                if existing_profile is not None:
                    bump(skipped, "profile", len(rows))
                    continue
                for raw in rows:
                    row = dict(raw)
                    row["id"] = 1
                    if row.get("photo_media_id") is not None:
                        row["photo_media_id"] = id_map["media"].get(row["photo_media_id"])
                    db.add(spec.model(**row))
                    bump(added, "profile")
                db.flush()
                continue

            if spec.name == "media":
                for raw in rows:
                    existing = db.scalar(select(models.Media).where(
                        models.Media.sha256 == raw["sha256"],
                        models.Media.owner_id.is_(None),
                    ))
                    if existing is not None:
                        id_map["media"][raw["id"]] = existing.id
                        bump(skipped, "media")
                        continue
                    blob = parsed.files[raw["id"]]
                    row = dict(raw)
                    old_id = row["id"]
                    filename = _write_new_media_file(blob, _ext_for_mime(row["mime"]))
                    written.append(filename)
                    row["filename"] = filename
                    row["sha256"] = _sha256(blob)
                    row["size"] = len(blob)
                    if db.get(models.Media, old_id) is not None:
                        row.pop("id")
                    obj = models.Media(**row)
                    db.add(obj)
                    db.flush()
                    id_map["media"][old_id] = obj.id
                    bump(added, "media")
                continue

            deferred: list[tuple[Any, int]] = []
            for raw in rows:
                row = dict(raw)
                old_id = row.get("id")
                old_parent = row.get("parent_id") if spec.name == "tasks" else None
                if spec.name == "tasks":
                    row["parent_id"] = None

                # Natural key: keep the existing record, never overwrite it.
                matched = None
                if spec.natural and all(row.get(k) is not None for k in spec.natural):
                    filters = {k: row.get(k) for k in spec.natural}
                    match_query = select(spec.model).filter_by(**filters)
                    if hasattr(spec.model, "owner_id"):
                        match_query = match_query.where(spec.model.owner_id.is_(None))
                    matched = db.scalar(match_query)
                if matched is not None:
                    if old_id is not None:
                        id_map[spec.name][old_id] = matched.id
                    bump(skipped, spec.name)
                    continue

                for col, ref in spec.fks.items():
                    if spec.name == "tasks" and col == "parent_id":
                        continue
                    if row.get(col) is not None and ref in id_map:
                        mapped = id_map[ref].get(row[col])
                        if mapped is not None:
                            row[col] = mapped
                for col, ref in spec.json_fks.items():
                    if row.get(col):
                        row[col] = [id_map[ref].get(x, x) for x in row[col]]
                        row[col] = [x for x in row[col] if x is not None]

                if spec.name == "app_settings":
                    if db.get(models.AppSetting, row["key"]) is not None:
                        bump(skipped, spec.name)
                        continue
                    db.add(spec.model(**row))
                    bump(added, spec.name)
                    continue

                collision = old_id is not None and db.get(spec.model, old_id) is not None
                if collision:
                    row.pop("id", None)
                obj = spec.model(**row)
                db.add(obj)
                db.flush()
                if old_id is not None:
                    id_map[spec.name][old_id] = obj.id
                bump(added, spec.name)
                if spec.name == "tasks" and old_parent is not None:
                    deferred.append((obj, old_parent))

            if spec.name == "tasks" and deferred:
                for obj, old_parent in deferred:
                    mapped = id_map["tasks"].get(old_parent)
                    obj.parent_id = mapped if mapped is not None and mapped != obj.id else None
                db.flush()

        db.commit()
    except BackupError:
        db.rollback()
        _remove_files(written)
        raise
    except IntegrityError as exc:
        db.rollback()
        _remove_files(written)
        raise BackupError("The backup conflicts with existing records, so it was not imported.") from exc
    except SQLAlchemyError as exc:
        db.rollback()
        _remove_files(written)
        raise BackupError("The backup could not be merged into the database. Existing data was kept.") from exc

    return {
        "added": added,
        "skipped": skipped,
        "media_files_written": len(written),
        "warnings": warnings,
    }


def _create_safety_backup(db: Session) -> str | None:
    """Save a copy of the current workspace before a destructive replace."""
    profile = db.get(models.Profile, 1)
    # Do not create an empty safety snapshot for a brand-new workspace.
    if profile is None and not db.scalar(select(models.Task.id).limit(1)):
        return None
    blob = export_backup(db)
    settings.ensure_dirs()
    stamp = datetime.utcnow().strftime("%Y%m%d-%H%M%S")
    name = f"safety-{stamp}-{uuid.uuid4().hex[:6]}.zip"
    (settings.safety_backup_dir / name).write_bytes(blob)
    return name


def apply_backup(db: Session, parsed: ParsedBackup, mode: str) -> dict[str, Any]:
    if mode not in ("merge", "replace"):
        raise BackupError("Import mode must be 'merge' or 'replace'.")
    safety_name = None
    if mode == "replace":
        safety_name = _create_safety_backup(db)
        result = _apply_replace(db, parsed)
    else:
        result = _apply_merge(db, parsed)
    result["mode"] = mode
    result["safety_backup"] = safety_name
    return result


def list_safety_backups() -> list[dict[str, Any]]:
    settings.ensure_dirs()
    items = []
    for path in sorted(settings.safety_backup_dir.glob("safety-*.zip"), reverse=True):
        stat = path.stat()
        items.append(
            {
                "name": path.name,
                "size": stat.st_size,
                "created_at": datetime.utcfromtimestamp(stat.st_mtime).isoformat() + "Z",
            }
        )
    return items


def safety_backup_path(name: str) -> Path:
    if not re.fullmatch(r"safety-[0-9]{8}-[0-9]{6}-[0-9a-f]{6}\.zip", name):
        raise BackupError("Invalid safety backup name.")
    path = (settings.safety_backup_dir / name).resolve()
    if path.parent != settings.safety_backup_dir.resolve() or not path.is_file():
        raise BackupError("Safety backup not found.", status_code=404)
    return path
