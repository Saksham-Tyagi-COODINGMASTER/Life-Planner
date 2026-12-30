from __future__ import annotations

import httpx

from app.config import settings
from app.services import codeforces, google_calendar, youtube_api


class FakeResponse:
    def __init__(self, payload, status_code: int = 200, text: str = ""):
        self._payload = payload
        self.status_code = status_code
        self.text = text

    def json(self):
        if isinstance(self._payload, Exception):
            raise self._payload
        return self._payload


def test_codeforces_sync_success(client, monkeypatch):
    client.post("/api/profile", json={"name": "Ada", "timezone": "UTC"})

    submissions = [
        {"verdict": "OK", "creationTimeSeconds": 1767000000, "problem": {"contestId": 1, "index": "A", "name": "Theatre Square", "rating": 800, "tags": ["math"]}},
        {"verdict": "WRONG_ANSWER", "creationTimeSeconds": 1766999000, "problem": {"contestId": 1, "index": "A", "name": "Theatre Square", "rating": 800, "tags": ["math"]}},
        {"verdict": "OK", "creationTimeSeconds": 1767000100, "problem": {"contestId": 1, "index": "A", "name": "Theatre Square", "rating": 800, "tags": ["math"]}},
        {"verdict": "OK", "creationTimeSeconds": 1767100000, "problem": {"contestId": 20, "index": "C", "name": "Dijkstra?", "rating": 1600, "tags": ["graphs", "shortest paths"]}},
        {"verdict": "OK", "creationTimeSeconds": 1767200000, "problem": {"contestId": 30, "index": "F", "name": "Hard One", "rating": 2400, "tags": ["dp"]}},
    ]
    ratings = [
        {"contestId": 100, "contestName": "Round 1", "rank": 1500, "ratingUpdateTimeSeconds": 1767000000, "oldRating": 1200, "newRating": 1250},
        {"contestId": 101, "contestName": "Round 2", "rank": 800, "ratingUpdateTimeSeconds": 1767100000, "oldRating": 1250, "newRating": 1320},
    ]

    def fake_get(url, params=None, timeout=None, headers=None):
        method = url.rsplit("/", 1)[-1]
        assert params.get("handles") == "tourist" or params.get("handle") == "tourist"
        if method == "user.info":
            return FakeResponse({"status": "OK", "result": [{"handle": "tourist", "rating": 1320, "maxRating": 1400, "rank": "expert", "maxRank": "expert", "contribution": 5}]})
        if method == "user.rating":
            return FakeResponse({"status": "OK", "result": ratings})
        if method == "user.status":
            return FakeResponse({"status": "OK", "result": submissions})
        raise AssertionError(f"unexpected URL {url}")

    monkeypatch.setattr(codeforces.httpx, "get", fake_get)

    response = client.post("/api/coding/sync/codeforces", json={"handle": "tourist"})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["added_problems"] == 3
    assert body["added_contests"] == 2
    assert body["profile"]["handle"] == "tourist"
    assert body["profile"]["stats"]["rating"] == 1320

    problems = client.get("/api/coding-problems").json()
    by_title = {p["title"]: p for p in problems}
    assert by_title["Theatre Square"]["difficulty"] == "Easy"
    assert by_title["Theatre Square"]["topic"] == "Math"
    assert by_title["Dijkstra?"]["difficulty"] == "Medium"
    assert by_title["Hard One"]["difficulty"] == "Hard"
    # Duplicate accepted submissions for the same problem are stored once.
    assert len(problems) == 3
    assert all(p["platform"] == "Codeforces" for p in problems)

    contests = client.get("/api/coding-contests").json()
    assert {c["name"] for c in contests} == {"Round 1", "Round 2"}
    assert {c["rating_change"] for c in contests} == {50, 70}

    # A second sync is idempotent and adds nothing.
    again = client.post("/api/coding/sync/codeforces", json={"handle": "tourist"})
    assert again.status_code == 200
    assert again.json()["added_problems"] == 0 and again.json()["added_contests"] == 0
    assert len(client.get("/api/coding-problems").json()) == 3


def test_codeforces_failure_is_reported_and_never_faked(client, monkeypatch):
    client.post("/api/profile", json={"name": "Ada"})

    def failing_get(*_args, **_kwargs):
        raise httpx.ConnectError("network down")

    monkeypatch.setattr(codeforces.httpx, "get", failing_get)
    response = client.post("/api/coding/sync/codeforces", json={"handle": "tourist"})
    assert response.status_code == 502
    assert "Could not reach Codeforces" in response.json()["detail"]
    assert client.get("/api/coding-problems").json() == []
    assert client.get("/api/coding-profiles").json() == []

    def rejected_get(*_args, **_kwargs):
        return FakeResponse({"status": "FAILED", "comment": "handle: User with handle xyz not found"})

    monkeypatch.setattr(codeforces.httpx, "get", rejected_get)
    response = client.post("/api/coding/sync/codeforces", json={"handle": "xyz"})
    assert response.status_code == 502
    assert "not found" in response.json()["detail"]
    assert client.get("/api/coding-problems").json() == []

    assert client.post("/api/coding/sync/codeforces", json={"handle": ""}).status_code == 400


def test_google_calendar_optional_flow(client, monkeypatch):
    client.post("/api/profile", json={"name": "Ada", "timezone": "Europe/London"})
    monkeypatch.setattr(settings, "google_client_id", "test-client-id")
    monkeypatch.setattr(settings, "google_client_secret", "test-secret")

    status = client.get("/api/integrations/google/status").json()
    assert status["configured"] is True and status["connected"] is False

    authorized = client.get("/api/integrations/google/authorize")
    assert authorized.status_code == 200
    url = authorized.json()["authorize_url"]
    assert url.startswith("https://accounts.google.com/o/oauth2/v2/auth?")
    assert "client_id=test-client-id" in url and "calendar.events" in url and "state=" in url

    # Wrong state must be rejected.
    mismatch = client.get("/api/integrations/google/callback", params={"code": "abc", "state": "wrong"}, follow_redirects=False)
    assert mismatch.status_code in (302, 307)
    assert "google=error" in mismatch.headers["location"]

    # Store tokens directly to test the sync logic without contacting Google.
    client.put("/api/settings/google_tokens", json={"value": {"access_token": "tok", "refresh_token": "ref", "expires_at": "2999-01-01T00:00:00", "email": "ada@example.com"}})
    assert client.get("/api/integrations/google/status").json()["connected"] is True

    events_payload = {
        "nextSyncToken": "sync-token-1",
        "items": [
            {
                "id": "evt-1", "status": "confirmed", "summary": "Team sync", "location": "London",
                "start": {"dateTime": "2027-01-10T10:00:00Z"}, "end": {"dateTime": "2027-01-10T11:00:00Z"},
            },
            {"id": "evt-2", "status": "confirmed", "summary": "Holiday", "start": {"date": "2027-02-01"}, "end": {"date": "2027-02-02"}},
            {"id": "evt-3", "status": "cancelled", "summary": "Removed", "start": {"date": "2027-02-03"}},
        ]
    }

    def fake_get(url, params=None, headers=None, timeout=None):
        assert headers["Authorization"] == "Bearer tok"
        return FakeResponse(events_payload, 200)

    monkeypatch.setattr(google_calendar.httpx, "get", fake_get)
    synced = client.post("/api/integrations/google/sync")
    assert synced.status_code == 200, synced.text
    assert synced.json()["added"] == 2
    events = client.get("/api/calendar-events", params={"source": "google"}).json()
    assert len(events) == 2
    team_sync = next(e for e in events if e["title"] == "Team sync")
    # 10:00 UTC is 10:00 in London in January (GMT); stored as local profile time.
    assert team_sync["start_at"] == "2027-01-10T10:00:00"
    holiday = next(e for e in events if e["title"] == "Holiday")
    assert holiday["all_day"] is True and holiday["start_at"] == "2027-02-01T00:00:00"

    # Second sync updates rather than duplicates; a removed Google event is deleted.
    events_payload["items"] = [events_payload["items"][0], {**events_payload["items"][1], "summary": "Summer holiday"}, events_payload["items"][2]]
    events_payload["items"][0]["summary"] = "Team sync updated"
    again = client.post("/api/integrations/google/sync")
    assert again.status_code == 200
    assert again.json()["updated"] == 2 and again.json()["added"] == 0
    assert {e["title"] for e in client.get("/api/calendar-events").json()} == {"Team sync updated", "Summer holiday"}

    disconnected = client.post("/api/integrations/google/disconnect")
    assert disconnected.status_code == 200
    assert client.get("/api/calendar-events").json() == []
    assert client.get("/api/integrations/google/status").json()["connected"] is False


def test_youtube_sync_with_mock_api(client, monkeypatch):
    client.post("/api/profile", json={"name": "Ada"})
    channel = client.post("/api/youtube-channels", json={"name": "My Channel", "handle": "@ada"}).json()
    monkeypatch.setattr(settings, "youtube_api_key", "test-key")
    assert client.get("/api/integrations/youtube/status").json()["configured"] is True

    def fake_get(url, params=None, timeout=None):
        assert params["key"] == "test-key"
        if url.endswith("/channels"):
            assert params["forHandle"] == "@ada"
            return FakeResponse(
                {
                    "items": [
                        {
                            "id": "UC123",
                            "snippet": {"title": "Ada Codes", "customUrl": "@adacodes"},
                            "statistics": {"subscriberCount": "1234", "videoCount": "2", "viewCount": "56000"},
                            "contentDetails": {"relatedPlaylists": {"uploads": "UU123"}},
                        }
                    ]
                }
            )
        if url.endswith("/playlistItems"):
            return FakeResponse({"items": [{"contentDetails": {"videoId": "v1"}}, {"contentDetails": {"videoId": "v2"}}]})
        if url.endswith("/videos"):
            assert params["id"] == "v1,v2"
            return FakeResponse(
                {
                    "items": [
                        {"id": "v1", "snippet": {"title": "First", "publishedAt": "2026-12-01T10:00:00Z"}, "statistics": {"viewCount": "1000", "likeCount": "50", "commentCount": "5"}},
                        {"id": "v2", "snippet": {"title": "Second", "publishedAt": "2026-12-15T10:00:00Z"}, "statistics": {"viewCount": "3000", "likeCount": "80", "commentCount": "9"}},
                    ]
                }
            )
        raise AssertionError(url)

    monkeypatch.setattr(youtube_api.httpx, "get", fake_get)
    response = client.post(f"/api/youtube/channels/{channel['id']}/sync")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["added"] == 2
    assert body["channel"]["name"] == "Ada Codes"
    assert body["channel"]["subscribers"] == 1234
    assert body["channel"]["total_views"] == 56000

    videos = client.get("/api/youtube-videos").json()
    assert {v["title"] for v in videos} == {"First", "Second"}
    assert next(v for v in videos if v["title"] == "Second")["views"] == 3000
    assert next(v for v in videos if v["title"] == "First")["published_at"] == "2026-12-01"

    again = client.post(f"/api/youtube/channels/{channel['id']}/sync")
    assert again.json()["added"] == 0 and again.json()["updated"] == 2
    assert len(client.get("/api/youtube-videos").json()) == 2



def test_youtube_private_analytics_empty_dashboard(client):
    response = client.get("/api/youtube/analytics/overview?days=28")
    assert response.status_code == 200
    payload = response.json()
    assert payload["tracked_channels"] == 0
    assert payload["successful_channels"] == 0
    assert payload["totals"]["views"] == 0
    assert payload["channels"] == []


def test_youtube_track_endpoint_uses_oauth_resolver(client, monkeypatch):
    from app.services import youtube_analytics

    monkeypatch.setattr(
        youtube_analytics,
        "track_channel",
        lambda db, reference, owner_id=None: {
            "created": True,
            "message": "Channel added and verified.",
            "channel": {"id": 7, "name": "Example", "handle": "@example"},
        },
    )
    response = client.post(
        "/api/youtube/channels/track",
        json={"channel_ref": "@example"},
    )
    assert response.status_code == 200
    assert response.json()["channel"]["handle"] == "@example"


def test_youtube_channel_comparison_empty(client):
    response = client.get("/api/youtube/analytics/compare?days=90")
    assert response.status_code == 200
    assert response.json() == {"period_days": 90, "channels": [], "errors": []}


def test_youtube_track_by_handle_is_canonical_and_deduplicated(client, monkeypatch):
    from app.services import youtube_analytics, youtube_oauth

    monkeypatch.setattr(youtube_oauth, "access_token", lambda db, owner_id=None: "oauth-token")
    monkeypatch.setattr(
        youtube_analytics,
        "_oauth_get",
        lambda url, token, **params: {
            "items": [{
                "id": "UC1234567890123456789012",
                "snippet": {"title": "Example Channel", "customUrl": "@example"},
                "statistics": {"subscriberCount": "1200", "videoCount": "42", "viewCount": "98000"},
            }]
        },
    )

    first = client.post("/api/youtube/channels/track", json={"channel_ref": "@example"})
    assert first.status_code == 200, first.text
    assert first.json()["created"] is True
    channel = first.json()["channel"]
    assert channel["channel_url"].endswith("/UC1234567890123456789012")
    assert channel["subscribers"] == 1200

    second = client.post(
        "/api/youtube/channels/track",
        json={"channel_ref": "https://www.youtube.com/channel/UC1234567890123456789012"},
    )
    assert second.status_code == 200, second.text
    assert second.json()["created"] is False
    assert second.json()["channel"]["id"] == channel["id"]
    assert len(client.get("/api/youtube-channels").json()) == 1
