"""Optional YouTube Data API v3 sync using an owner-supplied API key.

Only public channel and video data is requested. No scraping, no private data.
"""
from __future__ import annotations

import re
from datetime import date, datetime
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models
from ..config import settings

API = "https://www.googleapis.com/youtube/v3"


class YouTubeError(Exception):
    def __init__(self, detail: str, status_code: int = 400) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


def is_configured() -> bool:
    return bool(settings.youtube_api_key)


def _get(path: str, **params: Any) -> dict[str, Any]:
    params["key"] = settings.youtube_api_key
    try:
        response = httpx.get(f"{API}/{path}", params=params, timeout=20.0)
    except httpx.HTTPError as exc:
        raise YouTubeError(f"Could not reach YouTube: {exc}", status_code=502) from exc
    if response.status_code != 200:
        try:
            message = response.json().get("error", {}).get("message", response.text[:200])
        except ValueError:
            message = response.text[:200]
        raise YouTubeError(f"YouTube API error: {message}", status_code=502)
    return response.json()


def _resolve_channel(channel: models.YouTubeChannel) -> dict[str, Any]:
    url = channel.channel_url or ""
    match = re.search(r"youtube\.com/channel/(UC[\w-]+)", url)
    if match:
        payload = _get("channels", part="snippet,statistics,contentDetails", id=match.group(1))
    else:
        handle = channel.handle.strip()
        if not handle:
            h = re.search(r"youtube\.com/@([\w.-]+)", url)
            handle = f"@{h.group(1)}" if h else ""
        if handle:
            if not handle.startswith("@"):
                handle = "@" + handle
            payload = _get("channels", part="snippet,statistics,contentDetails", forHandle=handle)
        else:
            u = re.search(r"youtube\.com/user/([\w.-]+)", url)
            if not u:
                raise YouTubeError(
                    "Enter a handle (for example @yourchannel) or a channel URL with /channel/UC... to sync."
                )
            payload = _get("channels", part="snippet,statistics,contentDetails", forUsername=u.group(1))
    items = payload.get("items") or []
    if not items:
        raise YouTubeError("YouTube could not find that channel.", status_code=404)
    return items[0]


def sync_channel(db: Session, channel: models.YouTubeChannel) -> dict[str, Any]:
    if not is_configured():
        raise YouTubeError(
            "YouTube sync is not configured. Set YOUTUBE_API_KEY in backend/.env, or keep using manual entry."
        )
    item = _resolve_channel(channel)
    stats = item.get("statistics") or {}
    snippet = item.get("snippet") or {}
    channel.name = snippet.get("title") or channel.name
    channel.handle = channel.handle or (
        "@" + snippet["customUrl"] if snippet.get("customUrl") and not str(snippet["customUrl"]).startswith("@")
        else snippet.get("customUrl") or ""
    )
    channel.subscribers = int(stats.get("subscriberCount", channel.subscribers) or 0)
    channel.total_videos = int(stats.get("videoCount", channel.total_videos) or 0)
    channel.total_views = int(stats.get("viewCount", channel.total_views) or 0)
    channel.last_sync = datetime.utcnow()

    uploads = ((item.get("contentDetails") or {}).get("relatedPlaylists") or {}).get("uploads")
    added = updated = 0
    if uploads:
        playlist = _get("playlistItems", part="contentDetails", playlistId=uploads, maxResults=50)
        video_ids = [
            entry.get("contentDetails", {}).get("videoId")
            for entry in playlist.get("items", [])
            if entry.get("contentDetails", {}).get("videoId")
        ]
        if video_ids:
            videos = _get("videos", part="snippet,statistics", id=",".join(video_ids))
            # Only update records already owned by this tracked channel. A video
            # ID found under another channel must never be reassigned here.
            existing = {
                v.external_id: v
                for v in db.scalars(
                    select(models.YouTubeVideo).where(
                        models.YouTubeVideo.channel_id == channel.id,
                        models.YouTubeVideo.external_id.is_not(None),
                        models.YouTubeVideo.owner_id == channel.owner_id if channel.owner_id else models.YouTubeVideo.owner_id.is_(None),
                    )
                ).all()
            }
            other_channel_ids = {
                v.external_id
                for v in db.scalars(
                    select(models.YouTubeVideo).where(
                        models.YouTubeVideo.channel_id != channel.id,
                        models.YouTubeVideo.external_id.in_(video_ids),
                        models.YouTubeVideo.owner_id == channel.owner_id if channel.owner_id else models.YouTubeVideo.owner_id.is_(None),
                    )
                ).all()
            }
            for video in videos.get("items", []):
                vid = video.get("id")
                vstats = video.get("statistics") or {}
                vsnippet = video.get("snippet") or {}
                published = (vsnippet.get("publishedAt") or "")[:10]
                values = {
                    "channel_id": channel.id,
                    "title": (vsnippet.get("title") or "Untitled")[:300],
                    "url": f"https://www.youtube.com/watch?v={vid}",
                    "published_at": date.fromisoformat(published) if published else None,
                    "views": int(vstats.get("viewCount", 0) or 0),
                    "likes": int(vstats.get("likeCount", 0) or 0),
                    "comments": int(vstats.get("commentCount", 0) or 0),
                }
                if vid in other_channel_ids:
                    # Preserve the existing owner rather than moving the row.
                    continue
                row = existing.get(vid)
                if row is None:
                    db.add(models.YouTubeVideo(owner_id=channel.owner_id, external_id=vid, **values))
                    added += 1
                else:
                    for key, value in values.items():
                        setattr(row, key, value)
                    updated += 1
    db.commit()
    db.refresh(channel)
    return {
        "added": added,
        "updated": updated,
        "message": f"YouTube channel synced: {added} new videos, {updated} updated.",
        "channel": {
            "id": channel.id,
            "name": channel.name,
            "handle": channel.handle,
            "subscribers": channel.subscribers,
            "total_videos": channel.total_videos,
            "total_views": channel.total_views,
            "last_sync": channel.last_sync.isoformat() if channel.last_sync else None,
        },
    }
