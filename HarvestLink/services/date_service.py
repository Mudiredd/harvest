"""Helpers for calendar dates that must follow the configured application timezone."""

from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

from flask import current_app, has_app_context


def application_today(*, now: datetime | None = None):
    """Return today's date in the configured timezone (Asia/Kolkata by default).

    ``now`` is injectable for deterministic tests; production callers leave it unset.
    """
    timezone_name = (
        current_app.config.get("TIMEZONE", "Asia/Kolkata")
        if has_app_context()
        else "Asia/Kolkata"
    )
    current = now or datetime.now(timezone.utc)
    if current.tzinfo is None:
        current = current.replace(tzinfo=timezone.utc)
    return current.astimezone(ZoneInfo(timezone_name)).date()


def procurement_date_is_today(procurement_date, requested_queue_date: str, *, now: datetime | None = None) -> bool:
    """Compare a PostgreSQL DATE/ISO date-only value with the business-local day."""
    try:
        requested = date.fromisoformat(requested_queue_date)
    except (TypeError, ValueError):
        return False
    if isinstance(procurement_date, datetime):
        return False
    if isinstance(procurement_date, date):
        scheduled = procurement_date
    elif isinstance(procurement_date, str):
        try:
            scheduled = date.fromisoformat(procurement_date)
        except ValueError:
            return False
    else:
        return False
    today = application_today(now=now)
    return scheduled == requested == today
