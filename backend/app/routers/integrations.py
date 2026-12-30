"""Optional integrations: coding platforms, Google Calendar and YouTube."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models
from ..cloud_auth import CloudUser, get_tenant_owner
from ..config import settings
from ..database import get_db
from ..services import (
    codeforces,
    google_calendar,
    leetcode,
    youtube_analytics,
    youtube_api,
    youtube_oauth,
)

router = APIRouter()


class CodeforcesSyncRequest(BaseModel):
    handle: str | None = None


class YouTubeTrackRequest(BaseModel):
    channel_ref: str


@router.post("/coding/sync/codeforces", tags=["Coding Progress"])
def sync_codeforces(
    payload: CodeforcesSyncRequest,
    db: Session = Depends(get_db),
    owner: CloudUser | None = Depends(get_tenant_owner),
):
    handle = payload.handle

    if not handle:
        profile = db.scalar(
            select(models.CodingProfile).where(
                models.CodingProfile.platform == "codeforces",
                models.CodingProfile.owner_id == owner.id if owner else models.CodingProfile.owner_id.is_(None),
            )
        )
        handle = profile.handle if profile else ""

    try:
        return codeforces.sync_codeforces(db, handle or "", owner.id if owner else None)
    except codeforces.IntegrationError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail=exc.detail,
        ) from exc


@router.post("/coding/sync/leetcode", tags=["Coding Progress"])
def sync_leetcode(
    payload: CodeforcesSyncRequest,
    db: Session = Depends(get_db),
    owner: CloudUser | None = Depends(get_tenant_owner),
):
    handle = payload.handle

    if not handle:
        profile = db.scalar(
            select(models.CodingProfile).where(
                models.CodingProfile.platform == "leetcode",
                models.CodingProfile.owner_id == owner.id if owner else models.CodingProfile.owner_id.is_(None),
            )
        )
        handle = profile.handle if profile else ""

    try:
        return leetcode.sync_leetcode(db, handle or "", owner.id if owner else None)
    except leetcode.LeetCodeError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail=exc.detail,
        ) from exc


# ---------------------------------------------------------
# Google Calendar
# ---------------------------------------------------------

@router.get("/integrations/google/status", tags=["Integrations"])
def google_status(db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    return google_calendar.status(db, owner.id if owner else None)


@router.get("/integrations/google/authorize", tags=["Integrations"])
def google_authorize(db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    try:
        url = google_calendar.authorize_url(db, owner.id if owner else None)
    except google_calendar.GoogleError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail=exc.detail,
        ) from exc

    return {"authorize_url": url}


@router.get("/integrations/google/callback", tags=["Integrations"])
def google_callback(
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    base = settings.public_url.rstrip("/")

    if error:
        return RedirectResponse(
            f"{base}/app/calendar?google=denied"
        )

    try:
        if not code or not state:
            raise google_calendar.GoogleError(
                "Google did not return an authorisation code."
            )

        owner_id = google_calendar.owner_for_state(db, state)
        if settings.cloud_auth_enabled and owner_id is None:
            raise google_calendar.GoogleError("Google authorisation state expired or was not found. Start again.")
        google_calendar.exchange_code(db, code, state, owner_id)

    except google_calendar.GoogleError:
        return RedirectResponse(
            f"{base}/app/calendar?google=error"
        )

    return RedirectResponse(
        f"{base}/app/calendar?google=connected"
    )


@router.post("/integrations/google/sync", tags=["Integrations"])
def google_sync(db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    try:
        return google_calendar.sync_events(db, owner.id if owner else None)
    except google_calendar.GoogleError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail=exc.detail,
        ) from exc


@router.post("/integrations/google/disconnect", tags=["Integrations"])
def google_disconnect(db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    google_calendar.disconnect(db, owner.id if owner else None)

    return {
        "message": (
            "Google Calendar disconnected and synced Google events were removed."
        )
    }


# ---------------------------------------------------------
# YouTube public API and OAuth
# ---------------------------------------------------------

@router.get("/integrations/youtube/status", tags=["Integrations"])
def youtube_status(db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    return {
        "configured": youtube_api.is_configured(),
        "setup_hint": (
            None
            if youtube_api.is_configured()
            else (
                "Set YOUTUBE_API_KEY in backend/.env to enable "
                "public channel and video sync."
            )
        ),
        "oauth": youtube_oauth.status(db, owner.id if owner else None),
    }


@router.get(
    "/integrations/youtube/authorize",
    tags=["YouTube Studio"],
)
def youtube_authorize(db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    try:
        url = youtube_oauth.authorize_url(db, owner.id if owner else None)
    except youtube_oauth.YouTubeOAuthError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail=exc.detail,
        ) from exc

    return {"authorize_url": url}


@router.get(
    "/integrations/youtube/callback",
    tags=["YouTube Studio"],
)
def youtube_callback(
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    base = settings.public_url.rstrip("/")

    if error:
        return RedirectResponse(
            f"{base}/app/youtube?youtube=denied"
        )

    try:
        if not code or not state:
            raise youtube_oauth.YouTubeOAuthError(
                "Google did not return an authorisation code."
            )

        owner_id = youtube_oauth.owner_for_state(db, state)
        if settings.cloud_auth_enabled and owner_id is None:
            raise youtube_oauth.YouTubeOAuthError("YouTube authorisation state expired or was not found. Start again.")
        youtube_oauth.exchange_code(db, code, state, owner_id)

    except youtube_oauth.YouTubeOAuthError:
        return RedirectResponse(
            f"{base}/app/youtube?youtube=error"
        )

    return RedirectResponse(
        f"{base}/app/youtube?youtube=connected"
    )


@router.post(
    "/integrations/youtube/disconnect",
    tags=["YouTube Studio"],
)
def youtube_disconnect(db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    youtube_oauth.disconnect(db, owner.id if owner else None)

    return {
        "message": "YouTube OAuth account disconnected."
    }


@router.post(
    "/youtube/channels/{channel_id}/sync",
    tags=["YouTube Studio"],
)
def youtube_sync(
    channel_id: int,
    db: Session = Depends(get_db),
    owner: CloudUser | None = Depends(get_tenant_owner),
):
    channel_query = select(models.YouTubeChannel).where(models.YouTubeChannel.id == channel_id)
    channel_query = channel_query.where(models.YouTubeChannel.owner_id == owner.id if owner else models.YouTubeChannel.owner_id.is_(None))
    channel = db.scalar(channel_query)

    if channel is None:
        raise HTTPException(
            status_code=404,
            detail="YouTube channel not found.",
        )

    try:
        return youtube_api.sync_channel(db, channel)
    except youtube_api.YouTubeError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail=exc.detail,
        ) from exc


# ---------------------------------------------------------
# YouTube channel tracking and private analytics
# ---------------------------------------------------------

@router.post("/youtube/channels/track", tags=["YouTube Studio"])
def youtube_track_channel(
    payload: YouTubeTrackRequest,
    db: Session = Depends(get_db),
    owner: CloudUser | None = Depends(get_tenant_owner),
):
    try:
        return youtube_analytics.track_channel(db, payload.channel_ref, owner.id if owner else None)
    except youtube_analytics.YouTubeAnalyticsError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except youtube_oauth.YouTubeOAuthError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.get("/youtube/channels/{channel_id}/analytics", tags=["YouTube Studio"])
def youtube_channel_analytics(
    channel_id: int,
    days: int = Query(default=28, ge=1, le=365),
    db: Session = Depends(get_db),
    owner: CloudUser | None = Depends(get_tenant_owner),
):
    channel_query = select(models.YouTubeChannel).where(models.YouTubeChannel.id == channel_id)
    channel_query = channel_query.where(models.YouTubeChannel.owner_id == owner.id if owner else models.YouTubeChannel.owner_id.is_(None))
    channel = db.scalar(channel_query)
    if channel is None:
        raise HTTPException(status_code=404, detail="YouTube channel not found.")
    try:
        return youtube_analytics.tracked_channel_analytics(db, channel, days, owner.id if owner else None)
    except youtube_analytics.YouTubeAnalyticsError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except youtube_oauth.YouTubeOAuthError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


def _all_channel_analytics(db: Session, days: int, owner_id: str | None = None) -> tuple[list[dict], list[dict]]:
    channel_query = select(models.YouTubeChannel).where(
        models.YouTubeChannel.owner_id == owner_id if owner_id else models.YouTubeChannel.owner_id.is_(None)
    ).order_by(models.YouTubeChannel.name)
    channels = db.scalars(channel_query).all()
    results: list[dict] = []
    errors: list[dict] = []
    for channel in channels:
        try:
            results.append(youtube_analytics.tracked_channel_analytics(db, channel, days, owner_id))
        except (youtube_analytics.YouTubeAnalyticsError, youtube_oauth.YouTubeOAuthError) as exc:
            errors.append({"channel_id": channel.id, "channel_name": channel.name, "error": exc.detail})
    return results, errors


@router.get("/youtube/analytics/overview", tags=["YouTube Studio"])
def youtube_all_channels_analytics(
    days: int = Query(default=28, ge=1, le=365),
    db: Session = Depends(get_db),
    owner: CloudUser | None = Depends(get_tenant_owner),
):
    owner_id = owner.id if owner else None
    channels = db.scalars(select(models.YouTubeChannel).where(
        models.YouTubeChannel.owner_id == owner_id if owner_id else models.YouTubeChannel.owner_id.is_(None)
    )).all()
    results, errors = _all_channel_analytics(db, days, owner_id)
    keys = (
        "views", "watch_minutes", "watch_hours", "subscribers_gained",
        "subscribers_lost", "net_subscribers", "likes", "comments", "shares",
    )
    totals = {key: sum(float(item["overview"].get(key, 0) or 0) for item in results) for key in keys}
    for key in ("views", "subscribers_gained", "subscribers_lost", "net_subscribers", "likes", "comments", "shares"):
        totals[key] = int(totals[key])
    totals["watch_minutes"] = round(totals["watch_minutes"], 2)
    totals["watch_hours"] = round(totals["watch_hours"], 2)
    return {
        "period_days": days,
        "tracked_channels": len(channels),
        "successful_channels": len(results),
        "failed_channels": len(errors),
        "totals": totals,
        "channels": results,
        "errors": errors,
    }


@router.get("/youtube/analytics/compare", tags=["YouTube Studio"])
def youtube_compare_channels(
    days: int = Query(default=28, ge=1, le=365),
    db: Session = Depends(get_db),
    owner: CloudUser | None = Depends(get_tenant_owner),
):
    results, errors = _all_channel_analytics(db, days, owner.id if owner else None)
    comparison = [
        {
            "channel_id": item["channel_id"],
            "channel_name": item["channel_name"],
            "overview": item["overview"],
        }
        for item in results
    ]
    comparison.sort(key=lambda item: item["overview"].get("views", 0), reverse=True)
    return {"period_days": days, "channels": comparison, "errors": errors}


@router.post("/youtube/channels/sync-all", tags=["YouTube Studio"])
def youtube_sync_all(db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
    channels = db.scalars(select(models.YouTubeChannel).where(
        models.YouTubeChannel.owner_id == owner.id if owner else models.YouTubeChannel.owner_id.is_(None)
    ).order_by(models.YouTubeChannel.name)).all()
    results = []
    errors = []
    for channel in channels:
        try:
            results.append(youtube_api.sync_channel(db, channel))
        except youtube_api.YouTubeError as exc:
            errors.append({"channel_id": channel.id, "channel_name": channel.name, "error": exc.detail})
    return {"tracked_channels": len(channels), "successful_channels": len(results), "failed_channels": len(errors), "results": results, "errors": errors}
