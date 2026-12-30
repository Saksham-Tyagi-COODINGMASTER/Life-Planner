"""Private Supabase Storage operations for account-owned media.

The service-role key is server-only. Objects are stored under immutable
Supabase Auth user IDs and are never exposed through public bucket URLs.
"""
from __future__ import annotations

from urllib.parse import quote

import httpx
from fastapi import HTTPException

from .config import settings


def storage_ready() -> bool:
    return bool(settings.supabase_url and settings.supabase_service_role_key and settings.supabase_storage_bucket)


def _headers(content_type: str | None = None) -> dict[str, str]:
    if not storage_ready():
        raise HTTPException(
            status_code=503,
            detail="Private cloud media storage is not configured. Set the server-side Supabase Storage credentials.",
        )
    headers = {
        "apikey": settings.supabase_service_role_key,
        "Authorization": f"Bearer {settings.supabase_service_role_key}",
    }
    if content_type:
        headers["Content-Type"] = content_type
    return headers


def _object_url(object_path: str) -> str:
    bucket = quote(settings.supabase_storage_bucket, safe="")
    path = quote(object_path.lstrip("/"), safe="/")
    return f"{settings.supabase_url}/storage/v1/object/{bucket}/{path}"


async def upload_private_object(object_path: str, data: bytes, content_type: str) -> None:
    headers = _headers(content_type)
    headers["x-upsert"] = "false"
    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            response = await client.post(_object_url(object_path), content=data, headers=headers)
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="Private media storage could not be reached.") from exc
    if response.status_code not in (200, 201):
        # Do not expose storage response bodies, which may contain internal details.
        raise HTTPException(status_code=502, detail="Private media storage rejected the upload.")


async def download_private_object(object_path: str) -> bytes:
    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            response = await client.get(_object_url(object_path), headers=_headers())
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="Private media storage could not be reached.") from exc
    if response.status_code == 404:
        raise HTTPException(status_code=404, detail="Media file is missing from private storage.")
    if response.status_code != 200:
        raise HTTPException(status_code=502, detail="Private media storage could not return this file.")
    return response.content


async def delete_private_object(object_path: str) -> None:
    headers = _headers()
    # Supabase's object DELETE endpoint accepts the bucket and object path
    # separately; the bucket is encoded in the route and the path in JSON.
    bucket = quote(settings.supabase_storage_bucket, safe="")
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.request(
                "DELETE",
                f"{settings.supabase_url}/storage/v1/object/{bucket}",
                json={"prefixes": [object_path.lstrip("/") ]},
                headers=headers,
            )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="Private media storage could not be reached.") from exc
    if response.status_code not in (200, 204):
        raise HTTPException(status_code=502, detail="Private media storage could not delete this file.")

def upload_private_object_sync(object_path: str, data: bytes, content_type: str) -> None:
    headers = _headers(content_type)
    headers["x-upsert"] = "false"
    try:
        with httpx.Client(timeout=60.0) as client:
            response = client.post(_object_url(object_path), content=data, headers=headers)
    except httpx.HTTPError as exc:
        raise RuntimeError("Private media storage could not be reached.") from exc
    if response.status_code not in (200, 201):
        raise RuntimeError("Private media storage rejected the upload.")


def download_private_object_sync(object_path: str) -> bytes:
    try:
        with httpx.Client(timeout=60.0) as client:
            response = client.get(_object_url(object_path), headers=_headers())
    except httpx.HTTPError as exc:
        raise RuntimeError("Private media storage could not be reached.") from exc
    if response.status_code != 200:
        raise RuntimeError("Private media storage could not return this file.")
    return response.content


def delete_private_object_sync(object_path: str) -> None:
    headers = _headers()
    bucket = quote(settings.supabase_storage_bucket, safe="")
    try:
        with httpx.Client(timeout=30.0) as client:
            response = client.request(
                "DELETE",
                f"{settings.supabase_url}/storage/v1/object/{bucket}",
                json={"prefixes": [object_path.lstrip("/")]},
                headers=headers,
            )
    except httpx.HTTPError as exc:
        raise RuntimeError("Private media storage could not be reached.") from exc
    if response.status_code not in (200, 204):
        raise RuntimeError("Private media storage could not delete this file.")
