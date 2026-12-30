from __future__ import annotations

import hashlib
import io
import json
import zipfile

from app.config import settings
from tests.conftest import clear_workspace, make_png, seed_full_workspace, upload_image


def to_zip(entries: dict[str, bytes]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, data in entries.items():
            archive.writestr(name, data)
    return buffer.getvalue()


def from_zip(raw: bytes) -> dict[str, bytes]:
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        return {name: archive.read(name) for name in archive.namelist()}


def sign(entries: dict[str, bytes], manifest_patch: dict | None = None) -> bytes:
    """Recompute checksums so tests can isolate one kind of invalidity."""
    manifest = json.loads(entries["manifest.json"])
    manifest["data_sha256"] = hashlib.sha256(entries["data.json"]).hexdigest()
    data = json.loads(entries["data.json"])
    manifest["counts"] = {name: len(rows) for name, rows in data["tables"].items() if rows}
    files = []
    for name, blob in entries.items():
        if name.startswith("media/"):
            media_id = int(name.split("/")[1].split("_")[0])
            files.append({"media_id": media_id, "path": name, "sha256": hashlib.sha256(blob).hexdigest(), "size": len(blob)})
    manifest["files"] = files
    if manifest_patch:
        manifest.update(manifest_patch)
    entries["manifest.json"] = json.dumps(manifest).encode()
    return to_zip(entries)


def export(client) -> bytes:
    response = client.get("/api/backup/export")
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "application/zip"
    assert "attachment" in response.headers["content-disposition"]
    return response.content


def preview(client, raw: bytes, filename: str = "backup.zip"):
    return client.post("/api/backup/preview", files={"file": (filename, io.BytesIO(raw), "application/zip")})


def do_import(client, raw: bytes, mode: str = "merge", confirm: bool = False):
    data = {"mode": mode, "confirm_replace": "true" if confirm else "false"}
    return client.post("/api/backup/import", files={"file": ("backup.zip", io.BytesIO(raw), "application/zip")}, data=data)


def test_export_archive_structure(client):
    seed_full_workspace(client)
    raw = export(client)
    entries = from_zip(raw)
    assert set(entries) >= {"manifest.json", "data.json"}
    media_entries = [n for n in entries if n.startswith("media/")]
    assert len(media_entries) == 2
    manifest = json.loads(entries["manifest.json"])
    assert manifest["format"] == "lifetime-planner-backup"
    assert manifest["version"] == 1
    assert manifest["data_sha256"] == hashlib.sha256(entries["data.json"]).hexdigest()
    data = json.loads(entries["data.json"])
    tables = data["tables"]
    for table in ("profile", "tasks", "goals", "milestones", "courses", "assignments", "projects", "project_milestones",
                  "competitions", "transactions", "budgets", "savings_goals", "coding_problems", "coding_contests",
                  "workouts", "workout_sets", "focus_sessions", "memories", "photos", "calendar_events",
                  "youtube_channels", "youtube_videos", "app_settings", "exercises", "media"):
        assert table in tables, f"missing table {table}"
    assert len(tables["media"]) == 2 and len(tables["profile"]) == 1
    # Original uploads are preserved byte for byte.
    assert len([b for n, b in entries.items() if n.startswith("media/")][0]) == len(make_png())


def test_backup_preview_reports_counts_and_profile(client):
    seed_full_workspace(client)
    raw = export(client)
    response = preview(client, raw)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["valid"] is True
    assert body["version"] == 1
    assert body["profile"]["name"] == "Ada Lovelace"
    assert body["counts"]["tasks"] == 2
    assert body["media_files"] == 2
    assert body["total_records"] > 30


def test_replace_requires_confirmation_and_changes_nothing_without_it(client):
    seed_full_workspace(client)
    raw = export(client)
    client.post("/api/tasks", json={"title": "After export"})
    before = len(client.get("/api/tasks").json())
    response = do_import(client, raw, mode="replace", confirm=False)
    assert response.status_code == 400
    assert "confirmation" in response.json()["detail"]
    assert len(client.get("/api/tasks").json()) == before
    assert client.get("/api/backup/safety-backups").json() == []


def test_replace_restores_everything_and_writes_safety_backup(client):
    ids = seed_full_workspace(client)
    raw = export(client)
    # Change the workspace after exporting.
    client.delete(f"/api/tasks/{ids['task']}")
    client.post("/api/tasks", json={"title": "Temporary"})
    client.patch("/api/profile", json={"name": "Changed"})

    response = do_import(client, raw, mode="replace", confirm=True)
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["mode"] == "replace"
    assert result["safety_backup"] and result["safety_backup"].startswith("safety-")
    assert result["added"]["tasks"] == 2

    profile = client.get("/api/profile").json()
    assert profile["name"] == "Ada Lovelace"
    tasks = client.get("/api/tasks").json()
    assert {t["title"] for t in tasks} == {"Write chapter", "Outline"}
    subtask = next(t for t in tasks if t["title"] == "Outline")
    assert subtask["parent_id"] == next(t["id"] for t in tasks if t["title"] == "Write chapter")
    assert client.get("/api/photos").json()[0]["media_id"] in {ids["media1"], ids["media2"]}
    # Media files were restored and are downloadable.
    assert len(client.get("/api/media").json()) == 2
    for media in client.get("/api/media").json():
        download = client.get(media["url"])
        assert download.status_code == 200 and len(download.content) == media["size"]
    # Settings and profile photo survive.
    settings_rows = {row["key"]: row["value"] for row in client.get("/api/settings").json()}
    assert settings_rows["theme"] == "midnight"
    assert profile["photo_media_id"] == ids["media1"]

    # Safety backup contains the pre-replace state and can be downloaded.
    safety = client.get(f"/api/backup/safety-backups/{result['safety_backup']}")
    assert safety.status_code == 200
    safety_data = json.loads(from_zip(safety.content)["data.json"])
    assert safety_data["tables"]["profile"][0]["name"] == "Changed"
    assert any(t["title"] == "Temporary" for t in safety_data["tables"]["tasks"])
    assert any(item["name"] == result["safety_backup"] for item in client.get("/api/backup/safety-backups").json())


def test_cross_browser_recovery_on_empty_installation(client):
    seed_full_workspace(client)
    raw = export(client)
    board_before = client.get("/api/dashboard").json()
    photo_before = client.get("/api/photos").json()
    # Simulate a brand new browser/computer with no workspace.
    clear_workspace()
    assert client.get("/api/profile").status_code == 404
    assert client.get("/api/backup/safety-backups").json() == []

    response = do_import(client, raw, mode="replace", confirm=True)
    assert response.status_code == 200, response.text
    assert response.json()["safety_backup"] is None  # nothing existed to protect
    board_after = client.get("/api/dashboard").json()
    assert board_after["profile"]["name"] == board_before["profile"]["name"]
    assert board_after["tasks"]["open"] == board_before["tasks"]["open"]
    assert board_after["finance"]["income"] == board_before["finance"]["income"]
    assert board_after["coding"]["solved_total"] == board_before["coding"]["solved_total"]
    assert board_after["goals"]["monthly"][0]["title"] == board_before["goals"]["monthly"][0]["title"]
    assert [p["title"] for p in client.get("/api/photos").json()] == [p["title"] for p in photo_before]
    latest = client.get("/api/dashboard").json()["memories"]["latest_photo"]
    assert client.get(f"/api/media/{latest['media_id']}/file").status_code == 200


def test_merge_keeps_existing_data_and_adds_new_records(client):
    # Workspace A exports.
    seed_full_workspace(client)
    raw = export(client)
    # Workspace B has its own profile, a task, a note and a different setting value.
    clear_workspace()
    client.post("/api/profile", json={"name": "Existing User", "timezone": "UTC"})
    client.post("/api/tasks", json={"title": "Existing task"})
    client.post("/api/tasks", json={"title": "Write chapter"})  # same title, still a separate record
    client.post("/api/daily-notes", json={"date": "2026-12-29", "content": "Keep my note"})
    client.put("/api/settings/theme", json={"value": "light"})
    client.post("/api/exercises", json={"name": "Bench Press", "muscle_group": "Chest"})  # name clashes with seed
    exercise_count_before = len(client.get("/api/exercises").json())

    response = do_import(client, raw, mode="merge")
    assert response.status_code == 200, response.text
    result = response.json()
    assert "profile" in result["skipped"]
    assert result["skipped"]["daily_notes"] == 1
    assert client.get("/api/profile").json()["name"] == "Existing User"
    tasks = client.get("/api/tasks").json()
    assert sum(1 for t in tasks if t["title"] == "Existing task") == 1
    assert sum(1 for t in tasks if t["title"] == "Write chapter") == 2
    assert client.get("/api/daily-notes").json()[0]["content"] == "Keep my note"
    settings_rows = {row["key"]: row["value"] for row in client.get("/api/settings").json()}
    assert settings_rows["theme"] == "light"  # existing value is never overwritten
    assert settings_rows["focus"] == {"work_min": 25, "break_min": 5}  # new key added
    assert len(client.get("/api/media").json()) == 2
    # Imported photos point at the new media ids and remain downloadable.
    for photo in client.get("/api/photos").json():
        media = client.get(f"/api/media/{photo['media_id']}/file")
        assert media.status_code == 200
    memory = client.get("/api/memories").json()[0]
    assert memory["media_ids"] and client.get(f"/api/media/{memory['media_ids'][0]}/file").status_code == 200
    # Exercise names stay unique.
    assert len(client.get("/api/exercises").json()) == exercise_count_before
    # Imported transactions are present and no existing row was lost.
    assert len(client.get("/api/transactions").json()) == 2


def test_merge_dedupes_media_by_content(client):
    client.post("/api/profile", json={"name": "A"})
    media = upload_image(client)
    client.post("/api/photos", json={"title": "P", "month": "2026-12", "media_id": media["id"]})
    raw = export(client)
    clear_workspace()
    client.post("/api/profile", json={"name": "B"})
    first = do_import(client, raw, mode="merge")
    assert first.status_code == 200
    media_after_first = len(client.get("/api/media").json())
    photos_after_first = len(client.get("/api/photos").json())
    # Import only the media + photos part again by using a second backup exported from the same content.
    clear_workspace()
    client.post("/api/profile", json={"name": "A"})
    m2 = upload_image(client)
    client.post("/api/photos", json={"title": "P", "month": "2026-12", "media_id": m2["id"]})
    second_raw = export(client)
    # Now merge first backup into a workspace that already has the same image.
    clear_workspace()
    client.post("/api/profile", json={"name": "C"})
    merge1 = do_import(client, raw, mode="merge")
    assert merge1.status_code == 200
    merge2 = do_import(client, second_raw, mode="merge")
    assert merge2.status_code == 200
    assert merge2.json()["skipped"].get("media") == 1
    assert media_after_first == 1 and photos_after_first == 1
    assert len(client.get("/api/media").json()) == 1
    assert len([p for p in client.get("/api/photos").json() if p["title"] == "P"]) == 2


def test_invalid_backup_files_are_rejected(client, workspace):
    client.post("/api/tasks", json={"title": "Existing"})
    upload_image(client)
    seed_ids = {"before": len(client.get("/api/tasks").json())}

    assert preview(client, b"not a zip at all").status_code == 400
    assert do_import(client, b"not a zip at all").status_code == 400
    assert preview(client, b"").status_code == 400

    good_raw = export(client)
    good = from_zip(good_raw)

    # Missing manifest
    no_manifest = {k: v for k, v in good.items() if k != "manifest.json"}
    response = preview(client, to_zip(no_manifest))
    assert response.status_code == 400 and "manifest" in response.json()["detail"]

    # Not a Lifetime Planner backup
    wrong_format = dict(good)
    manifest = json.loads(wrong_format["manifest.json"])
    manifest["format"] = "other-app-backup"
    wrong_format["manifest.json"] = json.dumps(manifest).encode()
    response = preview(client, to_zip(wrong_format))
    assert response.status_code == 400 and "not a Lifetime Planner" in response.json()["detail"]

    # Newer format version
    newer = dict(good)
    manifest = json.loads(newer["manifest.json"])
    manifest["version"] = 99
    newer["manifest.json"] = json.dumps(manifest).encode()
    response = preview(client, to_zip(newer))
    assert response.status_code == 400 and "newer version" in response.json()["detail"]

    # Tampered data.json (checksum mismatch)
    tampered = dict(good)
    tampered["data.json"] = tampered["data.json"].replace(b"Existing", b"Tampered")
    response = preview(client, to_zip(tampered))
    assert response.status_code == 400 and "checksum" in response.json()["detail"]

    # Tampered media file
    media_name = next(n for n in good if n.startswith("media/"))
    tampered_media = dict(good)
    tampered_media[media_name] = make_png((1, 2, 3))
    response = preview(client, to_zip(tampered_media))
    assert response.status_code == 400 and "checksum" in response.json()["detail"]

    # Path traversal entry inside an otherwise valid archive
    traversal = dict(good)
    traversal["../../evil.txt"] = b"pwned"
    response = preview(client, to_zip(traversal))
    assert response.status_code == 400 and "path" in response.json()["detail"].lower()

    absolute = dict(good)
    absolute["/tmp/evil.txt"] = b"x"
    assert preview(client, to_zip(absolute)).status_code == 400
    windows = dict(good)
    windows["..\\evil.txt"] = b"x"
    assert preview(client, to_zip(windows)).status_code == 400

    # Unexpected extra entry
    extra = dict(good)
    extra["notes.txt"] = b"hello"
    assert preview(client, to_zip(extra)).status_code == 400

    # Invalid schema inside a correctly signed archive
    bad_data_entries = dict(good)
    data = json.loads(bad_data_entries["data.json"])
    data["tables"]["tasks"][0]["priority"] = "nonsense"
    bad_data_entries["data.json"] = json.dumps(data).encode()
    response = preview(client, sign(bad_data_entries))
    assert response.status_code == 400 and "Invalid data in table 'tasks'" in response.json()["detail"]

    # Unknown table
    unknown_entries = dict(good)
    data = json.loads(unknown_entries["data.json"])
    data["tables"]["secrets"] = []
    unknown_entries["data.json"] = json.dumps(data).encode()
    response = preview(client, sign(unknown_entries))
    assert response.status_code == 400 and "unknown tables" in response.json()["detail"].lower()

    # Manifest count mismatch
    mismatch = dict(good)
    manifest = json.loads(mismatch["manifest.json"])
    manifest["counts"]["tasks"] = 999
    mismatch["manifest.json"] = json.dumps(manifest).encode()
    response = preview(client, to_zip(mismatch))
    assert response.status_code == 400 and "row count" in response.json()["detail"]

    # Media file missing from the archive
    missing_media = {k: v for k, v in good.items() if not k.startswith("media/")}
    response = preview(client, sign(missing_media))
    assert response.status_code == 400 and "missing" in response.json()["detail"].lower()

    # Nothing above changed the workspace.
    assert len(client.get("/api/tasks").json()) == seed_ids["before"]


def test_interrupted_replace_rolls_back_and_keeps_existing_data(client):
    client.post("/api/profile", json={"name": "Keeper"})
    client.post("/api/tasks", json={"title": "Keep me"})
    media = upload_image(client)
    raw = export(client)
    entries = from_zip(raw)
    data = json.loads(entries["data.json"])
    # Add a photo that references a media id that does not exist -> SQLite FK error mid-import.
    data["tables"]["photos"].append(
        {
            "id": 500, "title": "Broken", "caption": "", "month": "2026-12", "date": None,
            "media_id": 9999, "featured": False, "created_at": "2026-12-29T10:00:00",
        }
    )
    entries["data.json"] = json.dumps(data).encode()
    broken = sign(entries)

    response = do_import(client, broken, mode="replace", confirm=True)
    assert response.status_code == 400
    assert "references" in response.json()["detail"] or "not imported" in response.json()["detail"]

    # Existing workspace is intact, including the image file.
    assert client.get("/api/profile").json()["name"] == "Keeper"
    assert [t["title"] for t in client.get("/api/tasks").json()] == ["Keep me"]
    assert client.get(f"/api/media/{media['id']}/file").status_code == 200
    # No partially imported photo remains.
    assert client.get("/api/photos").json() == []


def test_merge_with_dangling_reference_fails_safely(client):
    client.post("/api/profile", json={"name": "Keeper"})
    client.post("/api/tasks", json={"title": "Keep me"})
    raw = export(client)
    entries = from_zip(raw)
    data = json.loads(entries["data.json"])
    data["tables"]["assignments"].append(
        {
            "id": 700, "course_id": 4242, "title": "Orphan", "kind": "assignment", "due_date": None,
            "status": "todo", "grade": None, "max_grade": 100.0, "weight": 1.0, "notes": "",
            "created_at": "2026-12-29T10:00:00",
        }
    )
    entries["data.json"] = json.dumps(data).encode()
    response = do_import(client, sign(entries), mode="merge")
    assert response.status_code == 400
    assert [t["title"] for t in client.get("/api/tasks").json()] == ["Keep me"]
    assert client.get("/api/assignments").json() == []


def test_safety_backup_download_rejects_bad_names(client):
    assert client.get("/api/backup/safety-backups/..%2F..%2Flifetime_planner.db").status_code in (400, 404)
    assert client.get("/api/backup/safety-backups/not-a-backup.zip").status_code == 400
