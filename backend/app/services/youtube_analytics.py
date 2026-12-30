"""OAuth-backed YouTube channel lookup and private channel analytics."""
from __future__ import annotations

import re
from datetime import date, timedelta
from typing import Any
from urllib.parse import urlparse

import httpx
from sqlalchemy.orm import Session

from .. import models
from . import youtube_oauth

ANALYTICS_URL = "https://youtubeanalytics.googleapis.com/v2/reports"
DATA_API_URL = "https://www.googleapis.com/youtube/v3"


class YouTubeAnalyticsError(Exception):
    def __init__(self, detail: str, status_code: int = 400) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


def _oauth_get(url: str, token: str, **params: Any) -> dict[str, Any]:
    try:
        response = httpx.get(
            url,
            params=params,
            headers={"Authorization": f"Bearer {token}"},
            timeout=25.0,
        )
    except httpx.HTTPError as exc:
        raise YouTubeAnalyticsError(f"Could not reach YouTube: {exc}", 502) from exc

    if response.status_code != 200:
        try:
            message = response.json().get("error", {}).get("message", response.text[:300])
        except ValueError:
            message = response.text[:300]
        code = response.status_code if response.status_code in (400, 401, 403, 404) else 502
        raise YouTubeAnalyticsError(f"YouTube API error: {message}", code)
    return response.json()


def _channel_reference(value: str) -> tuple[str, str]:
    """Return (kind, value) for channel IDs, handles, or supported channel URLs."""
    raw = (value or "").strip()
    if not raw:
        raise YouTubeAnalyticsError("Enter a YouTube handle or channel URL.")
    if re.fullmatch(r"UC[\w-]{22}", raw):
        return "id", raw
    if raw.startswith("@") and re.fullmatch(r"@[\w.-]{3,100}", raw):
        return "handle", raw[1:]

    candidate = raw if "://" in raw else f"https://{raw}"
    parsed = urlparse(candidate)
    host = (parsed.netloc or "").lower().split(":")[0]
    if host not in {"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"}:
        raise YouTubeAnalyticsError("Use a youtube.com channel URL or an @handle.")
    parts = [part for part in parsed.path.split("/") if part]
    if host == "youtu.be":
        raise YouTubeAnalyticsError("That is a video link. Enter a channel URL instead.")
    if not parts:
        raise YouTubeAnalyticsError("The YouTube URL does not contain a channel identifier.")
    if parts[0] == "channel" and len(parts) > 1:
        return "id", parts[1]
    if parts[0].startswith("@"):
        return "handle", parts[0][1:]
    if parts[0] == "user" and len(parts) > 1:
        return "username", parts[1]
    if parts[0] == "c" and len(parts) > 1:
        return "handle", parts[1]
    raise YouTubeAnalyticsError("Supported URLs are /@handle and /channel/UC… URLs.")


def resolve_channel(db: Session, reference: str, owner_id: str | None = None) -> dict[str, Any]:
    """Resolve a channel using the connected account's OAuth token."""
    kind, value = _channel_reference(reference)
    token = youtube_oauth.access_token(db, owner_id)
    params: dict[str, Any] = {"part": "snippet,statistics,contentDetails"}
    if kind == "id":
        params["id"] = value
    elif kind == "handle":
        params["forHandle"] = value
    else:
        params["forUsername"] = value

    payload = _oauth_get(f"{DATA_API_URL}/channels", token, **params)
    items = payload.get("items") or []
    if not items:
        raise YouTubeAnalyticsError("YouTube could not find that channel.", 404)
    item = items[0]
    stats = item.get("statistics") or {}
    snippet = item.get("snippet") or {}
    custom = snippet.get("customUrl") or ""
    handle = custom if str(custom).startswith("@") else (f"@{custom}" if custom else "")
    return {
        "youtube_channel_id": item["id"],
        "name": snippet.get("title") or "YouTube channel",
        "handle": handle,
        "channel_url": f"https://www.youtube.com/channel/{item['id']}",
        "subscribers": int(stats.get("subscriberCount", 0) or 0),
        "total_videos": int(stats.get("videoCount", 0) or 0),
        "total_views": int(stats.get("viewCount", 0) or 0),
    }


def track_channel(db: Session, reference: str, owner_id: str | None = None) -> dict[str, Any]:
    """Resolve and add a channel, or return the existing tracked record."""
    details = resolve_channel(db, reference, owner_id)
    existing_query = db.query(models.YouTubeChannel).filter(
        models.YouTubeChannel.channel_url == details["channel_url"]
    )
    existing_query = existing_query.filter(models.YouTubeChannel.owner_id == owner_id if owner_id else models.YouTubeChannel.owner_id.is_(None))
    existing = existing_query.first()
    if existing is None and details["handle"]:
        existing_query = db.query(models.YouTubeChannel).filter(
            models.YouTubeChannel.handle == details["handle"]
        )
        existing_query = existing_query.filter(models.YouTubeChannel.owner_id == owner_id if owner_id else models.YouTubeChannel.owner_id.is_(None))
        existing = existing_query.first()
    if existing is None:
        existing = models.YouTubeChannel(
            owner_id=owner_id,
            name=details["name"], handle=details["handle"],
            channel_url=details["channel_url"], subscribers=details["subscribers"],
            total_videos=details["total_videos"], total_views=details["total_views"],
        )
        db.add(existing)
        db.commit()
        db.refresh(existing)
        created = True
    else:
        existing.name = details["name"]
        existing.handle = details["handle"] or existing.handle
        existing.channel_url = details["channel_url"]
        existing.subscribers = details["subscribers"]
        existing.total_videos = details["total_videos"]
        existing.total_views = details["total_views"]
        db.commit()
        db.refresh(existing)
        created = False
    return {
        "created": created,
        "message": "Channel added and verified." if created else "Channel already tracked; details refreshed.",
        "channel": {
            "id": existing.id, "name": existing.name, "handle": existing.handle,
            "channel_url": existing.channel_url, "subscribers": existing.subscribers,
            "total_videos": existing.total_videos, "total_views": existing.total_views,
        },
    }


def _request(
    db: Session,
    *,
    channel_id: str,
    start_date: date,
    end_date: date,
    metrics: str,
    dimensions: str | None = None,
    sort: str | None = None,
    max_results: int | None = None,
    owner_id: str | None = None,
) -> dict[str, Any]:
    if not channel_id:
        raise YouTubeAnalyticsError("A YouTube channel ID is required.")
    if start_date > end_date:
        raise YouTubeAnalyticsError("Start date must be before end date.")
    token = youtube_oauth.access_token(db, owner_id)
    params: dict[str, Any] = {
        "ids": f"channel=={channel_id}",
        "startDate": start_date.isoformat(),
        "endDate": end_date.isoformat(),
        "metrics": metrics,
    }
    if dimensions:
        params["dimensions"] = dimensions
    if sort:
        params["sort"] = sort
    if max_results:
        params["maxResults"] = max_results
    return _oauth_get(ANALYTICS_URL, token, **params)


def _rows(payload: dict[str, Any]) -> list[dict[str, Any]]:
    headers = [item.get("name") for item in payload.get("columnHeaders", [])]
    return [dict(zip(headers, row)) for row in payload.get("rows", [])]


def _period(days: int) -> tuple[date, date]:
    if not 1 <= days <= 365:
        raise YouTubeAnalyticsError("The analytics period must be between 1 and 365 days.")
    end_date = date.today() - timedelta(days=2)
    return end_date - timedelta(days=days - 1), end_date


def channel_overview(db: Session, channel_id: str, days: int = 28, owner_id: str | None = None) -> dict[str, Any]:
    start_date, end_date = _period(days)
    payload = _request(
        db, channel_id=channel_id, start_date=start_date, end_date=end_date,
        metrics="views,estimatedMinutesWatched,averageViewDuration,subscribersGained,subscribersLost,likes,comments,shares",
        owner_id=owner_id,
    )
    data = (_rows(payload) or [{}])[0]
    gained = int(data.get("subscribersGained", 0) or 0)
    lost = int(data.get("subscribersLost", 0) or 0)
    minutes = float(data.get("estimatedMinutesWatched", 0) or 0)
    return {
        "channel_id": channel_id,
        "period": {"start_date": start_date.isoformat(), "end_date": end_date.isoformat(), "days": days},
        "views": int(data.get("views", 0) or 0),
        "watch_minutes": minutes,
        "watch_hours": round(minutes / 60, 2),
        "average_view_duration_seconds": float(data.get("averageViewDuration", 0) or 0),
        "subscribers_gained": gained, "subscribers_lost": lost,
        "net_subscribers": gained - lost,
        "likes": int(data.get("likes", 0) or 0),
        "comments": int(data.get("comments", 0) or 0),
        "shares": int(data.get("shares", 0) or 0),
    }


def daily_performance(db: Session, channel_id: str, days: int = 28, owner_id: str | None = None) -> list[dict[str, Any]]:
    start_date, end_date = _period(days)
    payload = _request(
        db, channel_id=channel_id, start_date=start_date, end_date=end_date,
        dimensions="day", metrics="views,estimatedMinutesWatched,subscribersGained,subscribersLost", sort="day",
        owner_id=owner_id,
    )
    return _rows(payload)


def top_videos(db: Session, channel_id: str, days: int = 28, limit: int = 10, owner_id: str | None = None) -> list[dict[str, Any]]:
    if not 1 <= limit <= 50:
        raise YouTubeAnalyticsError("The video limit must be between 1 and 50.")
    start_date, end_date = _period(days)
    payload = _request(
        db, channel_id=channel_id, start_date=start_date, end_date=end_date,
        dimensions="video", metrics="views,estimatedMinutesWatched,averageViewDuration,likes,comments",
        sort="-views", max_results=limit, owner_id=owner_id,
    )
    rows = _rows(payload)
    video_ids = [str(row.get("video")) for row in rows if row.get("video")]
    if video_ids:
        token = youtube_oauth.access_token(db, owner_id)
        details = _oauth_get(
            f"{DATA_API_URL}/videos", token,
            part="snippet", id=",".join(video_ids[:50]),
        )
        titles = {
            item.get("id"): (item.get("snippet") or {}).get("title", "Untitled video")
            for item in details.get("items", [])
        }
        for row in rows:
            video_id = str(row.get("video", ""))
            row["title"] = titles.get(video_id, "Untitled video")
            row["url"] = f"https://www.youtube.com/watch?v={video_id}"
    return rows


def tracked_channel_analytics(db: Session, channel: models.YouTubeChannel, days: int = 28, owner_id: str | None = None) -> dict[str, Any]:
    if not channel.channel_url and not channel.handle:
        raise YouTubeAnalyticsError("Add a YouTube handle or channel URL before requesting private analytics.")
    details = resolve_channel(db, channel.channel_url or channel.handle, owner_id)
    # Persist canonical identity so handles remain resolvable and stable on later requests.
    channel.channel_url = details["channel_url"]
    channel.handle = details["handle"] or channel.handle
    channel.name = details["name"]
    db.commit()
    return {
        "channel_id": channel.id,
        "youtube_channel_id": details["youtube_channel_id"],
        "channel_name": channel.name,
        "overview": channel_overview(db, details["youtube_channel_id"], days, owner_id),
        "daily_performance": daily_performance(db, details["youtube_channel_id"], days, owner_id),
        "top_videos": top_videos(db, details["youtube_channel_id"], days, owner_id=owner_id),
    }
