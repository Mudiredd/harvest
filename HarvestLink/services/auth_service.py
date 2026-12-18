"""Authentication helpers for farmer accounts and the local demo account."""

import hmac
from werkzeug.security import check_password_hash

from flask import current_app
from database.database import get_db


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


def authenticate_farmer(mobile: str, password: str) -> dict[str, str] | None:
	"""Authenticate a registered farmer, falling back to enabled demo auth."""
	farmer = authenticate_demo_farmer(mobile, password)
	if farmer is not None:
		return farmer

	row = get_db().execute(
		"SELECT id, name, phone, password_hash FROM farmers "
		"WHERE phone = ? AND active = 1",
		(mobile.strip(),),
	).fetchone()
	if row is None or not row["password_hash"]:
		return None
	try:
		password_matches = check_password_hash(row["password_hash"], password)
	except (ValueError, TypeError):
		return None
	if not password_matches:
		return None
	return {"id": str(row["id"]), "name": row["name"], "mobile": row["phone"]}
