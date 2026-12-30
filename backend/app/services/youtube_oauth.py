"""Separate OAuth connection for YouTube channel analytics."""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta
from typing import Any
from urllib.parse import urlencode

import httpx
from sqlalchemy.orm import Session

from .. import models
from ..config import settings

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo"

# Keep YouTube authentication separate from Google Calendar.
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
    return bool(
        settings.google_client_id
        and settings.google_client_secret
        and settings.youtube_redirect_uri
    )


def _tokens(db: Session) -> dict[str, Any] | None:
    row = db.get(models.AppSetting, TOKEN_KEY)

    if row is None or not isinstance(row.value, dict):
        return None

    return row.value


def _save_tokens(
    db: Session,
    value: dict[str, Any] | None,
) -> None:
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

    connected = bool(
        tokens
        and (
            tokens.get("refresh_token")
            or tokens.get("access_token")
        )
    )

    return {
        "configured": is_configured(),
        "connected": connected,
        "email": tokens.get("email") if tokens else None,
        "scope": tokens.get("scope") if tokens else None,
        "setup_hint": (
            None
            if is_configured()
            else "Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET."
        ),
    }


def authorize_url(db: Session) -> str:
    if not is_configured():
        raise YouTubeOAuthError(
            "YouTube OAuth is not configured. Check Google client credentials."
        )

    state = secrets.token_urlsafe(32)
    row = db.get(models.AppSetting, STATE_KEY)

    if row is None:
        db.add(models.AppSetting(key=STATE_KEY, value=state))
    else:
        row.value = state
        row.updated_at = datetime.utcnow()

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


def exchange_code(
    db: Session,
    code: str,
    state: str,
) -> None:
    if not is_configured():
        raise YouTubeOAuthError("YouTube OAuth is not configured.")

    state_row = db.get(models.AppSetting, STATE_KEY)
    expected = state_row.value if state_row else None

    if not expected or not state or not secrets.compare_digest(
        str(expected), str(state)
    ):
        raise YouTubeOAuthError(
            "YouTube authorisation state did not match. Please start again."
        )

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
        raise YouTubeOAuthError(
            f"Could not reach Google: {exc}", 502
        ) from exc

    if response.status_code != 200:
        raise YouTubeOAuthError(
            f"YouTube token exchange failed: {response.text[:250]}",
            502,
        )

    payload = response.json()
    previous = _tokens(db) or {}

    tokens: dict[str, Any] = {
        "access_token": payload.get("access_token"),
        "refresh_token": (
            payload.get("refresh_token")
            or previous.get("refresh_token")
        ),
        "expires_at": (
            datetime.utcnow()
            + timedelta(
                seconds=int(payload.get("expires_in", 3600))
            )
        ).isoformat(),
        "scope": payload.get("scope") or previous.get("scope"),
        "email": previous.get("email"),
    }

    if tokens["access_token"]:
        try:
            info = httpx.get(
                USERINFO_URL,
                headers={
                    "Authorization": (
                        f"Bearer {tokens['access_token']}"
                    )
                },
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


def access_token(db: Session) -> str:
    tokens = _tokens(db)

    if not tokens:
        raise YouTubeOAuthError(
            "YouTube is not connected. Connect your Google account first."
        )

    expires_at = tokens.get("expires_at")
    needs_refresh = True

    if expires_at:
        try:
            needs_refresh = (
                datetime.fromisoformat(expires_at)
                <= datetime.utcnow() + timedelta(seconds=60)
            )
        except (TypeError, ValueError):
            needs_refresh = True

    if needs_refresh:
        refresh_token = tokens.get("refresh_token")

        if not refresh_token:
            raise YouTubeOAuthError(
                "YouTube authorisation expired. Please reconnect."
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
            raise YouTubeOAuthError(
                f"Could not refresh YouTube access: {exc}", 502
            ) from exc

        if response.status_code != 200:
            raise YouTubeOAuthError(
                "Google refused to refresh YouTube access. Reconnect the account.",
                401,
            )

        payload = response.json()

        tokens["access_token"] = payload.get("access_token")
        tokens["expires_at"] = (
            datetime.utcnow()
            + timedelta(
                seconds=int(payload.get("expires_in", 3600))
            )
        ).isoformat()

        _save_tokens(db, tokens)
        db.commit()

    token = tokens.get("access_token")

    if not token:
        raise YouTubeOAuthError(
            "No valid YouTube access token is available."
        )

    return str(token)


def disconnect(db: Session) -> None:
    _save_tokens(db, None)

    state_row = db.get(models.AppSetting, STATE_KEY)

    if state_row is not None:
        db.delete(state_row)

    db.commit()
