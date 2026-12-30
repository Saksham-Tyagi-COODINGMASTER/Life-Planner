
"""Runtime configuration. All paths are resolved once at import time."""
from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = BACKEND_DIR.parent

load_dotenv(BACKEND_DIR / ".env")
load_dotenv(PROJECT_DIR / ".env")


def _bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


class Settings:
    app_name = "Lifetime Planner"
    app_version = "1.1.0"
    backup_format = "lifetime-planner-backup"
    backup_version = 1

    def __init__(self) -> None:
        self.data_dir = Path(
            os.environ.get("LP_DATA_DIR", str(BACKEND_DIR / "data"))
        ).resolve()
        self.host = os.environ.get("LP_HOST", "127.0.0.1")
        self.port = int(os.environ.get("LP_PORT", "8000"))
        self.cors_origins = [
            o.strip()
            for o in os.environ.get(
                "LP_CORS_ORIGINS",
                "http://localhost:5173,http://127.0.0.1:5173",
            ).split(",")
            if o.strip()
        ]
        self.max_upload_mb = int(os.environ.get("LP_MAX_UPLOAD_MB", "25"))
        self.max_video_mb = int(os.environ.get("LP_MAX_VIDEO_MB", "80"))
        self.max_backup_uncompressed_mb = int(
            os.environ.get("LP_MAX_BACKUP_MB", "1024")
        )
        self.frontend_dist = Path(
            os.environ.get(
                "LP_FRONTEND_DIST",
                str(PROJECT_DIR / "frontend" / "dist"),
            )
        ).resolve()

        # Render sets RENDER_EXTERNAL_URL to the service's public address.
        self.public_url = (
            os.environ.get("LP_PUBLIC_URL")
            or os.environ.get("RENDER_EXTERNAL_URL")
            or "http://127.0.0.1:8000"
        ).rstrip("/")

        # Sign-in for a planner reachable over a network. Empty means no password.
        self.username = os.environ.get("LP_USERNAME", "admin")
        self.password = os.environ.get("LP_PASSWORD", "")
        self.require_password = _bool(os.environ.get("LP_REQUIRE_PASSWORD"))

        # Shared Google OAuth client credentials.
        self.google_client_id = os.environ.get(
            "GOOGLE_CLIENT_ID", ""
        ).strip()
        self.google_client_secret = os.environ.get(
            "GOOGLE_CLIENT_SECRET", ""
        ).strip()

        # Independent redirect URIs for each integration.
        self.google_redirect_uri = os.environ.get(
            "GOOGLE_REDIRECT_URI",
            f"{self.public_url}/api/integrations/google/callback",
        ).strip()

        self.youtube_redirect_uri = os.environ.get(
            "YOUTUBE_REDIRECT_URI",
            f"{self.public_url}/api/integrations/youtube/callback",
        ).strip()

        # Optional public YouTube Data API key.
        self.youtube_api_key = os.environ.get(
            "YOUTUBE_API_KEY", ""
        ).strip()

        self.allowed_image_types = {
            "image/jpeg": ".jpg",
            "image/png": ".png",
            "image/webp": ".webp",
            "image/gif": ".gif",
        }

        self.allowed_video_types = {
            "video/mp4": ".mp4",
            "video/webm": ".webm",
        }

    @property
    def db_path(self) -> Path:
        return self.data_dir / "lifetime_planner.db"

    @property
    def media_dir(self) -> Path:
        return self.data_dir / "media"

    @property
    def safety_backup_dir(self) -> Path:
        return self.data_dir / "safety_backups"

    @property
    def database_url(self) -> str:
        return f"sqlite:///{self.db_path}"

    def ensure_dirs(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.media_dir.mkdir(parents=True, exist_ok=True)
        self.safety_backup_dir.mkdir(parents=True, exist_ok=True)


settings = Settings()
