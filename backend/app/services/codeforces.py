"""Codeforces public API sync. Never fabricates data: failures are reported as errors."""
from __future__ import annotations

from collections import Counter
from datetime import date, datetime
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models

CF_API = "https://codeforces.com/api/"


class IntegrationError(Exception):
    def __init__(self, detail: str, status_code: int = 502) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


def _cf_get(method: str, **params: Any) -> Any:
    try:
        response = httpx.get(
            f"{CF_API}{method}",
            params=params,
            timeout=20.0,
            headers={"User-Agent": "LifetimePlanner/1.0"},
        )
    except httpx.HTTPError as exc:
        raise IntegrationError(f"Could not reach Codeforces: {exc}. Check your internet connection.") from exc
    try:
        payload = response.json()
    except ValueError as exc:
        raise IntegrationError(
            f"Codeforces returned an unreadable response (HTTP {response.status_code})."
        ) from exc
    if payload.get("status") != "OK":
        comment = payload.get("comment") or f"HTTP {response.status_code}"
        raise IntegrationError(f"Codeforces rejected the request: {comment}")
    return payload.get("result")


def difficulty_bucket(rating: int | None) -> str:
    """Documented heuristic because Codeforces does not publish difficulty labels."""
    if rating is None:
        return "Medium"
    if rating < 1200:
        return "Easy"
    if rating < 1900:
        return "Medium"
    return "Hard"


def sync_codeforces(db: Session, handle: str, owner_id: str | None = None) -> dict[str, Any]:
    handle = handle.strip()
    if not handle:
        raise IntegrationError("Enter a Codeforces handle first.", status_code=400)

    info = _cf_get("user.info", handles=handle)
    if not info:
        raise IntegrationError(f"Codeforces handle '{handle}' was not found.", status_code=404)
    user = info[0]

    rating_changes = _cf_get("user.rating", handle=handle) or []
    submissions = _cf_get("user.status", handle=handle, **{"from": 1, "count": 10000}) or []

    profile = db.scalar(select(models.CodingProfile).where(models.CodingProfile.platform == "codeforces", models.CodingProfile.owner_id == owner_id if owner_id else models.CodingProfile.owner_id.is_(None)))
    if profile is None:
        profile = models.CodingProfile(platform="codeforces", handle=handle, owner_id=owner_id)
        db.add(profile)

    existing_problem_ids = {
        row
        for row in db.scalars(
            select(models.CodingProblem.external_id).where(models.CodingProblem.external_id.is_not(None), models.CodingProblem.owner_id == owner_id if owner_id else models.CodingProblem.owner_id.is_(None))
        ).all()
    }
    existing_contest_ids = {
        row
        for row in db.scalars(
            select(models.CodingContest.external_id).where(models.CodingContest.external_id.is_not(None), models.CodingContest.owner_id == owner_id if owner_id else models.CodingContest.owner_id.is_(None))
        ).all()
    }

    solved: dict[str, dict[str, Any]] = {}
    for sub in sorted(submissions, key=lambda s: s.get("creationTimeSeconds", 0)):
        if sub.get("verdict") != "OK":
            continue
        problem = sub.get("problem") or {}
        contest_id = problem.get("contestId")
        index = problem.get("index")
        if contest_id is None or not index:
            continue
        key = f"cf-{contest_id}-{index}"
        if key in solved:
            continue
        solved[key] = {
            "contest_id": contest_id,
            "index": index,
            "name": problem.get("name") or f"Problem {index}",
            "rating": problem.get("rating"),
            "tags": problem.get("tags") or [],
            "solved_at": sub.get("creationTimeSeconds", 0),
        }

    added_problems = 0
    for key, item in solved.items():
        if key in existing_problem_ids:
            continue
        tags = item["tags"]
        db.add(
            models.CodingProblem(
                owner_id=owner_id,
                platform="Codeforces",
                title=item["name"],
                difficulty=difficulty_bucket(item["rating"]),
                topic=(tags[0].title() if tags else "General"),
                status="solved",
                link=f"https://codeforces.com/problemset/problem/{item['contest_id']}/{item['index']}",
                date_solved=datetime.utcfromtimestamp(item["solved_at"]).date() if item["solved_at"] else None,
                notes=f"Synced from Codeforces. Problem rating: {item['rating'] or 'unrated'}.",
                external_id=key,
            )
        )
        added_problems += 1

    added_contests = 0
    for contest in rating_changes:
        contest_id = contest.get("contestId")
        if contest_id is None:
            continue
        key = f"cf-contest-{contest_id}"
        if key in existing_contest_ids:
            continue
        ts = contest.get("ratingUpdateTimeSeconds")
        db.add(
            models.CodingContest(
                owner_id=owner_id,
                platform="Codeforces",
                name=contest.get("contestName") or f"Contest {contest_id}",
                date=datetime.utcfromtimestamp(ts) if ts else None,
                rank=contest.get("rank"),
                rating_change=(contest.get("newRating", 0) - contest.get("oldRating", 0)),
                link=f"https://codeforces.com/contest/{contest_id}/standings",
                notes=f"Rating {contest.get('oldRating')} → {contest.get('newRating')}",
                external_id=key,
            )
        )
        added_contests += 1

    stats = {
        "handle": user.get("handle", handle),
        "rating": user.get("rating"),
        "max_rating": user.get("maxRating"),
        "rank": user.get("rank"),
        "max_rank": user.get("maxRank"),
        "contribution": user.get("contribution"),
        "friend_count": user.get("friendCount"),
        "problems_synced": len(solved),
        "contests_synced": len(rating_changes),
        "rating_history": [
            {"t": c.get("ratingUpdateTimeSeconds"), "name": c.get("contestName"), "rank": c.get("rank"),
             "old": c.get("oldRating"), "rating": c.get("newRating")}
            for c in rating_changes
        ],
        "daily_submissions": dict(Counter(
            datetime.utcfromtimestamp(s["creationTimeSeconds"]).date().isoformat()
            for s in submissions if s.get("creationTimeSeconds")
        )),
        "recent_submissions": [
            {"name": (s.get("problem") or {}).get("name"), "verdict": s.get("verdict"), "t": s.get("creationTimeSeconds"),
             "contest_id": (s.get("problem") or {}).get("contestId"), "index": (s.get("problem") or {}).get("index")}
            for s in sorted(submissions, key=lambda s: s.get("creationTimeSeconds", 0), reverse=True)[:8]
        ],
    }
    profile.handle = handle
    profile.last_sync = datetime.utcnow()
    profile.stats = stats
    if not profile.note:
        profile.note = "Synced from the public Codeforces API."
    db.commit()
    db.refresh(profile)

    return {
        "profile": {
            "id": profile.id,
            "platform": profile.platform,
            "handle": profile.handle,
            "auto_sync": profile.auto_sync,
            "last_sync": profile.last_sync.isoformat() if profile.last_sync else None,
            "stats": profile.stats,
            "note": profile.note,
        },
        "added_problems": added_problems,
        "added_contests": added_contests,
        "problems_seen": len(solved),
        "contests_seen": len(rating_changes),
        "message": (
            f"Synced {user.get('handle', handle)} from Codeforces: "
            f"{added_problems} new solved problems, {added_contests} new contests."
        ),
    }
