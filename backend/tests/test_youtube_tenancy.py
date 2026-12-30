from __future__ import annotations

from urllib.parse import parse_qs, urlparse

from app.config import settings
from cryptography.fernet import Fernet
from app.database import SessionLocal
from sqlalchemy import select

from app.services import youtube_analytics, youtube_oauth


def test_youtube_oauth_and_tracked_channels_are_account_scoped(monkeypatch):
    user_one = "11111111-1111-4111-8111-111111111111"
    user_two = "22222222-2222-4222-8222-222222222222"
    monkeypatch.setattr(settings, "cloud_auth_enabled", True)
    monkeypatch.setattr(settings, "integration_encryption_key", Fernet.generate_key().decode())
    monkeypatch.setattr(settings, "google_client_id", "test-client")
    monkeypatch.setattr(settings, "google_client_secret", "test-secret")
    monkeypatch.setattr(settings, "youtube_redirect_uri", "https://planner.test/api/integrations/youtube/callback")

    db = SessionLocal()
    try:
        url_one = youtube_oauth.authorize_url(db, user_one)
        url_two = youtube_oauth.authorize_url(db, user_two)
        state_one = parse_qs(urlparse(url_one).query)["state"][0]
        state_two = parse_qs(urlparse(url_two).query)["state"][0]
        assert youtube_oauth.owner_for_state(db, state_one) == user_one
        assert youtube_oauth.owner_for_state(db, state_two) == user_two

        youtube_oauth._save_tokens(db, {"access_token": "one", "email": "one@gmail.test"}, user_one)
        youtube_oauth._save_tokens(db, {"access_token": "two", "email": "two@gmail.test"}, user_two)
        stored_secret = db.scalar(select(models.CloudAppSetting).where(
            models.CloudAppSetting.owner_id == user_one,
            models.CloudAppSetting.key == "youtube_oauth_tokens",
        ))
        assert set(stored_secret.value) == {"_encrypted_tokens"}
        assert "one" not in stored_secret.value["_encrypted_tokens"]
        db.commit()
        assert youtube_oauth.status(db, user_one)["email"] == "one@gmail.test"
        assert youtube_oauth.status(db, user_two)["email"] == "two@gmail.test"

        details = {
            "youtube_channel_id": "UC1234567890123456789012",
            "name": "Same Channel",
            "handle": "@same",
            "channel_url": "https://www.youtube.com/channel/UC1234567890123456789012",
            "subscribers": 100,
            "total_videos": 20,
            "total_views": 5000,
        }
        monkeypatch.setattr(youtube_analytics, "resolve_channel", lambda db, reference, owner_id=None: details)
        first = youtube_analytics.track_channel(db, "@same", user_one)
        second = youtube_analytics.track_channel(db, "@same", user_two)
        repeated = youtube_analytics.track_channel(db, "@same", user_one)
        assert first["created"] is True
        assert second["created"] is True
        assert repeated["created"] is False

        youtube_oauth.disconnect(db, user_one)
        assert youtube_oauth.status(db, user_one)["connected"] is False
        assert youtube_oauth.status(db, user_two)["connected"] is True
        assert youtube_oauth.owner_for_state(db, state_one) is None
    finally:
        db.close()
