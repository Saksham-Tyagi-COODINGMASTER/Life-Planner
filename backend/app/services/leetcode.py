"""Public LeetCode profile sync. Uses public GraphQL fields only; no login or cookies."""
from __future__ import annotations

import json
from datetime import datetime
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models

LEETCODE_GRAPHQL = "https://leetcode.com/graphql"


class LeetCodeError(Exception):
    def __init__(self, detail: str, status_code: int = 502) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


QUERY = """query userProfile($username: String!) {
  matchedUser(username: $username) {
    username
    submitStats: submitStatsGlobal {
      acSubmissionNum { difficulty count }
    }
  }
  recentAcSubmissionList(username: $username) {
    title titleSlug timestamp statusDisplay
  }
}"""


# Optional analytics, fetched separately so a failure never blocks the core sync.
EXTRA_QUERIES = {
    "submissions": """query s($username: String!) { matchedUser(username: $username) {
      submitStatsGlobal { acSubmissionNum { difficulty submissions } totalSubmissionNum { difficulty submissions } } } }""",
    "calendar": """query c($username: String!) { matchedUser(username: $username) {
      userCalendar { submissionCalendar } } }""",
    "contest": """query r($username: String!) {
      userContestRanking(username: $username) { attendedContestsCount rating globalRanking topPercentage }
      userContestRankingHistory(username: $username) { attended rating ranking problemsSolved contest { title startTime } } }""",
}


def _extra_stats(handle: str) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for name, query in EXTRA_QUERIES.items():
        try:
            response = httpx.post(
                LEETCODE_GRAPHQL,
                json={"query": query, "variables": {"username": handle}},
                headers={"Content-Type": "application/json", "Referer": f"https://leetcode.com/u/{handle}/", "User-Agent": "LifetimePlanner/1.1"},
                timeout=20.0,
            )
            response.raise_for_status()
            data = response.json().get("data") or {}
            user = data.get("matchedUser") or {}
            if name == "submissions":
                totals = user.get("submitStatsGlobal") or {}
                ac, total = (
                    next((row["submissions"] for row in totals.get(key) or [] if row.get("difficulty") == "All"), 0)
                    for key in ("acSubmissionNum", "totalSubmissionNum")
                )
                if total:
                    out["acceptance_rate"] = round(100 * ac / total, 1)
            elif name == "calendar":
                raw = (user.get("userCalendar") or {}).get("submissionCalendar")
                if raw is not None:
                    out["daily_submissions"] = {
                        datetime.utcfromtimestamp(int(ts)).date().isoformat(): int(count)
                        for ts, count in json.loads(raw).items()
                    }
            else:
                ranking = data.get("userContestRanking")
                if ranking:
                    out["contest_rating"] = round(ranking["rating"])
                    out["contest_ranking"] = ranking.get("globalRanking")
                    out["contests_attended"] = ranking.get("attendedContestsCount")
                    out["top_percentage"] = ranking.get("topPercentage")
                    out["rating_history"] = [
                        {"t": row["contest"]["startTime"], "name": row["contest"]["title"], "rating": round(row["rating"]),
                         "rank": row.get("ranking"), "solved": row.get("problemsSolved")}
                        for row in data.get("userContestRankingHistory") or []
                        if row.get("attended")
                    ]
        except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
            continue
    return out


def sync_leetcode(db: Session, handle: str, owner_id: str | None = None) -> dict[str, Any]:
    handle = handle.strip().lstrip("@")
    if not handle or len(handle) > 100 or any(ch.isspace() for ch in handle):
        raise LeetCodeError("Enter a valid LeetCode username.", 400)
    try:
        response = httpx.post(
            LEETCODE_GRAPHQL,
            json={"query": QUERY, "variables": {"username": handle}},
            headers={"Content-Type": "application/json", "Referer": f"https://leetcode.com/u/{handle}/", "User-Agent": "LifetimePlanner/1.1"},
            timeout=20.0,
        )
        response.raise_for_status()
        payload = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise LeetCodeError("Could not retrieve public LeetCode data. Try again later.") from exc
    if payload.get("errors"):
        raise LeetCodeError("LeetCode could not provide this public profile. Check the username and try again.", 404)
    data = payload.get("data") or {}
    user = data.get("matchedUser")
    if not user:
        raise LeetCodeError(f"LeetCode profile '{handle}' was not found or is not publicly available.", 404)

    counts = {str(row.get("difficulty", "")): int(row.get("count", 0)) for row in ((user.get("submitStats") or {}).get("acSubmissionNum") or [])}
    stats = {
        "username": user.get("username", handle),
        "total_solved": counts.get("All", 0),
        "easy_solved": counts.get("Easy", 0),
        "medium_solved": counts.get("Medium", 0),
        "hard_solved": counts.get("Hard", 0),
        "recent_submissions_available": True,
        "recent_submissions_limit": 20,
    }

    profile = db.scalar(select(models.CodingProfile).where(models.CodingProfile.platform == "leetcode", models.CodingProfile.owner_id == owner_id if owner_id else models.CodingProfile.owner_id.is_(None)))
    if profile is None:
        profile = models.CodingProfile(platform="leetcode", handle=handle, owner_id=owner_id)
        db.add(profile)

    recent = data.get("recentAcSubmissionList") or []
    stats["recent_submissions"] = [
        {
            "title": item.get("title") or "Untitled problem",
            "title_slug": item.get("titleSlug") or "",
            "timestamp": item.get("timestamp") or "",
        }
        for item in recent[:20]
        if item.get("titleSlug")
    ]

    stats.update(_extra_stats(handle))

    profile.handle = handle
    profile.auto_sync = True
    profile.last_sync = datetime.utcnow()
    profile.stats = stats
    profile.note = "Synced from public LeetCode profile data. Recent accepted submissions are limited to the public recent-submissions list."
    db.commit()
    db.refresh(profile)
    return {"message": f"LeetCode profile synced: {stats['total_solved']} total solved. Recent submissions refreshed.", "profile": {"id": profile.id, "platform": profile.platform, "handle": profile.handle, "auto_sync": profile.auto_sync, "last_sync": profile.last_sync.isoformat() if profile.last_sync else None, "stats": profile.stats, "note": profile.note}}
