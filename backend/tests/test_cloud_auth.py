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
