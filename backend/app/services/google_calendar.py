
"""Optional two-way Google Calendar integration.

The planner works fully without it. It only becomes active when the owner
of the installation supplies their own Google OAuth client credentials.
"""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlencode
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models
from ..config import settings
from ..integration_secrets import IntegrationSecretError, cloud_secret_storage_ready, decrypt_cloud_tokens, encrypt_cloud_tokens

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo"
EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events"

SCOPE = "openid email https://www.googleapis.com/auth/calendar.events"

STATE_KEY = "google_oauth_state"
TOKEN_KEY = "google_tokens"
SYNC_TOKEN_KEY = "google_calendar_sync_token"
SYNC_VERSION_KEY = "google_calendar_sync_version"
SYNC_VERSION = "2"


class GoogleError(Exception):
    def __init__(self, detail: str, status_code: int = 400) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


def is_configured() -> bool:
    return bool(settings.google_client_id and settings.google_client_secret)


def _setting(db: Session, key: str, owner_id: str | None = None):
    if owner_id:
        return db.scalar(select(models.CloudAppSetting).where(
            models.CloudAppSetting.owner_id == owner_id,
            models.CloudAppSetting.key == key,
        ))
    return db.get(models.AppSetting, key)


def _save_setting(db: Session, key: str, value: Any | None, owner_id: str | None = None) -> None:
    row = _setting(db, key, owner_id)
    if value is None:
        if row is not None:
            db.delete(row)
        return
    if row is None:
        if owner_id:
            db.add(models.CloudAppSetting(owner_id=owner_id, key=key, value=value))
        else:
            db.add(models.AppSetting(key=key, value=value))
    else:
        row.value = value
        row.updated_at = datetime.utcnow()


def owner_for_state(db: Session, state: str | None) -> str | None:
    """Resolve a Google OAuth callback to the account that initiated it."""
    if not state or not settings.cloud_auth_enabled:
        return None
    rows = db.scalars(select(models.CloudAppSetting).where(
        models.CloudAppSetting.key == STATE_KEY,
    )).all()
    for row in rows:
        if isinstance(row.value, str) and secrets.compare_digest(row.value, state):
            if row.updated_at and row.updated_at >= datetime.utcnow() - timedelta(minutes=10):
                return row.owner_id
    return None

def _tokens(db: Session, owner_id: str | None = None) -> dict[str, Any] | None:
    row = _setting(db, TOKEN_KEY, owner_id)
    if row is None:
        return None
    if owner_id:
        return decrypt_cloud_tokens(row.value)
    return row.value if isinstance(row.value, dict) else None


def _save_tokens(db: Session, value: dict[str, Any] | None, owner_id: str | None = None) -> None:
    if owner_id and value is not None:
        try:
            value = encrypt_cloud_tokens(value)
        except IntegrationSecretError as exc:
            raise GoogleError(str(exc), 503) from exc
    _save_setting(db, TOKEN_KEY, value, owner_id)


def status(db: Session, owner_id: str | None = None) -> dict[str, Any]:
    tokens = _tokens(db, owner_id)
    event_query = select(models.CalendarEvent.id).where(models.CalendarEvent.source == "google")
    if owner_id:
        event_query = event_query.where(models.CalendarEvent.owner_id == owner_id)
    else:
        event_query = event_query.where(models.CalendarEvent.owner_id.is_(None))
    return {
        "configured": is_configured(),
        "connected": bool(tokens and (tokens.get("refresh_token") or tokens.get("access_token"))),
        "email": tokens.get("email") if tokens else None,
        "scope": tokens.get("scope") if tokens else None,
        "synced_events": len(db.scalars(event_query).all()),
        "setup_hint": (
            "Set LP_INTEGRATION_ENCRYPTION_KEY on the API host to secure account OAuth tokens."
            if owner_id and not cloud_secret_storage_ready()
            else None if is_configured()
            else "Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend/.env."
        ),
    }


def authorize_url(db: Session, owner_id: str | None = None) -> str:
    if not is_configured():
        raise GoogleError("Google Calendar is not configured.")
    if owner_id and not cloud_secret_storage_ready():
        raise GoogleError("Set LP_INTEGRATION_ENCRYPTION_KEY on the API host before connecting Google Calendar.", 503)
    state = secrets.token_urlsafe(24)
    _save_setting(db, STATE_KEY, state, owner_id)
    db.commit()
    params = {
        "client_id": settings.google_client_id,
        "redirect_uri": settings.google_redirect_uri,
        "response_type": "code",
        "scope": SCOPE,
        "access_type": "offline",
        "include_granted_scopes": "true",
        "prompt": "consent",
        "state": state,
    }
    return f"{AUTH_URL}?{urlencode(params)}"


def exchange_code(db: Session, code: str, state: str, owner_id: str | None = None) -> None:
    if not is_configured():
        raise GoogleError("Google Calendar is not configured.")
    row = _setting(db, STATE_KEY, owner_id)
    expected = row.value if row else None
    if not expected or not state or not secrets.compare_digest(str(expected), str(state)):
        raise GoogleError("Google authorisation state did not match. Start again.")
    if owner_id and (not row.updated_at or row.updated_at < datetime.utcnow() - timedelta(minutes=10)):
        raise GoogleError("Google authorisation state expired. Start again.")

    try:
        response = httpx.post(
            TOKEN_URL,
            data={
                "code": code,
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret,
                "redirect_uri": settings.google_redirect_uri,
                "grant_type": "authorization_code",
            },
            timeout=20.0,
        )
    except httpx.HTTPError as exc:
        raise GoogleError(f"Could not reach Google: {exc}", 502) from exc
    if response.status_code != 200:
        raise GoogleError(f"Google token exchange failed: {response.text[:200]}")

    payload = response.json()
    previous = _tokens(db, owner_id) or {}
    tokens: dict[str, Any] = {
        "access_token": payload.get("access_token"),
        "refresh_token": payload.get("refresh_token") or previous.get("refresh_token"),
        "expires_at": (datetime.utcnow() + timedelta(seconds=int(payload.get("expires_in", 3600)))).isoformat(),
        "scope": payload.get("scope"),
        "email": previous.get("email"),
    }
    if tokens["access_token"]:
        try:
            info = httpx.get(
                USERINFO_URL,
                headers={"Authorization": f"Bearer {tokens['access_token']}"},
                timeout=10.0,
            )
            if info.status_code == 200:
                tokens["email"] = info.json().get("email")
        except httpx.HTTPError:
            pass
    _save_tokens(db, tokens, owner_id)
    _save_setting(db, STATE_KEY, None, owner_id)
    db.commit()


def _access_token(db: Session, owner_id: str | None = None) -> str:
    tokens = _tokens(db, owner_id)

    if not tokens:
        raise GoogleError("Google Calendar is not connected.")

    expires_at = tokens.get("expires_at")
    needs_refresh = True

    if expires_at:
        try:
            needs_refresh = (
                datetime.fromisoformat(expires_at)
                <= datetime.utcnow() + timedelta(seconds=60)
            )
        except ValueError:
            needs_refresh = True

    if needs_refresh:
        refresh_token = tokens.get("refresh_token")

        if not refresh_token:
            raise GoogleError(
                "Google authorisation expired. Please reconnect."
            )

        try:
            response = httpx.post(
                TOKEN_URL,
                data={
                    "client_id": settings.google_client_id,
                    "client_secret": settings.google_client_secret,
                    "refresh_token": refresh_token,
                    "grant_type": "refresh_token",
                },
                timeout=20.0,
            )
        except httpx.HTTPError as exc:
            raise GoogleError(f"Could not reach Google: {exc}", 502) from exc

        if response.status_code != 200:
            raise GoogleError(
                "Google refused to refresh the token. Please reconnect."
            )

        payload = response.json()
        tokens["access_token"] = payload.get("access_token")
        tokens["expires_at"] = (
            datetime.utcnow()
            + timedelta(seconds=int(payload.get("expires_in", 3600)))
        ).isoformat()

        _save_tokens(db, tokens, owner_id)
        db.commit()

    if not tokens.get("access_token"):
        raise GoogleError("Google Calendar is not connected.")

    return tokens["access_token"]


def _local_tz(db: Session, owner_id: str | None = None) -> ZoneInfo:
    profile = (
        db.scalar(select(models.CloudProfile).where(models.CloudProfile.owner_id == owner_id))
        if owner_id else db.get(models.Profile, 1)
    )
    name = profile.timezone if profile and profile.timezone else "UTC"

    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("UTC")


def _parse_event_dt(
    value: dict[str, Any],
    tz: ZoneInfo,
) -> tuple[datetime, bool]:
    if "dateTime" in value:
        parsed = datetime.fromisoformat(
            value["dateTime"].replace("Z", "+00:00")
        )

        if parsed.tzinfo is not None:
            parsed = parsed.astimezone(tz).replace(tzinfo=None)

        return parsed, False

    day = datetime.strptime(value["date"], "%Y-%m-%d")
    return day, True


def _event_payload(
    db: Session,
    event: models.CalendarEvent,
    owner_id: str | None = None,
) -> dict[str, Any]:
    tz = _local_tz(db, owner_id)

    if event.all_day:
        start_date = event.start_at.date()
        end_date = (
            event.end_at.date()
            if event.end_at
            else start_date + timedelta(days=1)
        )

        if end_date <= start_date:
            end_date = start_date + timedelta(days=1)

        return {
            "summary": event.title,
            "description": event.description or "",
            "location": event.location or "",
            "start": {"date": start_date.isoformat()},
            "end": {"date": end_date.isoformat()},
        }

    start_at = event.start_at.replace(tzinfo=tz)
    end_at = (
        event.end_at.replace(tzinfo=tz)
        if event.end_at
        else start_at + timedelta(hours=1)
    )

    return {
        "summary": event.title,
        "description": event.description or "",
        "location": event.location or "",
        "start": {
            "dateTime": start_at.isoformat(),
            "timeZone": str(tz),
        },
        "end": {
            "dateTime": end_at.isoformat(),
            "timeZone": str(tz),
        },
    }


def _google_request(
    db: Session,
    method: str,
    url: str,
    *,
    json_body: dict[str, Any] | None = None,
    allow_missing: bool = False,
    owner_id: str | None = None,
) -> httpx.Response | None:
    token = _access_token(db, owner_id)

    try:
        response = httpx.request(
            method,
            url,
            json=json_body,
            headers={"Authorization": f"Bearer {token}"},
            timeout=30.0,
        )
    except httpx.HTTPError as exc:
        raise GoogleError(
            f"Could not reach Google Calendar: {exc}", 502
        ) from exc

    if allow_missing and response.status_code in (404, 410):
        return None

    if response.status_code == 401:
        raise GoogleError(
            "Google rejected the access token. Please reconnect."
        )

    if response.status_code not in (200, 201, 204):
        raise GoogleError(
            f"Google Calendar {method} failed: {response.text[:300]}",
            502,
        )

    return response


def create_event(
    db: Session,
    event: models.CalendarEvent,
    owner_id: str | None = None,
) -> str:
    response = _google_request(
        db,
        "POST",
        EVENTS_URL,
        json_body=_event_payload(db, event, owner_id),
        owner_id=owner_id,
    )

    if response is None:
        raise GoogleError("Google did not return a created event.")

    event_id = response.json().get("id")

    if not event_id:
        raise GoogleError("Google created an event without returning its ID.")

    return event_id


def update_event(
    db: Session,
    event: models.CalendarEvent,
    owner_id: str | None = None,
) -> None:
    if not event.external_id:
        raise GoogleError("This Planner event is not linked to Google.")

    _google_request(
        db,
        "PATCH",
        f"{EVENTS_URL}/{event.external_id}",
        json_body=_event_payload(db, event, owner_id),
        owner_id=owner_id,
    )


def delete_event(
    db: Session,
    event: models.CalendarEvent,
    owner_id: str | None = None,
) -> None:
    if not event.external_id:
        return

    _google_request(
        db,
        "DELETE",
        f"{EVENTS_URL}/{event.external_id}",
        allow_missing=True,
        owner_id=owner_id,
    )


def _save_sync_token(db: Session, value: str, owner_id: str | None = None) -> None:
    _save_setting(db, SYNC_TOKEN_KEY, value, owner_id)
    _save_setting(db, SYNC_VERSION_KEY, SYNC_VERSION, owner_id)


def _fetch_events(
    token: str,
    sync_token: str | None = None,
) -> tuple[list[dict[str, Any]], str | None]:
    events: list[dict[str, Any]] = []
    page_token = None
    next_sync_token = None

    # Google requires showDeleted for incremental synchronization.
    # Do not combine syncToken with timeMin, timeMax, orderBy or
    # other query filters.
    for _ in range(100):
        params: dict[str, Any] = {
            "maxResults": 2500,
            "showDeleted": "true",
        }

        if sync_token:
            params["syncToken"] = sync_token

        if page_token:
            params["pageToken"] = page_token

        try:
            response = httpx.get(
                EVENTS_URL,
                params=params,
                headers={"Authorization": f"Bearer {token}"},
                timeout=30.0,
            )
        except httpx.HTTPError as exc:
            raise GoogleError(
                f"Could not reach Google Calendar: {exc}", 502
            ) from exc

        if response.status_code == 410:
            raise GoogleError("GOOGLE_SYNC_TOKEN_EXPIRED", 410)

        if response.status_code == 401:
            raise GoogleError(
                "Google rejected the access token. Please reconnect."
            )

        if response.status_code != 200:
            raise GoogleError(
                f"Google Calendar request failed: {response.text[:300]}",
                502,
            )

        payload = response.json()
        events.extend(payload.get("items", []))

        page_token = payload.get("nextPageToken")

        if not page_token:
            next_sync_token = payload.get("nextSyncToken")
            break
    else:
        raise GoogleError(
            "Google Calendar returned too many pages. "
            "Sync was stopped without saving a new sync token.",
            502,
        )

    if not next_sync_token:
        raise GoogleError(
            "Google Calendar did not return a nextSyncToken. "
            "Please try syncing again.",
            502,
        )

    return events, next_sync_token


def sync_events(db: Session, owner_id: str | None = None) -> dict[str, Any]:
    token = _access_token(db, owner_id)

    sync_row = _setting(db, SYNC_TOKEN_KEY, owner_id)
    version_row = _setting(db, SYNC_VERSION_KEY, owner_id)

    sync_token = sync_row.value if sync_row else None

    # Previous versions created tokens from a restricted date-window
    # query. Rebuild the baseline once using the correct full-list query.
    if (
        version_row is None
        or version_row.value != SYNC_VERSION
    ):
        sync_token = None

    try:
        events, next_sync_token = _fetch_events(token, sync_token)

    except GoogleError as exc:
        if exc.detail != "GOOGLE_SYNC_TOKEN_EXPIRED":
            raise

        # Expired tokens require a new full synchronization baseline.
        events, next_sync_token = _fetch_events(token, None)

    existing = {
        event.external_id: event
        for event in db.scalars(
            select(models.CalendarEvent).where(
                models.CalendarEvent.external_id.is_not(None),
                models.CalendarEvent.owner_id == owner_id if owner_id else models.CalendarEvent.owner_id.is_(None),
            )
        ).all()
        if event.external_id
    }

    tz = _local_tz(db, owner_id)
    added = updated = removed = unlinked = 0

    for google_event in events:
        event_id = google_event.get("id")

        if not event_id:
            continue

        row = existing.get(event_id)

        if google_event.get("status") == "cancelled":
            if row is not None:
                if row.source == "google":
                    db.delete(row)
                    removed += 1
                else:
                    # Preserve Planner-owned events but remove the
                    # link to the deleted Google Calendar event.
                    row.external_id = None
                    unlinked += 1

            continue

        start_raw = google_event.get("start") or {}

        if "dateTime" not in start_raw and "date" not in start_raw:
            continue

        start_at, all_day = _parse_event_dt(start_raw, tz)

        end_at = None
        if google_event.get("end"):
            end_at, _ = _parse_event_dt(google_event["end"], tz)

        values = {
            "title": (
                google_event.get("summary") or "(No title)"
            )[:255],
            "description": google_event.get("description") or "",
            "start_at": start_at,
            "end_at": end_at,
            "all_day": all_day,
            "location": (
                google_event.get("location") or ""
            )[:200],
            "category": (
                row.category
                if row and row.source != "google"
                else "Google Calendar"
            ),
        }

        if row is None:
            db.add(
                models.CalendarEvent(
                    owner_id=owner_id,
                    source="google",
                    external_id=event_id,
                    **values,
                )
            )
            added += 1
        else:
            for key, value in values.items():
                setattr(row, key, value)

            updated += 1

    # Save the new token only after all pages have been processed.
    _save_sync_token(db, next_sync_token, owner_id)
    db.commit()

    return {
        "added": added,
        "updated": updated,
        "removed": removed,
        "unlinked": unlinked,
        "total_fetched": len(events),
        "message": (
            f"Google Calendar synced: {added} new, "
            f"{updated} updated, {removed} removed, "
            f"{unlinked} Planner events unlinked."
        ),
    }


def disconnect(db: Session, owner_id: str | None = None) -> None:
    _save_tokens(db, None, owner_id)
    owner_filter = models.CalendarEvent.owner_id == owner_id if owner_id else models.CalendarEvent.owner_id.is_(None)
    for event in db.scalars(
        select(models.CalendarEvent).where(
            models.CalendarEvent.source == "google",
            owner_filter,
        )
    ).all():
        db.delete(event)
    for event in db.scalars(
        select(models.CalendarEvent).where(
            models.CalendarEvent.source != "google",
            models.CalendarEvent.external_id.is_not(None),
            owner_filter,
        )
    ).all():
        event.external_id = None
    for key in (SYNC_TOKEN_KEY, SYNC_VERSION_KEY, STATE_KEY):
        _save_setting(db, key, None, owner_id)
    db.commit()
