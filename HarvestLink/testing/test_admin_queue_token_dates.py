from datetime import date, datetime, timezone

from flask import Flask

import routes.admin_routes as admin_routes
import services.date_service as date_service
from services.date_service import procurement_date_is_today


class Result:
    def __init__(self, row=None, rows=None, rowcount=1):
        self.rows = rows if rows is not None else ([row] if row is not None else [])
        self.rowcount = rowcount

    def fetchone(self):
        return self.rows[0] if self.rows else None

    def fetchall(self):
        return self.rows


class QueueScanDB:
    def __init__(self, procurement_date):
        self.procurement_date = procurement_date
        self.committed = False
        self.rolled_back = False
        self.queue_audits = []

    def execute(self, query, parameters=()):
        normalized = " ".join(query.split())
        if "FROM digital_tokens t" in normalized and "FOR UPDATE OF t,b,slot" in normalized:
            assert "slot.centre_id=?" in normalized
            return Result(rows=[{
                "token_id": 12,
                "token_number": "HL-BKG-6384AADFB3",
                "token_status": "Active",
                "verified_at": None,
                "booking_id": 27,
                "public_ref": "BK-27",
                "farmer_id": 7,
                "booking_request_status": "Approved",
                "approved_quantity_kg": 1000,
                "crop_name": "Paddy",
                "quantity_unit": "Quintal",
                "schedule_id": 3,
                "centre_id": 4,
                "procurement_date": self.procurement_date,
                "farmer_name": "Test Farmer",
                "centre_name": "Centre A",
            }])
        if normalized.startswith("SELECT id FROM queue_entries WHERE booking_id=?"):
            return Result()
        if normalized.startswith("SELECT COALESCE(MAX(current_position)"):
            return Result(rows=[(0,)])
        if normalized.startswith("SELECT COALESCE(MAX(stable_sequence)"):
            return Result(rows=[(0,)])
        if normalized.startswith("UPDATE digital_tokens SET token_status='Verified'"):
            return Result(rowcount=1)
        if normalized.startswith("INSERT INTO queue_entries"):
            return Result(row={"id": 88})
        if normalized.startswith("INSERT INTO queue_action_history"):
            self.queue_audits.append((normalized, parameters))
            return Result()
        if normalized.startswith("SELECT q.id,q.booking_id,q.centre_id,q.schedule_id"):
            return Result(row={
                "id": 88,
                "booking_id": 27,
                "centre_id": 4,
                "schedule_id": 3,
                "stable_sequence": 1,
                "queue_status": "Waiting",
                "arrival_status": "Checked In",
                "current_position": 1,
                "created_at": "2026-12-19 10:00:00",
                "updated_at": "2026-12-19 10:00:00",
                "token_number": "HL-BKG-6384AADFB3",
                "public_ref": "BK-27",
                "farmer_id": 7,
                "farmer_name": "Test Farmer",
                "approved_quantity_kg": 1000,
                "crop_name": "Paddy",
                "crop_variety": "Common",
                "quantity_unit": "Quintal",
                "received_quantity_kg": 0,
                "procurement_date": self.procurement_date,
                "centre_name": "Centre A",
            })
        raise AssertionError(f"Unexpected query: {normalized}")

    def commit(self):
        self.committed = True

    def rollback(self):
        self.rolled_back = True


def make_client(monkeypatch, db, today):
    monkeypatch.setattr(admin_routes, "get_db", lambda: db)
    monkeypatch.setattr(admin_routes, "current_admin_context", lambda: {"admin_id": 9, "centre_id": 4})
    monkeypatch.setattr(admin_routes, "application_today", lambda: today)
    monkeypatch.setattr(date_service, "application_today", lambda **kwargs: today)
    app = Flask(__name__)
    app.config.update(TESTING=True, SECRET_KEY="queue-date-test")
    app.register_blueprint(admin_routes.admin_bp)
    client = app.test_client()
    with client.session_transaction() as state:
        state["admin_id"] = 9
        state["admin_centre_id"] = 4
        state["admin_csrf_token"] = "date-test-csrf"
    return client


def test_date_only_token_matches_application_business_date(monkeypatch):
    current_day = date(2026, 12, 19)
    db = QueueScanDB(date(2026, 12, 19))
    client = make_client(monkeypatch, db, current_day)

    response = client.post(
        "/procurement-center/api/queue/scan",
        json={"token_id": "HL-BKG-6384AADFB3", "queue_date": "2026-12-19"},
        headers={"X-CSRF-Token": "date-test-csrf"},
    )

    assert response.status_code == 201
    assert response.get_json()["entry"]["queueDate"] == "2026-12-19"
    assert db.committed
    assert len(db.queue_audits) == 1
    assert "checked_in" in db.queue_audits[0][0]


def test_mismatched_procurement_or_requested_queue_date_is_rejected(monkeypatch):
    current_day = date(2026, 12, 19)
    for schedule_day, requested_day in (
        (date(2026, 12, 18), "2026-12-19"),
        (date(2026, 12, 19), "2026-12-18"),
    ):
        db = QueueScanDB(schedule_day)
        client = make_client(monkeypatch, db, current_day)
        response = client.post(
            "/procurement-center/api/queue/scan",
            json={"token_id": "HL-BKG-6384AADFB3", "queue_date": requested_day},
            headers={"X-CSRF-Token": "date-test-csrf"},
        )
        assert response.status_code == 409
        assert "scheduled procurement" in response.get_json()["error"]
        assert not db.committed


def test_application_date_rollover_uses_configured_timezone_at_midnight():
    before_india_midnight = datetime(2026, 12, 18, 18, 29, 59, tzinfo=timezone.utc)
    at_india_midnight = datetime(2026, 12, 18, 18, 30, 0, tzinfo=timezone.utc)

    assert procurement_date_is_today("2026-12-18", "2026-12-18", now=before_india_midnight)
    assert not procurement_date_is_today("2026-12-19", "2026-12-18", now=before_india_midnight)
    assert procurement_date_is_today("2026-12-19", "2026-12-19", now=at_india_midnight)
    assert not procurement_date_is_today("2026-12-18", "2026-12-19", now=at_india_midnight)


def test_schedule_form_keeps_all_existing_fields_and_responsive_layout():
    from pathlib import Path

    root = Path(__file__).parents[1]
    template = (root / "templates/procurement_center/schedules/procurement_schedules.html").read_text()
    stylesheet = (root / "static/procurement_center/css/admin-schedules.css").read_text()
    for field in (
        'name="title"', 'name="cropType"', 'name="cropVariety"',
        'name="requiredQuantity"', 'name="dateFrom"', 'name="dateTo"',
        'name="description"', 'name="instructions"',
    ):
        assert field in template
    assert 'aria-labelledby="procurement-details-heading"' in template
    assert 'aria-labelledby="daily-capacity-heading"' in template
    assert "@media (max-width: 360px)" in stylesheet
    assert ".schedule-main { overflow-x: clip; }" in stylesheet

    for selector in (
        'data-delete-backdrop', 'data-delete-modal', 'data-delete-message',
        'data-close-delete', 'data-confirm-delete',
    ):
        assert selector in template
