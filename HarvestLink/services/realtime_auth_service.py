"""Short-lived Supabase JWTs scoped to the current Flask portal identity."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
import uuid

from flask import current_app

TOKEN_LIFETIME_SECONDS = 60 * 60


def _encode_segment(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def _encode_json(value: dict) -> str:
    return _encode_segment(json.dumps(value, separators=(",", ":")).encode("utf-8"))


def realtime_client_config(scope: str, **identity: int | str) -> dict | None:
    """Return browser-safe connection config and a narrowly scoped signed JWT."""
    url = current_app.config.get("SUPABASE_REALTIME_URL")
    publishable_key = current_app.config.get("SUPABASE_PUBLISHABLE_KEY")
    signing_secret = current_app.config.get("SUPABASE_JWT_SECRET")
    if not url or not publishable_key or not signing_secret:
        return None
    if scope not in {"farmer", "admin"}:
        return None

    now = int(time.time())
    app_metadata = {"harvestlink_scope": scope}
    for key in ("farmer_id", "admin_id", "centre_id"):
        if key in identity:
            app_metadata[key] = int(identity[key])
    if scope == "farmer" and identity.get("schedule_date") and identity.get("crop_name"):
        app_metadata["schedule_date"] = str(identity["schedule_date"])
        app_metadata["crop_name"] = str(identity["crop_name"])
    claims = {
        "iss": "supabase",
        "aud": "authenticated",
        "role": "authenticated",
        "sub": str(
            uuid.uuid5(
                uuid.NAMESPACE_URL,
                f"harvestlink:{scope}:{identity.get('farmer_id') or identity.get('admin_id')}",
            )
        ),
        "iat": now,
        "exp": now + TOKEN_LIFETIME_SECONDS,
        "app_metadata": app_metadata,
    }
    header = _encode_json({"alg": "HS256", "typ": "JWT"})
    payload = _encode_json(claims)
    signing_input = f"{header}.{payload}".encode("ascii")
    signature = hmac.new(signing_secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return {
        "url": url,
        "key": publishable_key,
        "token": f"{header}.{payload}.{_encode_segment(signature)}",
    }


def realtime_access_token(scope: str, **identity: int | str) -> str | None:
    """Return only a short-lived access token for in-page token renewal."""
    config = realtime_client_config(scope, **identity)
    return config["token"] if config else None
