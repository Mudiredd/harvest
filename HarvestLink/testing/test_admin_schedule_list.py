from flask import Flask

import routes.admin_routes as admin_routes


class Result:
    def __init__(self, rows=None, rowcount=1):
        self.rows = rows or []
        self.rowcount = rowcount

    def fetchone(self):
        return self.rows[0] if self.rows else None

    def fetchall(self):
        return self.rows


class ScheduleDB:
    def __init__(self, history=False):
        self.history = history
        self.updated = []
        self.committed = False
        self.rolled_back = False

    def execute(self, query, parameters=()):
        normalized = " ".join(query.split())
        if "GROUP BY slot.centre_id, slot.schedule_group_ref" in normalized:
            return Result(rows=[
                {"schedule_group_ref": "ACTIVE", "title": "Active Wheat", "required_kg": 1000,
                 "actual_kg": 250, "planned_kg": 1000, "is_completed": False},
                {"schedule_group_ref": "DONE", "title": "Completed Paddy", "required_kg": 500,
                 "actual_kg": 500, "planned_kg": 500, "is_completed": True},
            ])
        if "GROUP BY schedule_group_ref ORDER BY MAX(procurement_start_date)" in normalized:
            return Result(rows=[
                {"schedule_group_ref": "ACTIVE", "title": "Active Wheat", "crop_name": "Wheat",
                 "crop_variety": "HD-2967", "required_quantity_kg": 1000,
                 "date_from": "2026-12-22", "date_to": "2026-12-22", "publish_status": "Published"},
                {"schedule_group_ref": "DONE", "title": "Completed Paddy", "crop_name": "Paddy",
                 "crop_variety": "", "required_quantity_kg": 500,
                 "date_from": "2026-12-21", "date_to": "2026-12-21", "publish_status": "Published"},
            ])
        if "FROM procurement_slot_schedules WHERE centre_id=? AND schedule_group_ref=? AND status<>'Cancelled'" in normalized:
            return Result(rows=[{"id": 1, "procurement_date": "2026-12-22", "capacity_kg": 1000, "status": "Open"}])
        if normalized.startswith("SELECT id, procurement_date, status, publish_status, booked_quantity_kg"):
            return Result(rows=[{"id": 1, "procurement_date": "2026-12-22", "status": "Open",
                                 "publish_status": "Published", "booked_quantity_kg": 0,
                                 "received_quantity_kg": 0}])
        if "FROM procurement_bookings b WHERE b.schedule_id IN" in normalized:
            return Result(rows=[{"id": 99}] if self.history else [])
        if normalized.startswith("UPDATE procurement_slot_schedules SET status='Cancelled'"):
            self.updated.append(parameters)
            return Result(rowcount=1)
        raise AssertionError(f"Unexpected SQL: {normalized}")

    def commit(self):
        self.committed = True

    def rollback(self):
        self.rolled_back = True


def make_client(monkeypatch, db):
    monkeypatch.setattr(admin_routes, "get_db", lambda: db)
    monkeypatch.setattr(admin_routes, "current_admin_context", lambda: {"admin_id": 9, "centre_id": 6})
    app = Flask(__name__)
    app.config.update(TESTING=True, SECRET_KEY="schedule-list-test")
    app.register_blueprint(admin_routes.admin_bp)
    client = app.test_client()
    with client.session_transaction() as state:
        state["admin_id"] = 9
        state["admin_centre_id"] = 6
        state["admin_csrf_token"] = "test-csrf"
    return client


def test_schedule_list_separates_completed_groups(monkeypatch):
    response = make_client(monkeypatch, ScheduleDB()).get("/procurement-center/api/schedule-list")

    assert response.status_code == 200
    payload = response.get_json()
    assert [item["schedule_group_ref"] for item in payload["active"]] == ["ACTIVE"]
    assert [item["schedule_group_ref"] for item in payload["completed"]] == ["DONE"]


def test_schedule_archive_cancels_unbooked_schedule(monkeypatch):
    db = ScheduleDB()
    response = make_client(monkeypatch, db).delete(
        "/procurement-center/api/schedules/ACTIVE", headers={"X-CSRF-Token": "test-csrf"}
    )

    assert response.status_code == 200
    assert db.committed
    assert db.updated


def test_schedule_archive_with_history_preserves_records_and_cancels_only_unused_future_days(monkeypatch):
    db = ScheduleDB(history=True)
    response = make_client(monkeypatch, db).delete(
        "/procurement-center/api/schedules/ACTIVE", headers={"X-CSRF-Token": "test-csrf"}
    )

    assert response.status_code == 200
    assert "preserved" in response.get_json()["message"]
    assert db.committed
    assert db.updated


def test_admin_schedule_crops_match_farmer_submission_crops():
    from pathlib import Path

    from routes.farmer_routes import SUPPORTED_CROPS

    assert admin_routes.FARMER_SUPPORTED_CROPS == SUPPORTED_CROPS
    payload = {
        "title": "Unsupported crop",
        "cropType": "Turmeric",
        "requiredQuantity": "10",
        "dateFrom": "2026-12-22",
        "dateTo": "2026-12-22",
        "capacities": {"2026-12-22": "10"},
    }
    try:
        admin_routes._validated_schedule_payload(payload, publish=True)
    except ValueError as exc:
        assert "supported by Farmer submissions" in str(exc)
    else:
        raise AssertionError("Admin must not publish a crop Farmers cannot submit.")

    template = (Path(__file__).parents[1] / "templates/procurement_center/schedules/procurement_schedules.html").read_text()
    for crop in SUPPORTED_CROPS:
        assert f"<option>{crop}</option>" in template
    for crop in {"Chilli", "Turmeric", "Other"}:
        assert f"<option>{crop}</option>" not in template


def test_admin_schedule_template_contains_all_renderer_dom_targets():
    from pathlib import Path

    root = Path(__file__).parents[1]
    template = (root / "templates/procurement_center/schedules/procurement_schedules.html").read_text()
    script = (root / "static/procurement_center/js/admin-schedules.js").read_text()

    required_selectors = (
        "data-schedule-list", "data-schedule-cards", "data-schedule-list-empty",
        "data-completed-panel", "data-completed-list", "data-completed-cards",
        "data-completed-empty", "data-schedule-count", "data-completed_count",
        "data-schedule-table-wrap", "data-completed-table-wrap",
        "data-preview-status", "data-preview-capacity",
    )
    for selector in required_selectors:
        assert f"{selector}" in template, f"Missing schedule template target: {selector}"
        assert selector in script, f"Missing schedule script reference: {selector}"