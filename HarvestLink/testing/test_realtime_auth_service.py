import base64
import json
import uuid
import hmac
import hashlib
import importlib

from flask import Flask

from services.realtime_auth_service import realtime_access_token, realtime_client_config


def test_config_derives_project_url_and_accepts_publishable_aliases(monkeypatch):
    import config as config_module

    monkeypatch.setenv(
        "SUPABASE_DATABASE_URL",
        "postgresql://db-user:ignored@db.glroyjwizinuhqoxbcov.supabase.co:5432/postgres",
    )
    monkeypatch.delenv("HARVESTLINK_SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test")
    monkeypatch.setenv("SUPABASE_JWT_SECRET", "private-test-secret")
    monkeypatch.delenv("HARVESTLINK_SUPABASE_PUBLISHABLE_KEY", raising=False)
    monkeypatch.delenv("HARVESTLINK_SUPABASE_JWT_SECRET", raising=False)

    reloaded = importlib.reload(config_module)
    assert reloaded.Config.SUPABASE_REALTIME_URL == "https://glroyjwizinuhqoxbcov.supabase.co"
    assert reloaded.Config.SUPABASE_PUBLISHABLE_KEY == "sb_publishable_test"
    assert reloaded.Config.SUPABASE_JWT_SECRET == "private-test-secret"


def test_config_derives_project_url_from_supavisor_username(monkeypatch):
    import config as config_module

    monkeypatch.setenv(
        "SUPABASE_DATABASE_URL",
        "postgresql://postgres.glroyjwizinuhqoxbcov:ignored@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres",
    )
    monkeypatch.delenv("HARVESTLINK_SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    reloaded = importlib.reload(config_module)
    assert reloaded.Config.SUPABASE_REALTIME_URL == "https://glroyjwizinuhqoxbcov.supabase.co"


def _decode_segment(segment: str) -> dict:
    padded = segment + "=" * (-len(segment) % 4)
    return json.loads(base64.urlsafe_b64decode(padded))


def test_farmer_token_is_short_lived_and_scoped_to_owner():
    app = Flask(__name__)
    app.config.update(
        SUPABASE_REALTIME_URL="https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY="sb_publishable_test",
        SUPABASE_JWT_SECRET="test-signing-secret",
    )
    with app.app_context():
        config = realtime_client_config("farmer", farmer_id=17)

    assert config is not None
    assert config["url"] == "https://project.supabase.co"
    assert config["key"] == "sb_publishable_test"
    header, payload, signature = config["token"].split(".")
    claims = _decode_segment(payload)
    assert _decode_segment(header)["alg"] == "HS256"
    assert signature
    assert claims["role"] == "authenticated"
    assert claims["aud"] == "authenticated"
    assert claims["sub"] == str(uuid.uuid5(uuid.NAMESPACE_URL, "harvestlink:farmer:17"))
    assert claims["sub"] != str(claims["app_metadata"]["farmer_id"])
    assert claims["app_metadata"] == {"harvestlink_scope": "farmer", "farmer_id": 17}
    assert 0 < claims["exp"] - claims["iat"] <= 3600
    assert claims["exp"] > claims["iat"]


def test_admin_token_contains_only_admin_and_centre_scope():
    app = Flask(__name__)
    app.config.update(
        SUPABASE_REALTIME_URL="https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY="sb_publishable_test",
        SUPABASE_JWT_SECRET="test-signing-secret",
    )
    with app.app_context():
        token = realtime_access_token("admin", admin_id=6, centre_id=4)

    assert token is not None
    claims = _decode_segment(token.split(".")[1])
    assert claims["sub"] == str(uuid.uuid5(uuid.NAMESPACE_URL, "harvestlink:admin:6"))
    assert claims["app_metadata"] == {
        "harvestlink_scope": "admin",
        "admin_id": 6,
        "centre_id": 4,
    }


def test_missing_realtime_config_disables_browser_credentials():
    app = Flask(__name__)
    with app.app_context():
        assert realtime_client_config("farmer", farmer_id=17) is None
        assert realtime_access_token("admin", admin_id=6, centre_id=4) is None


def test_unknown_scope_is_rejected():
    app = Flask(__name__)
    app.config.update(
        SUPABASE_REALTIME_URL="https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY="sb_publishable_test",
        SUPABASE_JWT_SECRET="test-signing-secret",
    )
    with app.app_context():
        assert realtime_client_config("service_role", admin_id=6) is None


def test_token_signature_matches_hs256_secret():
    app = Flask(__name__)
    app.config.update(
        SUPABASE_REALTIME_URL="https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY="sb_publishable_test",
        SUPABASE_JWT_SECRET="test-signing-secret",
    )
    with app.app_context():
        token = realtime_access_token("farmer", farmer_id=17)

    header, payload, signature = token.split(".")
    signing_input = f"{header}.{payload}".encode("ascii")
    expected = hmac.new(b"test-signing-secret", signing_input, hashlib.sha256).digest()
    padded = signature + "=" * (-len(signature) % 4)
    assert base64.urlsafe_b64decode(padded) == expected