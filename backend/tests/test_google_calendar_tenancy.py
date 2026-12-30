from __future__ import annotations

from datetime import datetime
from urllib.parse import parse_qs, urlparse

import pytest

from app import models
from app.config import settings
from cryptography.fernet import Fernet
from app.database import SessionLocal
from sqlalchemy import select

from app.services import google_calendar


def test_google_calendar_oauth_tokens_state_and_events_are_account_scoped(monkeypatch):
    user_one = "11111111-1111-4111-8111-111111111111"
    user_two = "22222222-2222-4222-8222-222222222222"
    monkeypatch.setattr(settings, "cloud_auth_enabled", True)
    monkeypatch.setattr(settings, "integration_encryption_key", Fernet.generate_key().decode())
    monkeypatch.setattr(settings, "google_client_id", "test-client")
    monkeypatch.setattr(settings, "google_client_secret", "test-secret")
    monkeypatch.setattr(settings, "google_redirect_uri", "https://planner.test/api/integrations/google/callback")

    db = SessionLocal()
    try:
        url_one = google_calendar.authorize_url(db, user_one)
        url_two = google_calendar.authorize_url(db, user_two)
        state_one = parse_qs(urlparse(url_one).query)["state"][0]
        state_two = parse_qs(urlparse(url_two).query)["state"][0]
        assert state_one != state_two
        assert google_calendar.owner_for_state(db, state_one) == user_one
        assert google_calendar.owner_for_state(db, state_two) == user_two

        with pytest.raises(google_calendar.GoogleError, match="state did not match"):
            google_calendar.exchange_code(db, "unused", state_one, user_two)

        google_calendar._save_tokens(db, {"access_token": "one-token", "email": "one@gmail.test"}, user_one)
        google_calendar._save_tokens(db, {"access_token": "two-token", "email": "two@gmail.test"}, user_two)
        stored_secret = db.scalar(select(models.CloudAppSetting).where(
            models.CloudAppSetting.owner_id == user_one,
            models.CloudAppSetting.key == "google_oauth_tokens",
        ))
        assert set(stored_secret.value) == {"_encrypted_tokens"}
        assert "one" not in stored_secret.value["_encrypted_tokens"]
        db.add_all([
            models.CalendarEvent(owner_id=user_one, title="One event", start_at=datetime(2026, 12, 30), source="google", external_id="shared-google-id"),
            models.CalendarEvent(owner_id=user_two, title="Two event", start_at=datetime(2026, 12, 30), source="google", external_id="shared-google-id"),
        ])
        db.commit()

        status_one = google_calendar.status(db, user_one)
        status_two = google_calendar.status(db, user_two)
        assert status_one["email"] == "one@gmail.test"
        assert status_two["email"] == "two@gmail.test"
        assert status_one["synced_events"] == status_two["synced_events"] == 1

        google_calendar.disconnect(db, user_one)
        status_one = google_calendar.status(db, user_one)
        status_two = google_calendar.status(db, user_two)
        assert status_one["connected"] is False
        assert status_one["synced_events"] == 0
        assert status_two["connected"] is True
        assert status_two["synced_events"] == 1
        assert google_calendar.owner_for_state(db, state_one) is None
        assert google_calendar.owner_for_state(db, state_two) == user_two
    finally:
        db.close()
