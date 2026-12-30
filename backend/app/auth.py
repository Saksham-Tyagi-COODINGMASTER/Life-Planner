"""Optional single-user password for local or single-user network deployments.

This legacy HTTP Basic mode is separate from future Supabase email/password
accounts. Do not configure LP_PASSWORD on a multi-account cloud deployment.
"""
from __future__ import annotations

import asyncio
import base64
import secrets
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.responses import PlainTextResponse

from .config import settings

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def _signed_in(header: str) -> bool:
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "basic":
        return False
    try:
        user, _, password = base64.b64decode(token, validate=True).decode("utf-8").partition(":")
    except (ValueError, UnicodeDecodeError):
        return False
    user_ok = secrets.compare_digest(user.encode(), settings.username.encode())
    password_ok = secrets.compare_digest(password.encode(), settings.password.encode())
    return user_ok and password_ok


def _cross_site(request: Request) -> bool:
    """Browsers resend Basic credentials to any request, so block writes from other sites."""
    origin = request.headers.get("origin")
    if request.method in SAFE_METHODS or not origin:
        return False
    return urlsplit(origin).netloc != request.headers.get("host") and origin not in settings.cors_origins


def check_password_settings() -> None:
    # Fail closed: enabling token auth before every data route is tenant-scoped
    # would create the illusion of account isolation while leaving shared data.
    if settings.cloud_auth_enabled:
        raise RuntimeError(
            "Cloud accounts are not ready: finish account ownership and route isolation before enabling LP_CLOUD_AUTH_ENABLED."
        )
    if settings.require_password and not settings.password:
        raise RuntimeError("Set LP_PASSWORD before putting the planner online.")
    if settings.password and len(settings.password) < 12:
        raise RuntimeError("LP_PASSWORD must be at least 12 characters long.")


def install_auth(app: FastAPI) -> None:
    @app.middleware("http")
    async def require_password(request: Request, call_next):
        # The health check stays open so the host can monitor the service.
        if not settings.password or request.method == "OPTIONS" or request.url.path == "/api/health":
            return await call_next(request)
        header = request.headers.get("authorization", "")
        if not _signed_in(header):
            if header:
                await asyncio.sleep(1)
            return PlainTextResponse(
                "Sign in to open your planner.",
                status_code=401,
                headers={"WWW-Authenticate": 'Basic realm="Lifetime Planner", charset="UTF-8"'},
            )
        if _cross_site(request):
            return PlainTextResponse("Request from another site blocked.", status_code=403)
        return await call_next(request)
