from __future__ import annotations

import pytest
from fastapi import HTTPException

from app.cloud_auth import get_current_user, get_tenant_owner, verify_access_token
from app.config import settings


def test_cloud_account_dependency_fails_closed_until_enabled(monkeypatch):
    monkeypatch.setattr(settings, "cloud_auth_enabled", False)
    with pytest.raises(HTTPException) as error:
        get_current_user(None)
    assert error.value.status_code == 503


def test_cloud_account_dependency_requires_bearer_token(monkeypatch):
    monkeypatch.setattr(settings, "cloud_auth_enabled", True)
    with pytest.raises(HTTPException) as error:
        get_tenant_owner(None)
    assert error.value.status_code == 401


def test_token_verification_requires_supabase_issuer(monkeypatch):
    monkeypatch.setattr(settings, "supabase_jwt_issuer", "")
    with pytest.raises(RuntimeError, match="SUPABASE_URL"):
        verify_access_token("not-a-token")


def test_signed_supabase_access_token_is_verified_and_normalized(monkeypatch):
    from datetime import datetime, timedelta, timezone
    from types import SimpleNamespace

    import jwt
    from cryptography.hazmat.primitives.asymmetric import rsa

    from app import cloud_auth

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_key = private_key.public_key()
    issuer = "https://project.example.supabase.co/auth/v1"
    subject = "11111111-1111-4111-8111-111111111111"
    now = datetime.now(timezone.utc)
    token = jwt.encode(
        {
            "sub": subject,
            "email": "planner@example.test",
            "iss": issuer,
            "aud": "authenticated",
            "iat": now,
            "exp": now + timedelta(minutes=10),
        },
        private_key,
        algorithm="RS256",
    )
    monkeypatch.setattr(settings, "supabase_jwt_issuer", issuer)
    monkeypatch.setattr(
        cloud_auth,
        "_jwks_client",
        lambda: SimpleNamespace(get_signing_key_from_jwt=lambda _token: SimpleNamespace(key=public_key)),
    )

    user = verify_access_token(token)
    assert user.id == subject
    assert user.email == "planner@example.test"


def test_signed_supabase_access_token_rejects_wrong_issuer_and_subject(monkeypatch):
    from datetime import datetime, timedelta, timezone
    from types import SimpleNamespace

    import jwt
    from cryptography.hazmat.primitives.asymmetric import rsa

    from app import cloud_auth

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    issuer = "https://project.example.supabase.co/auth/v1"
    now = datetime.now(timezone.utc)
    monkeypatch.setattr(settings, "supabase_jwt_issuer", issuer)
    monkeypatch.setattr(
        cloud_auth,
        "_jwks_client",
        lambda: SimpleNamespace(get_signing_key_from_jwt=lambda _token: SimpleNamespace(key=private_key.public_key())),
    )

    wrong_issuer = jwt.encode(
        {"sub": "11111111-1111-4111-8111-111111111111", "iss": "https://evil.example", "aud": "authenticated", "iat": now, "exp": now + timedelta(minutes=10)},
        private_key, algorithm="RS256",
    )
    with pytest.raises(HTTPException) as error:
        verify_access_token(wrong_issuer)
    assert error.value.status_code == 401

    invalid_subject = jwt.encode(
        {"sub": "not-a-uuid", "iss": issuer, "aud": "authenticated", "iat": now, "exp": now + timedelta(minutes=10)},
        private_key, algorithm="RS256",
    )
    with pytest.raises(HTTPException) as error:
        verify_access_token(invalid_subject)
    assert error.value.status_code == 401


def test_cloud_mode_uses_bearer_auth_not_legacy_basic(client, monkeypatch):
    monkeypatch.setattr(settings, "cloud_auth_enabled", True)
    monkeypatch.setattr(settings, "password", "")
    monkeypatch.setattr(settings, "require_password", False)

    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["cloud_accounts_enabled"] is True

    response = client.get("/api/workspace", auth=("admin", "correct-horse-battery"))
    assert response.status_code == 401
    assert response.json()["detail"] == "Sign in is required."


def test_local_api_rejects_bearer_token_instead_of_silently_using_shared_workspace(monkeypatch):
    from fastapi.security import HTTPAuthorizationCredentials

    monkeypatch.setattr(settings, "cloud_auth_enabled", False)
    credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials="supabase-session")
    with pytest.raises(HTTPException) as error:
        get_tenant_owner(credentials)
    assert error.value.status_code == 503
    assert "not enabled" in error.value.detail
