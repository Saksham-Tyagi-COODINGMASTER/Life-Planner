"""Supabase access-token verification for future account-scoped API routes.

Routes use get_tenant_owner to select the verified account scope. Cloud mode
is disabled by default and startup validates the required hosted-service secrets.
"""
from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated, Any
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient

from .config import settings

_bearer = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class CloudUser:
    """Verified identity from the Supabase Auth access token."""

    id: str
    email: str | None


@lru_cache(maxsize=1)
def _jwks_client() -> PyJWKClient:
    if not settings.supabase_url:
        raise RuntimeError("SUPABASE_URL is required for cloud authentication.")
    return PyJWKClient(
        f"{settings.supabase_url}/auth/v1/.well-known/jwks.json",
        cache_keys=True,
        cache_jwk_set=True,
        lifespan=300,
        timeout=5,
    )


def verify_access_token(token: str) -> CloudUser:
    """Verify signature, issuer, audience and expiry before trusting claims."""
    if not settings.supabase_jwt_issuer:
        raise RuntimeError("SUPABASE_URL or SUPABASE_JWT_ISSUER must be configured.")
    try:
        signing_key = _jwks_client().get_signing_key_from_jwt(token)
        claims: dict[str, Any] = jwt.decode(
            token,
            signing_key.key,
            algorithms=["ES256", "RS256"],
            audience="authenticated",
            issuer=settings.supabase_jwt_issuer,
            options={"require": ["exp", "iat", "sub", "iss", "aud"]},
            leeway=30,
        )
    except Exception as exc:
        # Do not leak token parsing or key-fetch details to callers.
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired sign-in session.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    subject = claims.get("sub")
    if not isinstance(subject, str) or not subject.strip():
        raise HTTPException(status_code=401, detail="Sign-in session has no account ID.")
    try:
        account_id = str(UUID(subject))
    except ValueError as exc:
        raise HTTPException(status_code=401, detail="Sign-in session has an invalid account ID.") from exc
    email = claims.get("email")
    return CloudUser(id=account_id, email=email if isinstance(email, str) else None)


def get_tenant_owner(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> CloudUser | None:
    """Return verified cloud identity, or None for unchanged local mode."""
    if not settings.cloud_auth_enabled:
        if credentials is not None and credentials.scheme.lower() == "bearer":
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Cloud accounts are not enabled on this API deployment.",
            )
        return None
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sign in is required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return verify_access_token(credentials.credentials)


def get_current_user(
    owner: Annotated[CloudUser | None, Depends(get_tenant_owner)],
) -> CloudUser:
    """Strict dependency for endpoints that require a cloud account."""
    if owner is None:
        raise HTTPException(status_code=503, detail="Cloud accounts are not enabled on this deployment.")
    return owner


def require_local_workspace() -> None:
    """Fail closed for legacy global services not yet tenant-aware."""
    if settings.cloud_auth_enabled:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="This feature is temporarily unavailable in cloud-account mode until account isolation is complete.",
        )
