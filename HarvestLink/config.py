"""Configuration defaults for local development."""

import os


class Config:
    """Base application configuration; override values in tests or deployments."""

    SECRET_KEY = os.environ.get("HARVESTLINK_SECRET_KEY") or (
        "local-development-only-secret-change-before-deploying"
        if os.environ.get("FLASK_DEBUG", "0") == "1"
        else None
    )
    DEBUG = os.environ.get("FLASK_DEBUG", "0") == "1"
    DATABASE = None  # The application factory places the SQLite file in instance/.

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
