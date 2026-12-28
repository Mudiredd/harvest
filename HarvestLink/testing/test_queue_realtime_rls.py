"""Opt-in PostgreSQL integration tests for queue Realtime row policies."""

import os
import json

import pytest
from flask import Flask

from database.supabase_database import get_supabase_connection
from services.realtime_auth_service import realtime_access_token


pytestmark = pytest.mark.skipif(
    os.environ.get("HARVESTLINK_TEST_REALTIME_RLS") != "1",
    reason="Set HARVESTLINK_TEST_REALTIME_RLS=1 to run against the configured Supabase project.",
)


def _visible_queue_rows(connection, claims):
    with connection.cursor() as cursor:
        cursor.execute("SET LOCAL ROLE authenticated")
        cursor.execute("SELECT set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
        cursor.execute("SELECT id, booking_id, centre_id FROM public.queue_entries ORDER BY id")
        rows = cursor.fetchall()
        cursor.execute("RESET ROLE")
        return rows


def test_authenticated_queue_role_is_read_only():
    with get_supabase_connection() as connection:
        connection.execute("SET TRANSACTION READ ONLY")
        with connection.cursor() as cursor:
            cursor.execute("SELECT has_table_privilege('authenticated', 'public.queue_entries', 'SELECT')")
            assert cursor.fetchone()[0] is True
            cursor.execute("SELECT has_table_privilege('authenticated', 'public.queue_entries', 'UPDATE')")
            assert cursor.fetchone()[0] is False
            cursor.execute("SELECT has_table_privilege('anon', 'public.queue_entries', 'SELECT')")
            assert cursor.fetchone()[0] is False
        connection.rollback()


def _claims_for(scope, **identity):
    app = Flask(__name__)
    app.config.update(
        SUPABASE_REALTIME_URL="https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY="sb_publishable_test",
        SUPABASE_JWT_SECRET="test-signing-secret",
    )
    with app.app_context():
        token = realtime_access_token(scope, **identity)
    import base64

    payload = token.split(".")[1]
    return json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))


def test_farmer_claim_only_sees_owned_queue_rows():
    with get_supabase_connection() as connection:
        connection.execute("SET TRANSACTION READ ONLY")
        rows = _visible_queue_rows(connection, _claims_for("farmer", farmer_id=2))
        with connection.cursor() as cursor:
            cursor.execute("SELECT id FROM public.procurement_bookings WHERE farmer_id=2")
            owned_booking_ids = {row[0] for row in cursor.fetchall()}
        assert all(row[1] in owned_booking_ids for row in rows)
        connection.rollback()


def test_admin_claim_only_sees_assigned_centre_rows():
    with get_supabase_connection() as connection:
        connection.execute("SET TRANSACTION READ ONLY")
        claims = _claims_for("admin", admin_id=1, centre_id=1)
        rows = _visible_queue_rows(connection, claims)
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT count(*) FROM public.admin_centre_memberships m "
                "JOIN public.admin_users a ON a.id=m.admin_id "
                "JOIN public.procurement_centres c ON c.id=m.centre_id "
                "WHERE m.admin_id=1 AND m.centre_id=1 AND a.active=1 AND c.is_active=1"
            )
            assigned = cursor.fetchone()[0] == 1
        if assigned:
            assert all(row[2] == 1 for row in rows)
        else:
            assert rows == []
        connection.rollback()


def test_malformed_claims_fail_closed():
    with get_supabase_connection() as connection:
        connection.execute("SET TRANSACTION READ ONLY")
        rows = _visible_queue_rows(
            connection,
            {"role": "authenticated", "aud": "authenticated", "app_metadata": {"harvestlink_scope": "farmer", "farmer_id": "invalid"}},
        )
        assert rows == []
        connection.rollback()