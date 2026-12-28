"""Configuration defaults for local development."""

import os
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import load_dotenv


load_dotenv(Path(__file__).resolve().parent / ".env")


def _supabase_project_url() -> str | None:
    configured_url = (
        os.environ.get("HARVESTLINK_SUPABASE_URL")
        or os.environ.get("SUPABASE_URL")
    )
    if configured_url:
        return configured_url.rstrip("/")

    database_host = urlsplit(os.environ.get("SUPABASE_DATABASE_URL", "")).hostname or ""
    if database_host.startswith("db.") and database_host.endswith(".supabase.co"):
        project_ref = database_host.removeprefix("db.").removesuffix(".supabase.co")
        if project_ref:
            return f"https://{project_ref}.supabase.co"
    database_username = urlsplit(os.environ.get("SUPABASE_DATABASE_URL", "")).username or ""
    if database_username.startswith("postgres."):
        project_ref = database_username.removeprefix("postgres.")
        if project_ref and all(char.isalnum() or char == "-" for char in project_ref):
            return f"https://{project_ref}.supabase.co"
    return None


class Config:
    """Base application configuration; override values in tests or deployments."""

    SECRET_KEY = os.environ.get("HARVESTLINK_SECRET_KEY") or (
        "local-development-only-secret-change-before-deploying"
        if os.environ.get("FLASK_DEBUG", "0") == "1"
        else None
    )
    DEBUG = os.environ.get("FLASK_DEBUG", "0") == "1"
    # Business calendar dates (procurement schedules, queue) are India-local.
    TIMEZONE = os.environ.get("HARVESTLINK_TIMEZONE", "Asia/Kolkata")
    # Supabase PostgreSQL is the operational database. DATABASE remains an
    # explicit SQLite override for isolated tests and local recovery only.
    DATABASE_URL = os.environ.get("SUPABASE_DATABASE_URL")
    DATABASE = os.environ.get("HARVESTLINK_SQLITE_PATH")
    # Optional browser Realtime settings; the JWT signing secret stays server-side.
    SUPABASE_REALTIME_URL = _supabase_project_url()
    SUPABASE_PUBLISHABLE_KEY = (
        os.environ.get("HARVESTLINK_SUPABASE_PUBLISHABLE_KEY")
        or os.environ.get("SUPABASE_PUBLISHABLE_KEY")
        or os.environ.get("SUPABASE_ANON_KEY")
    )
    # Server-only: used to sign short-lived, scope-limited Realtime JWTs.
    SUPABASE_JWT_SECRET = (
        os.environ.get("HARVESTLINK_SUPABASE_JWT_SECRET")
        or os.environ.get("SUPABASE_JWT_SECRET")
    )
    # Legacy demo auth is opt-in and should only be used in explicit local testing.
    DEMO_AUTH_ENABLED = os.environ.get("HARVESTLINK_DEMO_AUTH", "0") == "1"
    DEMO_FARMER_MOBILE = os.environ.get("HARVESTLINK_DEMO_MOBILE", "9876543210")
    DEMO_FARMER_PASSWORD = os.environ.get(
        "HARVESTLINK_DEMO_PASSWORD", "TestFarmer123!"
    )
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = "Lax"
    SESSION_COOKIE_SECURE = os.environ.get("HARVESTLINK_COOKIE_SECURE", "0") == "1"
    PERMANENT_SESSION_LIFETIME = 60 * 60 * 8
    MAIL_SERVER = os.environ.get("HARVESTLINK_SMTP_HOST") or None
    MAIL_PORT = int(os.environ.get("HARVESTLINK_SMTP_PORT", "587"))
    MAIL_USERNAME = os.environ.get("HARVESTLINK_SMTP_USERNAME") or None
    MAIL_PASSWORD = os.environ.get("HARVESTLINK_SMTP_PASSWORD") or None
    MAIL_USE_TLS = os.environ.get("HARVESTLINK_SMTP_TLS", "1") == "1"
    MAIL_FROM = os.environ.get("HARVESTLINK_SMTP_FROM") or "noreply@harvestlink.local"
