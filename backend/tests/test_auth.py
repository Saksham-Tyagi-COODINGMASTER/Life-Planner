import pytest

from app.auth import check_password_settings
from app.config import settings

PASSWORD = "correct-horse-battery"


@pytest.fixture
def protected(client, monkeypatch):
    monkeypatch.setattr(settings, "password", PASSWORD)
    return client


def test_password_guards_everything_but_health(protected):
    assert protected.get("/api/health").status_code == 200
    for path in ("/api/workspace", "/docs", "/api/backup/export"):
        assert protected.get(path).status_code == 401
    assert protected.get("/api/workspace", auth=("admin", "wrong-password")).status_code == 401
    assert protected.get("/api/workspace", auth=("admin", PASSWORD)).status_code == 200


def test_writes_from_other_sites_are_blocked(protected):
    def write(origin):
        return protected.post(
            "/api/profile", json={"name": "A"}, auth=("admin", PASSWORD), headers={"Origin": origin}
        ).status_code

    assert write("https://evil.example") == 403
    assert write("http://testserver") == 201


def test_weak_or_missing_password_stops_startup(monkeypatch):
    monkeypatch.setattr(settings, "password", "short")
    with pytest.raises(RuntimeError):
        check_password_settings()
    monkeypatch.setattr(settings, "password", "")
    monkeypatch.setattr(settings, "require_password", True)
    with pytest.raises(RuntimeError):
        check_password_settings()

def _configure_valid_cloud_auth(monkeypatch):
    from cryptography.fernet import Fernet

    monkeypatch.setattr(settings, "cloud_auth_enabled", True)
    monkeypatch.setattr(settings, "cloud_release_approved", True)
    monkeypatch.setattr(settings, "_database_url", "postgresql+psycopg://planner:secret@db.example.test:5432/planner?sslmode=require")
    monkeypatch.setattr(settings, "supabase_url", "https://project.example.supabase.co")
    monkeypatch.setattr(settings, "public_url", "https://api.example.test")
    monkeypatch.setattr(settings, "supabase_jwt_issuer", "https://project.example.supabase.co/auth/v1")
    monkeypatch.setattr(settings, "supabase_service_role_key", "server-only-service-role-key")
    monkeypatch.setattr(settings, "supabase_storage_bucket", "planner-media")
    monkeypatch.setattr(settings, "integration_encryption_key", Fernet.generate_key().decode("ascii"))
    monkeypatch.setattr(settings, "cors_origins", ["https://planner.vercel.app"])
    monkeypatch.setattr(settings, "password", "")
    monkeypatch.setattr(settings, "require_password", False)


def test_cloud_auth_startup_accepts_complete_secure_configuration(monkeypatch):
    _configure_valid_cloud_auth(monkeypatch)
    check_password_settings()


def test_cloud_auth_startup_rejects_sqlite_and_missing_storage_secrets(monkeypatch):
    _configure_valid_cloud_auth(monkeypatch)
    monkeypatch.setattr(settings, "_database_url", "sqlite:///./planner.db")
    with pytest.raises(RuntimeError, match="PostgreSQL"):
        check_password_settings()
    monkeypatch.setattr(settings, "_database_url", "postgresql+psycopg://planner:secret@db.example.test:5432/planner?sslmode=require")
    monkeypatch.setattr(settings, "supabase_service_role_key", "")
    with pytest.raises(RuntimeError, match="service-role"):
        check_password_settings()


def test_cloud_auth_startup_rejects_basic_auth_and_invalid_encryption_key(monkeypatch):
    _configure_valid_cloud_auth(monkeypatch)
    monkeypatch.setattr(settings, "password", PASSWORD)
    with pytest.raises(RuntimeError, match="Do not combine"):
        check_password_settings()
    monkeypatch.setattr(settings, "password", "")
    monkeypatch.setattr(settings, "integration_encryption_key", "not-a-fernet-key")
    with pytest.raises(RuntimeError, match="valid Fernet key"):
        check_password_settings()


def test_cloud_auth_startup_requires_non_local_frontend_origin(monkeypatch):
    _configure_valid_cloud_auth(monkeypatch)
    monkeypatch.setattr(settings, "cors_origins", ["http://localhost:5173"])
    with pytest.raises(RuntimeError, match="HTTPS Vercel"):
        check_password_settings()


def test_cloud_auth_requires_explicit_release_approval(monkeypatch):
    _configure_valid_cloud_auth(monkeypatch)
    monkeypatch.setattr(settings, "cloud_release_approved", False)
    with pytest.raises(RuntimeError, match="release-gated"):
        check_password_settings()

def test_cloud_auth_requires_explicit_release_approval(monkeypatch):
    monkeypatch.setattr(settings, "cloud_auth_enabled", True)
    monkeypatch.setattr(settings, "cloud_release_approved", False)
    with pytest.raises(RuntimeError, match="release-gated"):
        check_password_settings()
