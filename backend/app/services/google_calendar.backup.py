"""Optional Google Calendar integration (read-only, separate consent).

The planner works fully without it. It only becomes active when the owner of
the installation supplies their own Google OAuth client credentials.
"""
from __future__ import annotations

import json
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

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo"
EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events"
SCOPE = "openid email https://www.googleapis.com/auth/calendar.events"
STATE_KEY = "google_oauth_state"
TOKEN_KEY = "google_tokens"


class GoogleError(Exception):
    def __init__(self, detail: str, status_code: int = 400) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


def is_configured() -> bool:
    return bool(settings.google_client_id and settings.google_client_secret)


def _tokens(db: Session) -> dict[str, Any] | None:
    row = db.get(models.AppSetting, TOKEN_KEY)
    if row is None or not isinstance(row.value, dict):
        return None
    return row.value


def _save_tokens(db: Session, value: dict[str, Any] | None) -> None:
    row = db.get(models.AppSetting, TOKEN_KEY)
    if value is None:
        if row is not None:
            db.delete(row)
        return
    if row is None:
        db.add(models.AppSetting(key=TOKEN_KEY, value=value))
    else:
        row.value = value
        row.updated_at = datetime.utcnow()


def status(db: Session) -> dict[str, Any]:
    tokens = _tokens(db)
    return {
        "configured": is_configured(),
        "connected": bool(tokens and tokens.get("refresh_token") or tokens and tokens.get("access_token")),
        "email": tokens.get("email") if tokens else None,
        "scope": tokens.get("scope") if tokens else None,
        "synced_events": len(
            db.scalars(select(models.CalendarEvent.id).where(models.CalendarEvent.source == "google")).all()
        ),
        "setup_hint": (
            None
            if is_configured()
            else "Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend/.env to enable optional Google Calendar sync."
        ),
    }


def authorize_url(db: Session) -> str:
    if not is_configured():
        raise GoogleError("Google Calendar is not configured on this installation.")
    state = secrets.token_urlsafe(24)
    row = db.get(models.AppSetting, STATE_KEY)
    if row is None:
        db.add(models.AppSetting(key=STATE_KEY, value=state))
    else:
        row.value = state
        row.updated_at = datetime.utcnow()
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


def exchange_code(db: Session, code: str, state: str) -> None:
    if not is_configured():
        raise GoogleError("Google Calendar is not configured on this installation.")
    row = db.get(models.AppSetting, STATE_KEY)
    expected = row.value if row else None
    if not expected or not state or not secrets.compare_digest(str(expected), str(state)):
        raise GoogleError("Google authorisation state did not match. Start the connection again.")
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
        raise GoogleError(f"Could not reach Google: {exc}", status_code=502) from exc
    if response.status_code != 200:
        raise GoogleError(f"Google token exchange failed: {response.text[:200]}", status_code=400)
    payload = response.json()
    tokens: dict[str, Any] = {
        "access_token": payload.get("access_token"),
        "refresh_token": payload.get("refresh_token"),
        "expires_at": (datetime.utcnow() + timedelta(seconds=int(payload.get("expires_in", 3600)))).isoformat(),
        "scope": payload.get("scope"),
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
    _save_tokens(db, tokens)
    state_row = db.get(models.AppSetting, STATE_KEY)
    if state_row is not None:
        db.delete(state_row)
    db.commit()


def _access_token(db: Session) -> str:
    tokens = _tokens(db)
    if not tokens:
        raise GoogleError("Google Calendar is not connected.", status_code=400)
    expires_at = tokens.get("expires_at")
    needs_refresh = True
    if expires_at:
        try:
            needs_refresh = datetime.fromisoformat(expires_at) <= datetime.utcnow() + timedelta(seconds=60)
        except ValueError:
            needs_refresh = True
    if needs_refresh:
        refresh_token = tokens.get("refresh_token")
        if not refresh_token:
            raise GoogleError("Google authorisation expired. Please reconnect Google Calendar.")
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
            raise GoogleError(f"Could not reach Google: {exc}", status_code=502) from exc
        if response.status_code != 200:
            raise GoogleError("Google refused to refresh the token. Please reconnect Google Calendar.")
        payload = response.json()
        tokens["access_token"] = payload.get("access_token")
        tokens["expires_at"] = (
            datetime.utcnow() + timedelta(seconds=int(payload.get("expires_in", 3600)))
        ).isoformat()
        _save_tokens(db, tokens)
        db.commit()
    if not tokens.get("access_token"):
        raise GoogleError("Google Calendar is not connected.", status_code=400)
    return tokens["access_token"]


def _local_tz(db: Session) -> ZoneInfo:
    profile = db.get(models.Profile, 1)
    name = profile.timezone if profile and profile.timezone else "UTC"
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("UTC")


def _parse_event_dt(value: dict[str, Any], tz: ZoneInfo) -> tuple[datetime, bool]:
    if "dateTime" in value:
        parsed = datetime.fromisoformat(value["dateTime"].replace("Z", "+00:00"))
        if parsed.tzinfo is not None:
            parsed = parsed.astimezone(tz).replace(tzinfo=None)
        return parsed, False
    day = datetime.strptime(value["date"], "%Y-%m-%d")
    return day, True


def sync_events(db: Session) -> dict[str, Any]:
    token = _access_token(db)
    tz = _local_tz(db)
    now = datetime.now(timezone.utc)
    time_min = (now - timedelta(days=30)).isoformat().replace("+00:00", "Z")
    time_max = (now + timedelta(days=365)).isoformat().replace("+00:00", "Z")
    events: list[dict[str, Any]] = []
    page_token = None
    try:
        for _ in range(10):
            params: dict[str, Any] = {
                "timeMin": time_min,
                "timeMax": time_max,
                "singleEvents": "true",
                "orderBy": "startTime",
                "maxResults": 2500,
            }
            if page_token:
                params["pageToken"] = page_token
            response = httpx.get(
                EVENTS_URL,
                params=params,
                headers={"Authorization": f"Bearer {token}"},
                timeout=30.0,
            )
            if response.status_code == 401:
                raise GoogleError("Google rejected the access token. Please reconnect Google Calendar.")
            if response.status_code != 200:
                raise GoogleError(f"Google Calendar request failed: {response.text[:200]}", status_code=502)
            payload = response.json()
            events.extend(payload.get("items", []))
            page_token = payload.get("nextPageToken")
            if not page_token:
                break
    except httpx.HTTPError as exc:
        raise GoogleError(f"Could not reach Google: {exc}", status_code=502) from exc

    existing = {
        e.external_id: e
        for e in db.scalars(select(models.CalendarEvent).where(models.CalendarEvent.source == "google")).all()
    }
    seen: set[str] = set()
    added = updated = 0
    window_start = datetime.utcnow() - timedelta(days=30)
    window_end = datetime.utcnow() + timedelta(days=365)
    for event in events:
        if event.get("status") == "cancelled":
            continue
        event_id = event.get("id")
        start_raw = event.get("start") or {}
        if not event_id or not ("dateTime" in start_raw or "date" in start_raw):
            continue
        start_at, all_day = _parse_event_dt(start_raw, tz)
        end_at = None
        if event.get("end"):
            end_at, _ = _parse_event_dt(event["end"], tz)
        seen.add(event_id)
        values = {
            "title": (event.get("summary") or "(No title)")[:255],
            "description": event.get("description") or "",
            "start_at": start_at,
            "end_at": end_at,
            "all_day": all_day,
            "location": (event.get("location") or "")[:200],
            "category": "Google Calendar",
        }
        row = existing.get(event_id)
        if row is None:
            db.add(
                models.CalendarEvent(source="google", external_id=event_id, **values)
            )
            added += 1
        else:
            for key, value in values.items():
                setattr(row, key, value)
            updated += 1

    removed = 0
    for external_id, row in existing.items():
        if external_id not in seen and window_start <= row.start_at <= window_end:
            db.delete(row)
            removed += 1
    db.commit()
    return {
        "added": added,
        "updated": updated,
        "removed": removed,
        "total_fetched": len(events),
        "message": f"Google Calendar synced: {added} new, {updated} updated, {removed} removed events.",
    }


def disconnect(db: Session) -> None:
    _save_tokens(db, None)
    for event in db.scalars(select(models.CalendarEvent).where(models.CalendarEvent.source == "google")).all():
        db.delete(event)
    db.commit()
