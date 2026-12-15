"""Development-only authentication helpers for the HarvestLink demo account."""

import hmac

from flask import current_app


def authenticate_demo_farmer(mobile: str, password: str) -> dict[str, str] | None:
	"""Validate the configured local demo account, if demo auth is enabled.

	This is intentionally not a production authentication system and does not
	create or read farmer records in SQLite.
	"""
	if not current_app.config.get("DEMO_AUTH_ENABLED", False):
		return None

	expected_mobile = str(current_app.config["DEMO_FARMER_MOBILE"])
	expected_password = str(current_app.config["DEMO_FARMER_PASSWORD"])
	if hmac.compare_digest(mobile.strip(), expected_mobile) and hmac.compare_digest(
		password, expected_password
	):
		return {"id": "demo-farmer", "name": "Test Farmer", "mobile": expected_mobile}
	return None
