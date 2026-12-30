"""Optional single-user password for local or single-user network deployments.

This legacy HTTP Basic mode is separate from future Supabase email/password
accounts. Do not configure LP_PASSWORD on a multi-account cloud deployment.
"""
from __future__ import annotations

import asyncio
import base64
import secrets
from cryptography.fernet import Fernet, InvalidToken
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.responses import PlainTextResponse
from sqlalchemy.engine import make_url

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
    if settings.cloud_auth_enabled:
        if not settings.cloud_release_approved:
            raise RuntimeError(
                "Cloud account mode is release-gated. Set LP_CLOUD_RELEASE_APPROVED=true only after live staging verification."
            )
        if not settings.is_postgres:
            raise RuntimeError("Cloud accounts require LP_DATABASE_URL to point to managed PostgreSQL.")
        if not settings.supabase_url.startswith("https://") or not settings.supabase_jwt_issuer.startswith("https://"):
            raise RuntimeError("SUPABASE_URL and SUPABASE_JWT_ISSUER must use HTTPS before enabling cloud accounts.")
        if not settings.public_url.startswith("https://"):
            raise RuntimeError("Set LP_PUBLIC_URL to the HTTPS origin of the FastAPI service before enabling cloud accounts.")
        if make_url(settings.database_url).query.get("sslmode") not in {"require", "verify-ca", "verify-full"}:
            raise RuntimeError("Set PostgreSQL sslmode=require (or verify-ca / verify-full) in LP_DATABASE_URL for cloud accounts.")
        if not settings.supabase_service_role_key or not settings.supabase_storage_bucket:
            raise RuntimeError("Set the server-only Supabase Storage service-role key and private bucket before enabling cloud accounts.")
        if settings.password or settings.require_password:
            raise RuntimeError("Do not combine LP_PASSWORD / LP_REQUIRE_PASSWORD with Supabase cloud-account authentication.")
        if not settings.integration_encryption_key:
            raise RuntimeError("Set LP_INTEGRATION_ENCRYPTION_KEY before enabling cloud accounts.")
        try:
            Fernet(settings.integration_encryption_key.encode("ascii"))
        except (ValueError, UnicodeEncodeError, InvalidToken) as exc:
            raise RuntimeError("LP_INTEGRATION_ENCRYPTION_KEY must be a valid Fernet key.") from exc
        if not any(urlsplit(origin).scheme == "https" and bool(urlsplit(origin).netloc) for origin in settings.cors_origins):
            raise RuntimeError("Set LP_CORS_ORIGINS to include your HTTPS Vercel app origin before enabling cloud accounts.")
        return
    if settings.require_password and not settings.password:
        raise RuntimeError("Set LP_PASSWORD before putting the planner online.")
    if settings.password and len(settings.password) < 12:
        raise RuntimeError("LP_PASSWORD must be at least 12 characters long.")


def install_auth(app: FastAPI) -> None:
    @app.middleware("http")
    async def require_password(request: Request, call_next):
        # The health check stays open so the host can monitor the service.
        if settings.cloud_auth_enabled or not settings.password or request.method == "OPTIONS" or request.url.path == "/api/health":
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
