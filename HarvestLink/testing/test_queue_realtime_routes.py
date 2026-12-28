from app import create_app
import app as app_module


class FakeResult:
    def __init__(self, row):
        self.rows = row if isinstance(row, list) else ([row] if row is not None else [])

    def fetchone(self):
        return self.rows[0] if self.rows else None

    def fetchall(self):
        return self.rows


class FakeDB:
    def __init__(self, row=None):
        self.row = row
        self.receipts = []
        self.booking_received_kg = 0
        self.schedule_received_kg = 0
        self.last_booking_id = None
        self.fail_next_insert = False

    def execute(self, query, parameters=()):
        normalized = " ".join(query.split())
        if "FROM procurement_slot_schedules AS s" in normalized and "publish_status = 'Published'" in normalized:
            if self.row and isinstance(self.row, dict) and self.row.get("procurement_fixture"):
                return FakeResult([{
                    "id": 27, "public_ref": "SCH-27", "centre_id": 6,
                    "crop_name": "Paddy", "crop_variety": "Common",
                    "procurement_date": "2026-12-19", "capacity_kg": 5000,
                    "quantity_unit": "Quintal", "actual_kg": self.schedule_received_kg,
                }])
            return FakeResult([])
        if "FROM procurement_receipts AS pr" in normalized and "WHERE s.centre_id = ?" in normalized:
            rows = []
            cumulative = {}
            for receipt in self.receipts:
                schedule_id = 27
                cumulative[schedule_id] = cumulative.get(schedule_id, 0) + receipt["received_quantity_kg"]
                rows.append({
                    "schedule_id": schedule_id, "public_ref": "SCH-27", "crop_name": "Paddy",
                    "procurement_date": "2026-12-19", "booking_ref": f"BK-{receipt['booking_id']}",
                    "received_quantity_kg": receipt["received_quantity_kg"], "received_at": "2026-12-19 10:00:00",
                    "note": receipt["note"], "updated_by": "Admin", "booking_id": receipt["booking_id"],
                })
            return FakeResult(rows)
        if "f.name AS farmer_name" in normalized and "WHERE slot.centre_id = ?" in normalized:
            booking_rows = []
            for booking_id, approved in ((81, 1000), (82, 500)):
                received = sum(r["received_quantity_kg"] for r in self.receipts if r["booking_id"] == booking_id)
                booking_rows.append({
                    "booking_id": booking_id, "booking_ref": f"BK-{booking_id}", "schedule_id": 27,
                    "farmer_id": booking_id - 70, "farmer_name": f"Farmer {booking_id}",
                    "crop_name": "Paddy", "crop_variety": "Common", "quantity_unit": "Quintal",
                    "approved_quantity_kg": approved, "received_quantity_kg": received,
                })
            return FakeResult(booking_rows)
        if "SELECT name FROM procurement_centres WHERE id = ?" in normalized:
            return FakeResult({"name": "Centre A"})
        if "FROM procurement_receipts" in normalized and "idempotency_key = ?" in normalized:
            return FakeResult([r for r in self.receipts if r["idempotency_key"] == parameters[0]])
        if "FROM procurement_slot_schedules AS s" in normalized and "FOR UPDATE" in normalized:
            if parameters == (27, 6):
                return FakeResult({
                    "id": 27, "centre_id": 6, "public_ref": "SCH-27", "crop_name": "Paddy",
                    "crop_variety": "Common", "procurement_date": "2026-12-19",
                    "capacity_kg": 5000, "received_quantity_kg": self.schedule_received_kg,
                })
            return FakeResult(None)
        if "FROM procurement_bookings AS b" in normalized and "FOR UPDATE OF b" in normalized:
            approved = {81: 1000, 82: 500}.get(parameters[0]) if parameters[1:] == (27, 6) else None
            if approved is not None:
                return FakeResult({
                    "id": parameters[0], "public_ref": f"BK-{parameters[0]}",
                    "schedule_id": 27, "booking_request_status": "Approved",
                    "approved_quantity_kg": approved,
                    "received_quantity_kg": self.booking_received_kg if parameters[0] == 81 else 0,
                })
            return FakeResult(None)
        if "FROM procurement_bookings WHERE schedule_id = ?" in normalized and "AS approved_kg" in normalized:
            return FakeResult({"approved_kg": 1500})
        if "FROM procurement_bookings WHERE schedule_id = ?" in normalized and "AS actual_kg" in normalized:
            return FakeResult({"actual_kg": self.schedule_received_kg})
        if normalized.startswith("INSERT INTO procurement_receipts"):
            if self.fail_next_insert:
                self.fail_next_insert = False
                raise RuntimeError("simulated receipt insert failure")
            booking_id, received_kg, admin_id, note, key = parameters
            self.receipts.append({"booking_id": booking_id, "received_quantity_kg": received_kg,
                                  "received_by_admin_id": admin_id, "note": note, "idempotency_key": key})
            self.last_booking_id = booking_id
            return FakeResult(None)
        if normalized.startswith("UPDATE procurement_bookings SET received_quantity_kg = ?"):
            self.booking_received_kg = parameters[0]
            return FakeResult(None)
        if normalized.startswith("UPDATE procurement_slot_schedules SET received_quantity_kg = ?"):
            self.schedule_received_kg = parameters[0]
            return FakeResult(None)
        if normalized.startswith("UPDATE procurement_bookings SET procurement_status ="):
            return FakeResult(None)
        if "FROM procurement_bookings AS b" in normalized and "WHERE b.farmer_id = ? ORDER BY b.created_at DESC" in normalized:
            rows = self.row if isinstance(self.row, list) else ([self.row] if self.row else [])
            return FakeResult([row for row in rows if parameters == (row["farmer_id"],)])
        if "FROM procurement_bookings AS b" in normalized and "WHERE b.farmer_id=?" in normalized:
            if self.row and parameters == (self.row["farmer_id"],):
                return FakeResult(self.row)
            return FakeResult(None)
        if "FROM procurement_bookings AS b" in normalized and (
            "WHERE b.public_ref = ? AND b.farmer_id = ?" in normalized
            or "WHERE b.public_ref=? AND b.farmer_id=?" in normalized
        ):
            if self.row and parameters == (self.row["public_ref"], self.row["farmer_id"]):
                return FakeResult(self.row)
            return FakeResult(None)
        raise AssertionError(f"Unexpected query: {normalized}")

    def transaction(self):
        from contextlib import contextmanager

        @contextmanager
        def atomic():
            receipts = list(self.receipts)
            booking_received_kg = self.booking_received_kg
            schedule_received_kg = self.schedule_received_kg
            try:
                yield self
            except Exception:
                self.receipts = receipts
                self.booking_received_kg = booking_received_kg
                self.schedule_received_kg = schedule_received_kg
                raise

        return atomic()

    def commit(self):
        pass

    def rollback(self):
        pass


def _app(monkeypatch, row):
    import routes.farmer_routes as farmer_routes
    import routes.admin_routes as admin_routes

    db = FakeDB(row)
    monkeypatch.setattr(farmer_routes, "get_db", lambda: db)
    monkeypatch.setattr(admin_routes, "get_db", lambda: db)
    monkeypatch.setattr(app_module, "init_db", lambda: None)

    class TestConfig:
        TESTING = True
        SECRET_KEY = "route-test-secret"
        DATABASE_URL = None
        DATABASE = ":memory:"
        SUPABASE_REALTIME_URL = "https://project.supabase.co"
        SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test"
        SUPABASE_JWT_SECRET = "test-signing-secret"

    return create_app(TestConfig)


def _queue_row():
    return {
        "booking_id": 81,
        "public_ref": "BK-TEST-81",
        "farmer_id": 17,
        "quantity_kg": 1200,
        "approved_quantity_kg": 1000,
        "quantity_unit": "Quintal",
        "centre_address": "Market Road",
        "procurement_status": "Approved",
        "booking_request_status": "Approved",
        "status": "Confirmed",
        "rejection_reason": None,
        "crop_name": "Paddy",
        "quantity_unit": "Quintal",
        "procurement_date": "2026-12-19",
        "centre_name": "Centre A",
        "token_number": "HL-TKN-81",
        "queue_entry_id": None,
        "queue_status": None,
        "arrival_status": None,
        "queue_position": None,
        "ahead": 0,
    }


def _admin_session(client):
    with client.session_transaction() as state:
        state["admin_id"] = 9
        state["admin_centre_id"] = 6
        state["admin_csrf_token"] = "test-csrf"
        state["csrf_token"] = "test-csrf"


def test_pwa_resources_are_available_and_farmer_pages_are_not_cacheable(monkeypatch):
    import json
    from pathlib import Path
    import struct

    app = _app(monkeypatch, _queue_row())
    client = app.test_client()

    manifest_response = client.get("/static/assets/pwa/manifest.webmanifest")
    worker_response = client.get("/service-worker.js")
    assert manifest_response.status_code == 200
    assert manifest_response.mimetype in {"application/manifest+json", "application/json"}
    manifest = json.loads(manifest_response.get_data(as_text=True))
    assert manifest["name"] == "HarvestLink"
    assert manifest["short_name"] == "HarvestLink"
    assert manifest["display"] == "standalone"
    assert manifest["orientation"] == "portrait"
    assert manifest["theme_color"] == "#80972D"
    assert manifest["background_color"] == "#FFFFE3"
    assert worker_response.status_code == 200
    assert worker_response.headers["Service-Worker-Allowed"] == "/"
    assert worker_response.headers["Cache-Control"] == "no-cache"
    assert b"/static/" in worker_response.data
    assert b"/farmer/" not in worker_response.data

    pwa_dir = Path(__file__).parents[1] / "static" / "assets" / "pwa"
    for filename, expected_size in (("icon-192.png", 192), ("icon-512.png", 512)):
        icon_response = client.get(f"/static/assets/pwa/{filename}")
        assert icon_response.status_code == 200
        assert icon_response.mimetype == "image/png"
        icon_bytes = (pwa_dir / filename).read_bytes()
        assert struct.unpack(">II", icon_bytes[16:24]) == (expected_size, expected_size)

    with client.session_transaction() as state:
        state["farmer_id"] = "17"
    import routes.farmer_routes as farmer_routes
    monkeypatch.setattr(farmer_routes, "get_db", lambda: type("FarmerNameDB", (), {
        "execute": lambda self, query, parameters=(): FakeResult({"name": "Test Farmer"})
    })())
    monkeypatch.setattr("routes.farmer_routes._load_farmer_submissions", lambda: [])
    monkeypatch.setattr("routes.farmer_routes._load_farmer_tokens", lambda: [])
    monkeypatch.setattr("routes.farmer_routes._load_farmer_reschedule_requests", lambda: [])
    monkeypatch.setattr("routes.farmer_routes._load_dashboard_crop_progress", lambda submissions: [])
    dashboard = client.get("/farmer/")
    assert dashboard.status_code == 200
    assert dashboard.headers["Cache-Control"] == "no-store"


def test_farmer_tracking_snapshot_requires_owner_session(monkeypatch):
    app = _app(monkeypatch, _queue_row())
    client = app.test_client()
    response = client.get("/farmer/api/queue-tracking/BK-TEST-81")
    assert response.status_code == 401


def test_active_queue_hides_reschedule_option_and_reschedule_route_rejects_get_and_post(monkeypatch):
    row = _queue_row()
    row.update(queue_entry_id=91, queue_status="Waiting", queue_position=2, ahead=1)
    app = _app(monkeypatch, row)
    db = FakeDB(row)
    monkeypatch.setattr("routes.farmer_routes.get_db", lambda: db)
    client = app.test_client()
    with client.session_transaction() as state:
        state["farmer_id"] = "17"

    queue_page = client.get("/farmer/bookings/BK-TEST-81/queue")
    assert queue_page.status_code == 200
    assert b"queue-state-waiting" in queue_page.data
    assert b"data-reschedule-link" not in queue_page.data
    assert b"Request rescheduling" not in queue_page.data

    get_response = client.get("/farmer/bookings/BK-TEST-81/reschedule")
    post_response = client.post("/farmer/bookings/BK-TEST-81/reschedule", data={"reason": "Conflict"})
    assert get_response.status_code == 404
    assert post_response.status_code == 409
    assert b"rescheduling" in post_response.data.lower()


def test_in_progress_queue_hides_reschedule_and_not_queued_booking_remains_eligible(monkeypatch):
    row = _queue_row()
    row.update(queue_entry_id=91, queue_status="In Service", queue_position=1, ahead=0)
    app = _app(monkeypatch, row)
    db = FakeDB(row)
    monkeypatch.setattr("routes.farmer_routes.get_db", lambda: db)
    client = app.test_client()
    with client.session_transaction() as state:
        state["farmer_id"] = "17"

    page = client.get("/farmer/bookings/BK-TEST-81/queue")
    assert page.status_code == 200
    assert b"queue-state-in-service" in page.data
    assert b"data-reschedule-link" not in page.data
    assert client.post("/farmer/bookings/BK-TEST-81/reschedule", data={"reason": "Conflict"}).status_code == 409

    row.update(queue_entry_id=None, queue_status=None, queue_position=None, ahead=0)
    eligible_page = client.get("/farmer/bookings/BK-TEST-81/queue")
    assert eligible_page.status_code == 200
    assert b"data-reschedule-link" in eligible_page.data
    assert client.get("/farmer/bookings/BK-TEST-81/reschedule").status_code == 200


def test_farmer_realtime_config_absence_keeps_tracking_page_renderable(monkeypatch):
    import routes.farmer_routes as farmer_routes

    app = _app(monkeypatch, _queue_row())
    app.config["SUPABASE_REALTIME_URL"] = None
    client = app.test_client()
    with client.session_transaction() as state:
        state["farmer_id"] = "17"
    monkeypatch.setattr(farmer_routes, "get_db", lambda: FakeDB(_queue_row()))
    response = client.get("/farmer/bookings/BK-TEST-81/queue")
    assert response.status_code == 200
    assert b"farmer-queue-realtime.bundle.js" not in response.data


def test_farmer_realtime_config_is_json_data_not_inline_javascript(monkeypatch):
    import routes.farmer_routes as farmer_routes

    app = _app(monkeypatch, _queue_row())
    monkeypatch.setattr(farmer_routes, "get_db", lambda: FakeDB(_queue_row()))
    client = app.test_client()
    with client.session_transaction() as state:
        state["farmer_id"] = "17"
    response = client.get("/farmer/bookings/BK-TEST-81/queue")
    assert response.status_code == 200
    assert b'type="application/json" id="harvestlink-realtime-config"' in response.data
    assert b"window.harvestlinkRealtimeConfig = {{" not in response.data
    assert b"test-signing-secret" not in response.data


def test_farmer_tracking_snapshot_only_returns_own_booking(monkeypatch):
    app = _app(monkeypatch, _queue_row())
    client = app.test_client()
    with client.session_transaction() as state:
        state["farmer_id"] = "99"
    response = client.get("/farmer/api/queue-tracking/BK-TEST-81")
    assert response.status_code == 404


def test_completed_farmer_tracking_snapshot_clears_active_queue_fields(monkeypatch):
    row = _queue_row()
    row.update(queue_entry_id=91, queue_status="Completed", queue_position=None, ahead=0)
    app = _app(monkeypatch, row)
    client = app.test_client()
    with client.session_transaction() as state:
        state["farmer_id"] = "17"
    response = client.get("/farmer/api/queue-tracking/BK-TEST-81")
    assert response.status_code == 200
    assert response.json["queue_status"] == "Completed"
    assert response.json["queue_completed"] is True
    assert response.json["queue_joined"] is False
    assert response.json["queue_position"] is None
    assert response.json["ahead"] == 0
    assert response.json["waiting_time"] is None


def test_completed_farmer_track_queue_page_never_shows_unchecked_message(monkeypatch):
    import routes.farmer_routes as farmer_routes

    row = _queue_row()
    row.update(queue_entry_id=91, queue_status="Completed", queue_position=None, ahead=0)
    app = _app(monkeypatch, row)
    monkeypatch.setattr(farmer_routes, "get_db", lambda: FakeDB(row))
    client = app.test_client()
    with client.session_transaction() as state:
        state["farmer_id"] = "17"
    response = client.get("/farmer/bookings/BK-TEST-81/queue")
    assert response.status_code == 200
    assert b"Procurement Completed" in response.data
    assert b"Not checked in yet" not in response.data
    assert b"Queue Position" not in response.data


def test_my_bookings_separates_completed_and_active_and_keeps_history(monkeypatch):
    active = _queue_row()
    active.update(public_ref="BK-ACTIVE", booking_id=81, queue_status="Waiting", queue_position=2)
    completed = _queue_row()
    completed.update(public_ref="BK-DONE", booking_id=82, queue_entry_id=92, queue_status="Completed", queue_position=None)
    app = _app(monkeypatch, [active, completed])
    client = app.test_client()
    with client.session_transaction() as state:
        state["farmer_id"] = "17"
    page = client.get("/farmer/bookings")
    assert page.status_code == 200
    assert b"Active bookings" in page.data
    assert b"Completed" in page.data
    assert b"BK-ACTIVE" in page.data
    assert b"BK-DONE" in page.data
    assert page.data.count(b"data-booking-ref=\"BK-DONE\"") == 1
    assert b"booking-status--completed" in page.data
    assert b"10.00" in page.data

    snapshot = client.get("/farmer/api/bookings")
    assert snapshot.status_code == 200
    assert snapshot.headers["Cache-Control"] == "no-store"
    assert [item["public_ref"] for item in snapshot.json["bookings"]] == ["BK-ACTIVE", "BK-DONE"]
    assert snapshot.json["bookings"][1]["queue_completed"] is True
    assert snapshot.json["bookings"][1]["queue_position"] is None


def test_my_bookings_renders_distinct_status_groups_and_live_booking_fields(monkeypatch):
    pending = _queue_row()
    pending.update(
        public_ref="BK-PENDING", booking_id=81, booking_request_status="Pending",
        status="Confirmed", procurement_status="Waiting for Approval",
        crop_name="Paddy", crop_variety="Common", queue_status=None, queue_position=None,
        approved_quantity_kg=None, rejection_reason=None,
    )
    approved = _queue_row()
    approved.update(
        public_ref="BK-APPROVED", booking_id=82, booking_request_status="Approved",
        status="Confirmed", procurement_status="Waiting in Queue", crop_variety="Long grain",
        queue_status="Waiting", queue_position=3,
    )
    rejected = _queue_row()
    rejected.update(
        public_ref="BK-REJECTED", booking_id=83, booking_request_status="Rejected",
        status="Cancelled", procurement_status="Rejected", rejection_reason="Capacity unavailable",
        queue_status=None, queue_position=None,
    )
    cancelled = _queue_row()
    cancelled.update(
        public_ref="BK-CANCELLED", booking_id=84, booking_request_status="Approved",
        status="Cancelled", procurement_status="Cancelled", queue_status=None, queue_position=None,
    )
    completed = _queue_row()
    completed.update(
        public_ref="BK-COMPLETED", booking_id=85, booking_request_status="Approved",
        status="Completed", procurement_status="Completed", queue_status="Completed",
        queue_position=None,
    )
    app = _app(monkeypatch, [pending, approved, rejected, cancelled, completed])
    client = app.test_client()
    with client.session_transaction() as state:
        state["farmer_id"] = "17"

    response = client.get("/farmer/bookings")
    body = response.get_data(as_text=True)

    assert response.status_code == 200
    assert 'booking-status--pending' in body
    assert 'booking-status--approved' in body
    assert 'booking-status--rejected' in body
    assert 'booking-status--cancelled' in body
    assert 'booking-status--completed' in body
    assert "Pending approval" in body
    assert "Approved" in body
    assert "Capacity unavailable" in body
    assert "BK-PENDING" in body and "BK-APPROVED" in body
    assert "BK-REJECTED" in body and "BK-CANCELLED" in body and "BK-COMPLETED" in body
    assert "Long grain" in body
    assert "Requested" in body and "Approved" in body
    assert "Procurement date" in body and "Centre" in body
    attention_section = body.split('data-attention-bookings>', 1)[1].split('</section>', 1)[0]
    assert "BK-REJECTED" in attention_section
    assert "BK-CANCELLED" in attention_section


def test_farmer_bookings_snapshot_requires_owner_session(monkeypatch):
    app = _app(monkeypatch, [_queue_row()])
    response = app.test_client().get("/farmer/api/bookings")
    assert response.status_code == 401


def test_admin_update_procurement_page_is_authenticated_and_centre_scoped(monkeypatch):
    import routes.admin_routes as admin_routes

    app = _app(monkeypatch, {"procurement_fixture": True})
    monkeypatch.setattr(admin_routes, "current_admin_context", lambda: None)
    client = app.test_client()

    response = client.get("/procurement-center/procurement?date=2026-12-19")
    assert response.status_code == 302
    assert "/procurement-center/login" in response.headers["Location"]
    assert client.get("/procurement-center/procurement").status_code == 302


def test_farmer_realtime_scope_does_not_depend_on_path_data(monkeypatch):
    import base64
    import json

    app = _app(monkeypatch, _queue_row())
    client = app.test_client()
    with client.session_transaction() as state:
        state["farmer_id"] = "99"
    response = client.get("/farmer/api/queue-realtime-token")
    assert response.status_code == 200
    payload = response.json["token"].split(".")[1]
    claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
    assert claims["app_metadata"]["farmer_id"] == 99


def test_farmer_overview_snapshot_returns_own_queue_booking(monkeypatch):
    row = _queue_row()
    app = _app(monkeypatch, row)
    client = app.test_client()
    with client.session_transaction() as state:
        state["farmer_id"] = "17"
    response = client.get("/farmer/api/queue-tracking")
    assert response.status_code == 200
    assert response.json["public_ref"] == "BK-TEST-81"
    assert response.json["booking_id"] == 81
    assert response.json["queue_joined"] is False
    assert response.headers["Cache-Control"] == "no-store"


def test_farmer_realtime_token_requires_flask_login(monkeypatch):
    app = _app(monkeypatch, _queue_row())
    client = app.test_client()
    response = client.get("/farmer/api/queue-realtime-token")
    assert response.status_code == 401


def test_farmer_realtime_token_uses_authenticated_flask_identity(monkeypatch):
    app = _app(monkeypatch, _queue_row())
    client = app.test_client()
    with client.session_transaction() as state:
        state["farmer_id"] = "17"
    response = client.get("/farmer/api/queue-realtime-token")
    assert response.status_code == 200
    assert response.json["token"]
    assert response.headers["Cache-Control"] == "no-store"


def test_admin_realtime_token_requires_flask_admin_auth(monkeypatch):
    app = _app(monkeypatch, _queue_row())
    response = app.test_client().get("/procurement-center/api/queue-realtime-token")
    assert response.status_code == 302


def test_admin_realtime_token_is_scoped_to_resolved_centre(monkeypatch):
    import routes.admin_routes as admin_routes

    app = _app(monkeypatch, _queue_row())
    monkeypatch.setattr(
        admin_routes,
        "current_admin_context",
        lambda: {"admin_id": 9, "centre_id": 6},
    )
    client = app.test_client()
    with client.session_transaction() as state:
        state["admin_id"] = 9
        state["admin_centre_id"] = 6
    response = client.get("/procurement-center/api/queue-realtime-token")
    assert response.status_code == 200
    assert response.json["token"]
    assert "no-store" in response.headers["Cache-Control"]


def test_admin_realtime_token_is_not_issued_without_resolved_context(monkeypatch):
    import routes.admin_routes as admin_routes

    app = _app(monkeypatch, _queue_row())
    monkeypatch.setattr(admin_routes, "current_admin_context", lambda: None)
    client = app.test_client()
    with client.session_transaction() as state:
        state["admin_id"] = 9
        state["admin_centre_id"] = 6
    response = client.get("/procurement-center/api/queue-realtime-token")
    assert response.status_code == 302
