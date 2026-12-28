from flask import Flask

import routes.admin_routes as admin_routes


class Result:
    def __init__(self, row=None, rows=None, rowcount=1):
        self.rows = rows if rows is not None else ([row] if row is not None else [])
        self.rowcount = rowcount

    def fetchone(self):
        return self.rows[0] if self.rows else None

    def fetchall(self):
        return self.rows


class BookingCapacityDB:
    """Small transactional fake for the booking approval capacity route."""

    def __init__(self, schedule_capacity_kg, booking_quantities_kg):
        self.slots = {
            27: {
                "id": 27,
                "centre_id": 6,
                "crop_name": "Paddy",
                "procurement_date": "2026-12-22",
                "capacity_kg": schedule_capacity_kg,
                "booked_quantity_kg": 0,
                "status": "Open",
            }
        }
        self.bookings = [
            {
                "id": index,
                "public_ref": f"BK-{index}",
                "farmer_id": index + 10,
                "submission_id": index + 100,
                "schedule_id": 27,
                "quantity_kg": quantity,
                "approved_quantity_kg": None,
                "booking_request_status": "Pending",
                "status": "Pending",
                "crop_name": "Paddy",
                "procurement_status": "Pending",
                "rejection_reason": "",
            }
            for index, quantity in enumerate(booking_quantities_kg, start=1)
        ]
        self.committed = False
        self.rolled_back = False

    def execute(self, query, parameters=()):
        normalized = " ".join(query.split())
        if normalized.startswith("SELECT b.*, slot.centre_id, slot.capacity_kg"):
            booking_id, centre_id = parameters
            booking = next((item for item in self.bookings if item["id"] == booking_id), None)
            if booking is None or centre_id != 6:
                return Result()
            return Result(row={**booking, **self.slots[booking["schedule_id"]]})
        if normalized.startswith("SELECT procurement_date FROM procurement_slot_schedules"):
            return Result(row={"procurement_date": self.slots[parameters[0]]["procurement_date"]})
        if normalized.startswith("SELECT id FROM procurement_slot_schedules WHERE centre_id=? AND crop_name=?"):
            return Result(rows=[{"id": slot_id} for slot_id in self.slots])
        if "SELECT COALESCE(SUM(capacity_kg),0) AS capacity_kg FROM procurement_slot_schedules" in normalized:
            total = sum(slot["capacity_kg"] for slot in self.slots.values() if slot["status"] != "Cancelled")
            return Result(row={"capacity_kg": total})
        if "AS total FROM procurement_bookings b JOIN procurement_slot_schedules s" in normalized:
            approved = sum(
                booking["approved_quantity_kg"] or booking["quantity_kg"]
                for booking in self.bookings
                if booking["booking_request_status"] in {"Approved", "Approved Legacy"}
            )
            return Result(row={"total": approved})
        if normalized.startswith("UPDATE procurement_bookings SET booking_request_status="):
            new_status, status, approved_kg, procurement_status, _approved_marker, _admin_id, reason, booking_id = parameters
            booking = next(item for item in self.bookings if item["id"] == booking_id)
            booking.update(
                booking_request_status=new_status,
                status=status,
                approved_quantity_kg=approved_kg,
                procurement_status=procurement_status,
                rejection_reason=reason,
            )
            return Result(rowcount=1)
        if normalized.startswith("SELECT COALESCE(SUM(COALESCE(approved_quantity_kg,quantity_kg)),0) AS total FROM procurement_bookings WHERE schedule_id=?"):
            schedule_id = parameters[0]
            approved = sum(
                booking["approved_quantity_kg"] or booking["quantity_kg"]
                for booking in self.bookings
                if booking["schedule_id"] == schedule_id
                and booking["booking_request_status"] in {"Approved", "Approved Legacy"}
            )
            return Result(row={"total": approved})
        if normalized.startswith("UPDATE procurement_slot_schedules SET booked_quantity_kg ="):
            booked_kg, schedule_id, capacity_check = parameters
            slot = self.slots[schedule_id]
            if slot["capacity_kg"] < capacity_check:
                return Result(rowcount=0)
            slot["booked_quantity_kg"] = booked_kg
            return Result(rowcount=1)
        if normalized.startswith("INSERT INTO digital_tokens"):
            return Result()
        if normalized.startswith("UPDATE submissions SET booked_quantity_kg = booked_quantity_kg +"):
            return Result()
        if normalized.startswith("INSERT INTO booking_status_history") or normalized.startswith("INSERT INTO notifications"):
            return Result()
        raise AssertionError(f"Unexpected query: {normalized}")

    def commit(self):
        self.committed = True

    def rollback(self):
        self.rolled_back = True


def make_client(monkeypatch, db):
    monkeypatch.setattr(admin_routes, "get_db", lambda: db)
    monkeypatch.setattr(admin_routes, "current_admin_context", lambda: {"admin_id": 9, "centre_id": 6})
    app = Flask(__name__)
    app.config.update(TESTING=True, SECRET_KEY="booking-capacity-tests")
    app.register_blueprint(admin_routes.admin_bp)
    client = app.test_client()
    with client.session_transaction() as state:
        state["admin_id"] = 9
        state["admin_centre_id"] = 6
        state["admin_csrf_token"] = "test-csrf"
    return client


def approve(client, booking_id, quantity_kg):
    return client.post(
        f"/procurement-center/api/bookings/{booking_id}/decision",
        json={"decision": "approve", "approved_quantity_kg": quantity_kg},
        headers={"X-CSRF-Token": "test-csrf"},
    )


def test_approval_equal_to_capacity_succeeds_and_stores_exact_total(monkeypatch):
    db = BookingCapacityDB(500, [500])
    response = approve(make_client(monkeypatch, db), 1, 500)

    assert response.status_code == 200
    assert response.get_json()["approved_quantity_kg"] == 500
    assert db.slots[27]["booked_quantity_kg"] == 500
    assert db.bookings[0]["booking_request_status"] == "Approved"
    assert db.committed


def test_partial_approval_below_capacity_succeeds(monkeypatch):
    db = BookingCapacityDB(500, [500])
    response = approve(make_client(monkeypatch, db), 1, 400)

    assert response.status_code == 200
    assert db.slots[27]["booked_quantity_kg"] == 400


def test_approval_above_capacity_is_rejected(monkeypatch):
    db = BookingCapacityDB(500, [600])
    response = approve(make_client(monkeypatch, db), 1, 600)

    assert response.status_code == 409
    assert response.get_json()["error"] == "Approval exceeds remaining daily crop capacity."
    assert db.bookings[0]["booking_request_status"] == "Pending"
    assert db.rolled_back


def test_second_approval_cannot_exceed_capacity_after_first_fills_it(monkeypatch):
    db = BookingCapacityDB(500, [500, 100])
    client = make_client(monkeypatch, db)

    first = approve(client, 1, 500)
    second = approve(client, 2, 100)

    assert first.status_code == 200
    assert second.status_code == 409
    assert db.slots[27]["booked_quantity_kg"] == 500
    assert db.bookings[1]["booking_request_status"] == "Pending"


def test_booking_api_returns_json_401_for_expired_admin_session(monkeypatch):
    db = BookingCapacityDB(500, [500])
    client = make_client(monkeypatch, db)
    monkeypatch.setattr(admin_routes, "current_admin_context", lambda: None)

    response = client.post(
        "/procurement-center/api/bookings/1/decision",
        json={"decision": "approve", "approved_quantity_kg": 500},
        headers={"X-CSRF-Token": "test-csrf"},
    )

    assert response.status_code == 401
    assert response.is_json
    assert "session has expired" in response.get_json()["error"]
    assert not response.location


def test_booking_api_returns_json_400_for_invalid_csrf(monkeypatch):
    db = BookingCapacityDB(500, [500])
    client = make_client(monkeypatch, db)

    response = client.post(
        "/procurement-center/api/bookings/1/decision",
        json={"decision": "approve", "approved_quantity_kg": 500},
        headers={"X-CSRF-Token": "wrong-token"},
    )

    assert response.status_code == 400
    assert response.is_json
    assert "token is invalid" in response.get_json()["error"]


def test_booking_modal_js_selectors_match_template():
    from pathlib import Path

    root = Path(__file__).parents[1]
    template = (root / "templates/procurement_center/bookings/booking_requests.html").read_text()
    script = (root / "static/procurement_center/js/admin-bookings.js").read_text()

    for selector in (
        "data-approval-body", "data-reject-body", "data-confirm-approval",
        "data-confirm-rejection", "data-approval-loading-dialog",
        "data-approval-success-dialog",
    ):
        assert selector in template, f"Missing booking template target: {selector}"

    assert '[data-approval-body]' in script
    assert '[data-reject-body]' in script
    assert '[data-approval_body]' not in script
    assert '[data-reject_body]' not in script
    assert 'response.redirected || !response.headers.get("content-type")?.includes("application/json")' in script
    assert 'result.status !== "Approved"' in script
    assert 'data-close-approval-success' in script
