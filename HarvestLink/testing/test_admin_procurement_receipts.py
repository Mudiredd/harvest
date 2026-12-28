from contextlib import contextmanager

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


class ReceiptDB:
    def __init__(self):
        self.approved_kg = 2500
        self.receipts = []
        self.booking_received_kg = 0
        self.schedule_received_kg = 0
        self.booking_status = "Approved"
        self.updates = []
        self.queue_status = "Called"
        self.queue_audits = []
        self.group_slots = [
            {"id": 27, "capacity_kg": 5000, "status": "Open", "procurement_date": "2026-12-22"},
            {"id": 28, "capacity_kg": 5000, "status": "Open", "procurement_date": "2026-12-23"},
        ]
        self.payload_schedule = {
            "id": 27, "public_ref": "SCH-27", "centre_id": 6, "crop_name": "Paddy",
            "crop_variety": "Common", "procurement_date": "2026-12-22", "capacity_kg": 5000,
            "quantity_unit": "Quintal", "actual_kg": 0, "schedule_group_ref": "GROUP-27",
            "schedule_title": "Paddy procurement", "status": "Open",
        }

    def execute(self, query, parameters=()):
        normalized = " ".join(query.split())
        if "SELECT * FROM procurement_slot_schedules WHERE centre_id=? AND schedule_group_ref=?" in normalized:
            return Result(rows=[dict(slot, schedule_group_ref="GROUP-27", required_quantity_kg=5000) for slot in self.group_slots])
        if "SELECT COALESCE(SUM(COALESCE(approved_quantity_kg,quantity_kg)),0) FROM procurement_bookings" in normalized:
            return Result(rows=[(0,)])
        if "SELECT COALESCE(SUM(received_quantity_kg),0) FROM procurement_receipts receipt" in normalized:
            return Result(rows=[(sum(item["received_quantity_kg"] for item in self.receipts),)])
        if normalized.startswith("UPDATE procurement_slot_schedules SET capacity_kg="):
            capacity, slot_id = parameters[0], parameters[1]
            self.group_slots = [dict(slot, capacity_kg=capacity) if slot["id"] == slot_id else slot for slot in self.group_slots]
            return Result(rowcount=1)
        if normalized.startswith("UPDATE procurement_slot_schedules SET status='Completed'"):
            self.group_slots = [dict(slot, status="Completed") for slot in self.group_slots]
            self.updates.append(("group_schedules", parameters))
            return Result(rowcount=len(self.group_slots))
        if normalized.startswith("UPDATE procurement_bookings SET status='Completed'"):
            self.updates.append(("group_bookings", parameters))
            return Result()
        if "WHERE idempotency_key=?" in normalized:
            matches = [item for item in self.receipts if item["idempotency_key"] == parameters[0]]
            return Result(rows=[{**item, "note": item["note"] or ""} for item in matches])
        if normalized.startswith("SELECT procurement_date FROM procurement_slot_schedules WHERE id=? AND centre_id=?"):
            return Result(row={"procurement_date": "2026-12-22"} if parameters == (27, 6) else None)
        if "SELECT id FROM procurement_slot_schedules WHERE centre_id=? AND schedule_group_ref=?" in normalized:
            return Result(rows=[{"id": 27}])
        if "FROM procurement_slot_schedules" in normalized and "FOR UPDATE" in normalized:
            if parameters == (27, 6):
                return Result(row={"id": 27, "centre_id": 6, "procurement_date": "2026-12-22", "schedule_group_ref": "GROUP-27"})
            return Result()
        if "SELECT id, centre_id, procurement_date, schedule_group_ref FROM procurement_slot_schedules" in normalized:
            return Result(row={"id": 27, "centre_id": 6, "procurement_date": "2026-12-22", "schedule_group_ref": "GROUP-27"})
        if "SELECT MAX(required_quantity_kg) FROM procurement_slot_schedules" in normalized:
            return Result(rows=[(5000,)])
        if "JOIN procurement_slot_schedules slot ON slot.id=booking.schedule_id" in normalized and "SUM(receipt.received_quantity_kg)" in normalized:
            return Result(rows=[(sum(item["received_quantity_kg"] for item in self.receipts),)])
        if normalized.startswith("SELECT id, queue_status, current_position FROM queue_entries"):
            if self.queue_status is None:
                return Result()
            return Result(row={"id": 91, "queue_status": self.queue_status, "current_position": 1})
        if normalized.startswith("UPDATE queue_entries SET queue_status='Completed'"):
            self.queue_status = "Completed"
            self.updates.append(("queue", parameters))
            return Result(rowcount=1)
        if normalized.startswith("UPDATE digital_tokens SET token_status='Used'"):
            self.updates.append(("token", parameters))
            return Result(rowcount=1)
        if normalized.startswith("INSERT INTO queue_action_history"):
            self.queue_audits.append((normalized, parameters))
            self.updates.append(("queue_audit", parameters))
            return Result()
        if normalized.startswith("SELECT id FROM queue_entries WHERE schedule_id=?"):
            return Result(rows=[])
        if "SELECT name FROM procurement_centres WHERE id=? AND is_active=1" in normalized:
            return Result(row={"name": "Centre A"})
        if "FROM procurement_slot_schedules s WHERE s.centre_id=?" in normalized:
            schedule = dict(self.payload_schedule)
            schedule["actual_kg"] = sum(item["received_quantity_kg"] for item in self.receipts)
            return Result(rows=[schedule] if parameters == (6, "2026-12-22") else [])
        if "FROM procurement_slot_schedules WHERE centre_id=? AND schedule_group_ref=?" in normalized:
            return Result(row={"required_kg": 5000, "actual_kg": sum(item["received_quantity_kg"] for item in self.receipts)})
        if "AS approved_kg FROM procurement_bookings WHERE schedule_id=?" in normalized:
            if parameters == (27,):
                return Result(row={"approved_kg": self.approved_kg})
            return Result(row={"approved_kg": 0})
        if "FROM procurement_bookings b JOIN submissions s" in normalized:
            if parameters == (6, "2026-12-22"):
                received = sum(row["received_quantity_kg"] for row in self.receipts if row["booking_id"] == 81)
                return Result(rows=[{
                    "booking_id": 81, "booking_ref": "BK-81", "schedule_id": 27, "farmer_id": 17,
                    "farmer_name": "Test Farmer", "crop_name": "Paddy", "crop_variety": "Common",
                    "quantity_unit": "Quintal", "approved_quantity_kg": self.approved_kg,
                    "received_quantity_kg": received,
                }])
            return Result(rows=[])
        if "FROM procurement_receipts pr JOIN procurement_bookings b" in normalized:
            if parameters == (6, "2026-12-22"):
                rows = []
                cumulative = 0
                for receipt in self.receipts:
                    cumulative += receipt["received_quantity_kg"]
                    rows.append({
                        "schedule_id": 27, "public_ref": "SCH-27", "crop_name": "Paddy",
                        "procurement_date": "2026-12-22", "booking_ref": "BK-81",
                        "received_quantity_kg": receipt["received_quantity_kg"], "received_at": "2026-12-22 10:00:00",
                        "note": receipt["note"], "updated_by": "Admin", "booking_id": 81,
                    })
                return Result(rows=rows)
            return Result(rows=[])
        if "GROUP BY slot.centre_id, slot.schedule_group_ref" in normalized:
            actual = sum(item["received_quantity_kg"] for item in self.receipts)
            return Result(rows=[{
                "schedule_group_ref": "GROUP-27", "title": "Paddy procurement", "crop_name": "Paddy",
                "crop_variety": "Common", "date_from": "2026-12-22", "date_to": "2026-12-22",
                "required_kg": 5000, "planned_kg": 5000, "actual_kg": actual,
                "is_completed": int(actual >= 5000),
            }])
        if "FROM procurement_slot_schedules slot WHERE slot.centre_id=? AND slot.procurement_date=?" in normalized:
            return Result(row={"planned_kg": 5000, "actual_kg": sum(item["received_quantity_kg"] for item in self.receipts), "farmers_booked": 1})
        if "FROM procurement_slot_schedules slot WHERE slot.centre_id=? AND slot.publish_status='Published'" in normalized:
            return Result(rows=[])
        if "FROM procurement_bookings b JOIN procurement_slot_schedules slot" in normalized:
            if parameters == (81, 27, 6):
                received = sum(row["received_quantity_kg"] for row in self.receipts if row["booking_id"] == 81)
                return Result(row={
                    "id": 81, "schedule_id": 27, "booking_request_status": self.booking_status,
                    "approved_kg": self.approved_kg, "received_kg": received,
                })
            return Result()
        if normalized.startswith("INSERT INTO procurement_receipts"):
            booking_id, received_kg, admin_id, note, key = parameters
            self.receipts.append({
                "booking_id": booking_id, "received_quantity_kg": received_kg,
                "received_by_admin_id": admin_id, "note": note, "idempotency_key": key,
            })
            self.updates.append(("receipt", parameters))
            return Result()
        if normalized.startswith("UPDATE procurement_bookings SET received_quantity_kg="):
            self.booking_received_kg = parameters[0]
            self.updates.append(("booking", parameters))
            return Result()
        if "SELECT COALESCE(SUM(r.received_quantity_kg),0) AS total FROM procurement_receipts r" in normalized:
            return Result(row={"total": sum(item["received_quantity_kg"] for item in self.receipts)})
        if normalized.startswith("UPDATE procurement_slot_schedules SET received_quantity_kg="):
            self.schedule_received_kg = parameters[0]
            self.updates.append(("schedule", parameters))
            return Result()
        raise AssertionError(f"Unexpected query: {normalized}")

    @contextmanager
    def transaction(self):
        before = list(self.receipts)
        capacities_before = [slot["capacity_kg"] for slot in self.group_slots]
        try:
            yield self
        except Exception:
            self.receipts = before
            for slot, capacity in zip(self.group_slots, capacities_before):
                slot["capacity_kg"] = capacity
            raise

    def rollback(self):
        pass


def make_client(monkeypatch, db):
    monkeypatch.setattr(admin_routes, "get_db", lambda: db)
    monkeypatch.setattr(admin_routes, "current_admin_context", lambda: {"admin_id": 9, "centre_id": 6})
    app = Flask(__name__, template_folder="../templates", static_folder="../static")
    app.config.update(TESTING=True, SECRET_KEY="procurement-receipt-tests")
    app.register_blueprint(admin_routes.admin_bp)
    client = app.test_client()
    with client.session_transaction() as state:
        state["admin_id"] = 9
        state["admin_centre_id"] = 6
        state["admin_csrf_token"] = "test-csrf"
    return client


def test_receipt_is_append_only_and_updates_booking_and_slot_totals(monkeypatch):
    db = ReceiptDB()
    client = make_client(monkeypatch, db)
    payload = {
        "schedule_id": 27, "booking_id": 81, "received_quantity": "7.25",
        "procurement_status": "In Progress", "notes": "First load", "idempotency_key": "receipt-1",
    }

    response = client.post("/procurement-center/api/procurement/receipts", json=payload, headers={"X-CSRF-Token": "test-csrf"})

    assert response.status_code == 200
    assert len(db.receipts) == 1
    assert db.receipts[0]["received_quantity_kg"] == 725
    assert db.receipts[0]["note"] == "First load"
    assert db.booking_received_kg == 725
    assert db.schedule_received_kg == 725
    assert [entry[0] for entry in db.updates] == ["receipt", "booking", "schedule"]


def test_receipt_rejects_negative_and_over_approved_quantity(monkeypatch):
    client = make_client(monkeypatch, ReceiptDB())
    common = {"schedule_id": 27, "booking_id": 81, "procurement_status": "In Progress", "idempotency_key": "k"}

    negative = client.post("/procurement-center/api/procurement/receipts", json={**common, "received_quantity": "-1"}, headers={"X-CSRF-Token": "test-csrf"})
    assert negative.status_code == 400

    over = client.post("/procurement-center/api/procurement/receipts", json={**common, "received_quantity": "25.01"}, headers={"X-CSRF-Token": "test-csrf"})
    assert over.status_code == 400


def test_receipt_retry_with_omitted_note_is_idempotent(monkeypatch):
    db = ReceiptDB()
    client = make_client(monkeypatch, db)
    payload = {
        "schedule_id": 27, "booking_id": 81, "received_quantity": "1",
        "procurement_status": "In Progress", "idempotency_key": "same-empty-note",
    }

    first = client.post("/procurement-center/api/procurement/receipts", json=payload, headers={"X-CSRF-Token": "test-csrf"})
    retry = client.post("/procurement-center/api/procurement/receipts", json=payload, headers={"X-CSRF-Token": "test-csrf"})

    assert first.status_code == 200
    assert retry.status_code == 200
    assert retry.json["duplicate"] is True
    assert len(db.receipts) == 1


def test_final_receipt_requires_completed_status(monkeypatch):
    client = make_client(monkeypatch, ReceiptDB())
    response = client.post(
        "/procurement-center/api/procurement/receipts",
        json={"schedule_id": 27, "booking_id": 81, "received_quantity": "25", "procurement_status": "In Progress", "idempotency_key": "final"},
        headers={"X-CSRF-Token": "test-csrf"},
    )
    assert response.status_code == 400


def test_final_group_receipt_completes_every_daily_slot(monkeypatch):
    db = ReceiptDB()
    db.approved_kg = 5000
    client = make_client(monkeypatch, db)
    response = client.post(
        "/procurement-center/api/procurement/receipts",
        json={"schedule_id": 27, "booking_id": 81, "received_quantity": "50",
              "procurement_status": "Completed", "idempotency_key": "group-final"},
        headers={"X-CSRF-Token": "test-csrf"},
    )

    assert response.status_code == 200
    assert len(db.receipts) == 1
    assert all(slot["status"] == "Completed" for slot in db.group_slots)
    assert db.queue_status == "Completed"
    assert any(update[0] == "token" for update in db.updates)
    assert any("procurement_completed" in audit[0] for audit in db.queue_audits)
    assert [entry[0] for entry in db.updates[-2:]] == ["group_schedules", "group_bookings"]


def test_receipt_requires_verified_farmer_to_be_called_from_queue(monkeypatch):
    db = ReceiptDB()
    db.queue_status = "Waiting"
    client = make_client(monkeypatch, db)

    response = client.post(
        "/procurement-center/api/procurement/receipts",
        json={
            "schedule_id": 27, "booking_id": 81, "received_quantity": "1",
            "procurement_status": "In Progress", "idempotency_key": "not-called",
        },
        headers={"X-CSRF-Token": "test-csrf"},
    )

    assert response.status_code == 409
    assert "call them from the queue" in response.json["error"]
    assert db.receipts == []


def test_procurement_data_returns_centre_scoped_schedule_booking_and_receipt_totals(monkeypatch):
    db = ReceiptDB()
    db.receipts.append({"booking_id": 81, "received_quantity_kg": 500, "note": "Prior receipt", "idempotency_key": "prior"})
    client = make_client(monkeypatch, db)

    response = client.get("/procurement-center/api/procurement?date=2026-12-22")

    assert response.status_code == 200
    schedule = response.json["schedules"][0]
    assert schedule["required_kg"] == 5000
    assert schedule["approved_kg"] == 2500
    assert schedule["actual_kg"] == 500
    assert schedule["remaining_kg"] == 2000
    assert schedule["quantity_unit"] == "Qtl"
    assert schedule["bookings"][0]["remaining_kg"] == 2000
    assert response.json["history"][0]["cumulative_kg"] == 500


def test_procurement_data_rejects_bad_date_and_page_requires_admin(monkeypatch):
    client = make_client(monkeypatch, ReceiptDB())
    invalid = client.get("/procurement-center/api/procurement?date=bad")
    assert invalid.status_code == 400

    with client.session_transaction() as state:
        state.clear()
    monkeypatch.setattr(admin_routes, "current_admin_context", lambda: None)
    unauthenticated = client.post(
        "/procurement-center/api/procurement/receipts",
        json={"schedule_id": 27, "booking_id": 81, "received_quantity": "1", "procurement_status": "In Progress", "idempotency_key": "unauth"},
    )
    assert unauthenticated.status_code == 302


def test_capacity_transfer_preserves_group_total_and_respects_booked_floor():
    # 100 Qtl across five days: a 20 Qtl day with 15 Qtl received can move only its 5 Qtl balance.
    moved = admin_routes._capacity_transfer(2000, 3000, 500, 1500, 10000)
    assert moved == (1500, 3500)
    assert sum(moved) == 2000 + 3000
    try:
        admin_routes._capacity_transfer(2000, 3000, 501, 1500, 10000)
    except ValueError as exc:
        assert "source date's unprocured capacity" in str(exc)
    else:
        raise AssertionError("Capacity transfer must not reduce a source slot below its protected floor.")


def test_schedule_completion_uses_group_receipts_and_caps_progress():
    progress = admin_routes._schedule_progress(10000, 1500)
    assert progress == {
        "required_kg": 10000, "actual_kg": 1500, "remaining_kg": 8500,
        "progress_percent": 15.0, "completed": False,
    }
    assert admin_routes._schedule_progress(10000, 10000)["completed"] is True
    assert admin_routes._schedule_progress(10000, 12000)["actual_kg"] == 10000
