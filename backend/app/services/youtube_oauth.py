"""Per-account OAuth connection for YouTube channel analytics."""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta
from typing import Any
from urllib.parse import urlencode

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models
from ..config import settings
from ..integration_secrets import IntegrationSecretError, cloud_secret_storage_ready, decrypt_cloud_tokens, encrypt_cloud_tokens

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo"

STATE_KEY = "youtube_oauth_state"
TOKEN_KEY = "youtube_oauth_tokens"

SCOPES = (
    "openid email "
    "https://www.googleapis.com/auth/youtube.readonly "
    "https://www.googleapis.com/auth/yt-analytics.readonly"
)


class YouTubeOAuthError(Exception):
    def __init__(self, detail: str, status_code: int = 400) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


def is_configured() -> bool:
    return bool(settings.google_client_id and settings.google_client_secret and settings.youtube_redirect_uri)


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
            raise YouTubeOAuthError(str(exc), 503) from exc
    _save_setting(db, TOKEN_KEY, value, owner_id)


def status(db: Session, owner_id: str | None = None) -> dict[str, Any]:
    tokens = _tokens(db, owner_id)
    connected = bool(tokens and (tokens.get("refresh_token") or tokens.get("access_token")))
    return {
        "configured": is_configured(),
        "connected": connected,
        "email": tokens.get("email") if tokens else None,
        "scope": tokens.get("scope") if tokens else None,
        "setup_hint": (
            "Set LP_INTEGRATION_ENCRYPTION_KEY on the API host to secure account OAuth tokens."
            if owner_id and not cloud_secret_storage_ready()
            else None if is_configured()
            else "Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET."
        ),
    }


def authorize_url(db: Session, owner_id: str | None = None) -> str:
    if not is_configured():
        raise YouTubeOAuthError("YouTube OAuth is not configured. Check Google client credentials.")
    if owner_id and not cloud_secret_storage_ready():
        raise YouTubeOAuthError("Set LP_INTEGRATION_ENCRYPTION_KEY on the API host before connecting YouTube.", 503)
    state = secrets.token_urlsafe(32)
    _save_setting(db, STATE_KEY, state, owner_id)
    db.commit()
    params = {
        "client_id": settings.google_client_id,
        "redirect_uri": settings.youtube_redirect_uri,
        "response_type": "code",
        "scope": SCOPES,
        "access_type": "offline",
        "include_granted_scopes": "true",
        "prompt": "consent",
        "state": state,
    }
    return f"{AUTH_URL}?{urlencode(params)}"


def owner_for_state(db: Session, state: str | None) -> str | None:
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

def exchange_code(db: Session, code: str, state: str, owner_id: str | None = None) -> None:
    if not is_configured():
        raise YouTubeOAuthError("YouTube OAuth is not configured.")
    state_row = _setting(db, STATE_KEY, owner_id)
    expected = state_row.value if state_row else None
    if not expected or not state or not secrets.compare_digest(str(expected), str(state)):
        raise YouTubeOAuthError("YouTube authorisation state did not match. Please start again.")
    if owner_id and (not state_row.updated_at or state_row.updated_at < datetime.utcnow() - timedelta(minutes=10)):
        raise YouTubeOAuthError("YouTube authorisation state expired. Please start again.")

    try:
        response = httpx.post(
            TOKEN_URL,
            data={
                "code": code,
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret,
                "redirect_uri": settings.youtube_redirect_uri,
                "grant_type": "authorization_code",
            },
            timeout=20.0,
        )
    except httpx.HTTPError as exc:
        raise YouTubeOAuthError(f"Could not reach Google: {exc}", 502) from exc
    if response.status_code != 200:
        raise YouTubeOAuthError(f"YouTube token exchange failed: {response.text[:250]}", 502)

    payload = response.json()
    previous = _tokens(db, owner_id) or {}
    tokens: dict[str, Any] = {
        "access_token": payload.get("access_token"),
        "refresh_token": payload.get("refresh_token") or previous.get("refresh_token"),
        "expires_at": (datetime.utcnow() + timedelta(seconds=int(payload.get("expires_in", 3600)))).isoformat(),
        "scope": payload.get("scope") or previous.get("scope"),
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


def access_token(db: Session, owner_id: str | None = None) -> str:
    tokens = _tokens(db, owner_id)
    if not tokens:
        raise YouTubeOAuthError("YouTube is not connected. Connect your Google account first.")

    expires_at = tokens.get("expires_at")
    needs_refresh = True
    if expires_at:
        try:
            needs_refresh = datetime.fromisoformat(expires_at) <= datetime.utcnow() + timedelta(seconds=60)
        except (TypeError, ValueError):
            needs_refresh = True

    if needs_refresh:
        refresh_token = tokens.get("refresh_token")
        if not refresh_token:
            raise YouTubeOAuthError("YouTube authorisation expired. Please reconnect.")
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
            raise YouTubeOAuthError(f"Could not refresh YouTube access: {exc}", 502) from exc
        if response.status_code != 200:
            raise YouTubeOAuthError("Google refused to refresh YouTube access. Reconnect the account.", 401)
        payload = response.json()
        tokens["access_token"] = payload.get("access_token")
        tokens["expires_at"] = (datetime.utcnow() + timedelta(seconds=int(payload.get("expires_in", 3600)))).isoformat()
        _save_tokens(db, tokens, owner_id)
        db.commit()

    token = tokens.get("access_token")
    if not token:
        raise YouTubeOAuthError("No valid YouTube access token is available.")
    return str(token)


def disconnect(db: Session, owner_id: str | None = None) -> None:
    _save_tokens(db, None, owner_id)
    _save_setting(db, STATE_KEY, None, owner_id)
    db.commit()
