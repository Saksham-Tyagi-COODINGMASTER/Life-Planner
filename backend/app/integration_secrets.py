"""Server-side encryption for per-account third-party OAuth credentials."""
from __future__ import annotations

import json
from typing import Any

from cryptography.fernet import Fernet, InvalidToken

from .config import settings


class IntegrationSecretError(RuntimeError):
    pass


def cloud_secret_storage_ready() -> bool:
    return bool(settings.integration_encryption_key)


def encrypt_cloud_tokens(value: dict[str, Any]) -> dict[str, str]:
    key = settings.integration_encryption_key
    if not key:
        raise IntegrationSecretError("Set LP_INTEGRATION_ENCRYPTION_KEY on the API host before connecting cloud integrations.")
    try:
        encrypted = Fernet(key.encode("ascii")).encrypt(
            json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        )
    except (ValueError, UnicodeEncodeError) as exc:
        raise IntegrationSecretError("LP_INTEGRATION_ENCRYPTION_KEY must be a valid Fernet key.") from exc
    return {"_encrypted_tokens": encrypted.decode("ascii")}


def decrypt_cloud_tokens(value: Any) -> dict[str, Any] | None:
    if not isinstance(value, dict) or not isinstance(value.get("_encrypted_tokens"), str):
        return None
    key = settings.integration_encryption_key
    if not key:
        return None
    try:
        payload = Fernet(key.encode("ascii")).decrypt(value["_encrypted_tokens"].encode("ascii"))
        decoded = json.loads(payload)
    except (ValueError, UnicodeEncodeError, InvalidToken, json.JSONDecodeError):
        return None
    return decoded if isinstance(decoded, dict) else None
