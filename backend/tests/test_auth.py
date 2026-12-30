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
