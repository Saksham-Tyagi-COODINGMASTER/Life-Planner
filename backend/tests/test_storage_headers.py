from __future__ import annotations

from fastapi import HTTPException

from app import storage
from app.config import settings


def test_supabase_secret_api_key_is_sent_only_as_apikey(monkeypatch):
    monkeypatch.setattr(settings, "supabase_url", "https://project.example.supabase.co")
    monkeypatch.setattr(settings, "supabase_service_role_key", "sb_secret_test_value")
    monkeypatch.setattr(settings, "supabase_storage_bucket", "planner-media")

    headers = storage._headers("image/png")

    assert headers["apikey"] == "sb_secret_test_value"
    assert headers["Content-Type"] == "image/png"
    assert "Authorization" not in headers


def test_private_storage_headers_fail_closed_when_not_configured(monkeypatch):
    monkeypatch.setattr(settings, "supabase_url", "")
    monkeypatch.setattr(settings, "supabase_service_role_key", "")
    monkeypatch.setattr(settings, "supabase_storage_bucket", "planner-media")

    try:
        storage._headers()
    except HTTPException as error:
        assert error.status_code == 503
    else:
        raise AssertionError("Storage headers must fail closed without credentials")
