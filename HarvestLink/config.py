"""Configuration defaults for local development."""

import os


class Config:
    """Base application configuration; override values in tests or deployments."""

    SECRET_KEY = os.environ.get("HARVESTLINK_SECRET_KEY", "dev-only-change-me")
    DEBUG = os.environ.get("FLASK_DEBUG", "0") == "1"
    DATABASE = None  # The application factory places the SQLite file in instance/.

    # Local-only demo login for UI testing. Disable with HARVESTLINK_DEMO_AUTH=0
    # before deploying; this account is not a real registered farmer.
    DEMO_AUTH_ENABLED = os.environ.get("HARVESTLINK_DEMO_AUTH", "1") == "1"
    DEMO_FARMER_MOBILE = os.environ.get("HARVESTLINK_DEMO_MOBILE", "9876543210")
    DEMO_FARMER_PASSWORD = os.environ.get(
        "HARVESTLINK_DEMO_PASSWORD", "TestFarmer123!"
    )
