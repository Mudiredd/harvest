"""Admin authentication and fail-closed centre membership resolution."""

from __future__ import annotations

from typing import Any

from werkzeug.security import check_password_hash


def authenticate_admin(db, identity: str, password: str) -> dict[str, Any] | None:
    """Return an active Admin with an unambiguous active centre assignment."""
    identity = identity.strip()
    if not identity or not password:
        return None

    row = db.execute(
        "SELECT id, email, name, password_hash, active, created_at "
        "FROM admin_users WHERE LOWER(email) = LOWER(?)",
        (identity,),
    ).fetchone()
    if row is None or row["active"] != 1 or not row["password_hash"]:
        return None

    try:
        if not check_password_hash(row["password_hash"], password):
            return None
    except (ValueError, TypeError):
        return None

    return resolve_admin_context(db, row["id"])


def resolve_admin_context(db, admin_id: int) -> dict[str, Any] | None:
    """Revalidate account, one-centre assignment and centre ownership.

    The current schema has no membership active/effective-history columns or
    uniqueness constraints for the approved one-to-one assignment. Therefore
    any ambiguous assignment fails closed until an approved schema migration
    can enforce those invariants durably.
    """
    rows = db.execute(
        "SELECT a.id AS admin_id, a.email, a.name, a.active AS admin_active, "
        "a.created_at AS admin_created_at, m.centre_id, m.role, "
        "c.code AS centre_code, c.name AS centre_name, c.is_active AS centre_active, "
        "c.verified_address AS centre_address, c.contact_phone AS centre_phone "
        "FROM admin_users AS a "
        "JOIN admin_centre_memberships AS m ON m.admin_id = a.id "
        "JOIN procurement_centres AS c ON c.id = m.centre_id "
        "WHERE a.id = ?",
        (admin_id,),
    ).fetchall()
    if len(rows) != 1:
        return None

    row = rows[0]
    if row["admin_active"] != 1 or row["centre_active"] != 1:
        return None

    active_admins = db.execute(
        "SELECT COUNT(DISTINCT m.admin_id) "
        "FROM admin_centre_memberships AS m "
        "JOIN admin_users AS a ON a.id = m.admin_id AND a.active = 1 "
        "JOIN procurement_centres AS c ON c.id = m.centre_id AND c.is_active = 1 "
        "WHERE m.centre_id = ?",
        (row["centre_id"],),
    ).fetchone()[0]
    if active_admins != 1:
        return None

    return dict(row)
