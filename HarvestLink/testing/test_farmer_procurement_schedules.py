import base64
import json

import routes.farmer_routes as farmer_routes
from flask import Flask


class Result:
    def __init__(self, rows=None, rowcount=1):
        self.rows = rows or []
        self.rowcount = rowcount

    def fetchone(self):
        return self.rows[0] if self.rows else None

    def fetchall(self):
        return self.rows


class ScheduleDB:
    def __init__(self):
        self.preferred_date = "2026-12-22"
        self.submission = {
            "id": 51, "farmer_id": 17, "crop_name": "Wheat", "crop_variety": "HD-2967",
            "preferred_date": self.preferred_date, "preferred_from_date": self.preferred_date,
            "quantity_unit": "Quintal", "quantity": 50, "booked_quantity_kg": 0,
            "submission_status": "Awaiting Schedule Selection",
        }
        self.slots = [
            {
                "id": 71, "public_ref": "SCH-71", "schedule_group_ref": "GROUP-1",
                "schedule_title": "Paddy Procurement", "description": "", "required_quantity_kg": 3000,
                "centre_id": 6, "crop_name": "Paddy", "crop_variety": "Common",
                "procurement_date": self.preferred_date, "start_time": "09:00", "end_time": "11:00",
                "capacity_kg": 2000, "status": "Open", "quantity_unit": "Quintal", "instructions": "",
                "centre_name": "Centre A", "approved_kg": 500, "daily_approved_kg": 900,
                "daily_capacity_kg": 3000,
            },
            {
                "id": 72, "public_ref": "SCH-72", "schedule_group_ref": "GROUP-2",
                "schedule_title": "Wheat Procurement", "description": "", "required_quantity_kg": 2000,
                "centre_id": 6, "crop_name": "Wheat", "crop_variety": "", "procurement_date": self.preferred_date,
                "start_time": "10:00", "end_time": "12:00", "capacity_kg": 2000, "status": "Open",
                "quantity_unit": "Quintal", "instructions": "", "centre_name": "Centre A",
                "approved_kg": 0, "daily_approved_kg": 0, "daily_capacity_kg": 2000,
            },
            {
                "id": 73, "public_ref": "SCH-73", "schedule_group_ref": "GROUP-3",
                "schedule_title": "Paddy Full", "description": "", "required_quantity_kg": 1000,
                "centre_id": 6, "crop_name": "Paddy", "crop_variety": "Common",
                "procurement_date": self.preferred_date, "start_time": "13:00", "end_time": "14:00",
                "capacity_kg": 1000, "status": "Open", "quantity_unit": "Quintal", "instructions": "",
                "centre_name": "Centre A", "approved_kg": 1000, "daily_approved_kg": 3000,
                "daily_capacity_kg": 3000,
            },
        ]
        self.updated_values = None

    def execute(self, query, parameters=()):
        normalized = " ".join(query.split())
        if "FROM submissions WHERE id=? AND farmer_id=?" in normalized:
            return Result([dict(self.submission)] if parameters == (51, 17) else [])
        if normalized.startswith("SELECT crop_name, COALESCE(preferred_date, preferred_from_date)"):
            if parameters == (51, 17):
                return Result([{
                    "crop_name": self.submission["crop_name"],
                    "preferred_date": self.submission["preferred_date"],
                }])
            return Result([])
        if normalized.startswith("SELECT id FROM submissions WHERE id=? AND farmer_id=?"):
            return Result([{"id": 51}] if parameters == (51, 17) else [])
        if normalized.startswith("SELECT id, crop_name, crop_variety, preferred_date") and "ORDER BY created_at DESC" in normalized:
            if parameters == (17,):
                return Result([dict(self.submission)])
            return Result([])
        if "FROM submissions WHERE farmer_id = ? AND submission_status IN" in normalized:
            if parameters == (17,):
                return Result([dict(self.submission)])
            return Result([])
        if "FROM submissions WHERE farmer_id = ? ORDER BY id DESC LIMIT 1" in normalized:
            if parameters == (17,):
                return Result([dict(self.submission)])
            return Result([])
        if "SELECT id, crop_name, submission_status" in normalized:
            if parameters == (51, 17):
                return Result([dict(self.submission)])
            return Result([])
        if "FROM procurement_slot_schedules s JOIN procurement_centres c" in normalized and "AND s.crop_name=? AND s.procurement_date=?" in normalized:
            crop_name, preferred_date, today, deadline_today = parameters
            rows = [dict(slot) for slot in self.slots
                    if slot["crop_name"] == crop_name and slot["procurement_date"] == preferred_date
                    and slot["procurement_date"] >= today and slot["procurement_date"] >= deadline_today]
            return Result(rows)
        if normalized.startswith("UPDATE submissions SET preferred_date="):
            self.updated_values = parameters
            if parameters[3] != 51 or parameters[4] != 17:
                return Result(rowcount=0)
            self.preferred_date = parameters[0]
            self.submission["preferred_date"] = parameters[0]
            self.submission["preferred_from_date"] = parameters[0]
            return Result(rowcount=1)
        if normalized.startswith("SELECT crop_name FROM submissions"):
            if parameters == (51, 17):
                return Result([{"crop_name": self.submission["crop_name"]}])
            return Result([])
        if "SELECT s.schedule_group_ref, MAX(s.schedule_title)" in normalized:
            return Result([])
        if normalized.startswith("SELECT DISTINCT s.crop_name FROM procurement_slot_schedules"):
            preferred_date = parameters[0]
            crops = []
            for slot in self.slots:
                if slot["procurement_date"] == preferred_date and slot["crop_name"] not in crops:
                    remaining = farmer_routes._remaining_capacity_kg(
                        slot["capacity_kg"], slot["approved_kg"], slot["daily_capacity_kg"], slot["daily_approved_kg"]
                    )
                    if remaining > 0:
                        crops.append(slot["crop_name"])
            return Result([{"crop_name": crop} for crop in sorted(crops)])
        raise AssertionError(f"Unexpected query: {normalized}")

    def commit(self):
        pass

    def rollback(self):
        pass

    def transaction(self):
        from contextlib import nullcontext
        return nullcontext(self)


def make_app(monkeypatch, db):
    monkeypatch.setattr(farmer_routes, "get_db", lambda: db)
    app = Flask(
        __name__,
        template_folder="../templates",
        static_folder="../static",
    )
    app.config.update(TESTING=True, SECRET_KEY="farmer-schedule-test")
    app.register_blueprint(farmer_routes.farmer_bp, url_prefix="/farmer")
    app.add_url_rule(
        "/assets/library/<path:asset_path>",
        endpoint="asset_library",
        view_func=lambda asset_path: "",
    )

    @app.context_processor
    def inject_csrf():
        return {"csrf_token": "test-csrf"}

    with app.test_client() as client:
        with client.session_transaction() as state:
            state["farmer_id"] = "17"
        yield client


def test_preferred_date_defaults_to_owned_submission_and_only_matching_available_slots(monkeypatch):
    db = ScheduleDB()
    client = next(make_app(monkeypatch, db))

    response = client.get("/farmer/schedule")

    assert response.status_code == 200
    assert b'value="2026-12-22"' in response.data
    assert b"Wheat Procurement" in response.data
    assert b"Paddy Procurement" not in response.data
    assert b'<option value="Wheat" selected>Wheat</option>' in response.data
    assert b'<option value="Paddy">Paddy</option>' not in response.data
    assert b'data-schedule-empty hidden' in response.data
    assert b"20.00 Quintal" in response.data


def test_alternative_date_updates_owned_submission_and_returns_slots(monkeypatch):
    db = ScheduleDB()
    client = next(make_app(monkeypatch, db))

    response = client.post(
        "/farmer/crops/51/preferred-date",
        json={"preferred_date": "2026-12-23"},
    )

    assert response.status_code == 200
    assert response.json["preferred_date"] == "2026-12-23"
    assert response.json["slots"] == []
    assert db.updated_values == ("2026-12-23", "2026-12-23", "2026-12-23", 51, 17)


def test_alternative_unavailable_date_message_is_rendered(monkeypatch):
    db = ScheduleDB()
    db.preferred_date = "2026-12-23"
    db.submission["preferred_date"] = "2026-12-23"
    db.submission["preferred_from_date"] = "2026-12-23"
    client = next(make_app(monkeypatch, db))

    response = client.get("/farmer/schedule?submission_id=51")

    assert response.status_code == 200
    assert b"No procurement schedules available for this date" in response.data


def test_crop_schedule_api_returns_only_owned_submission_match(monkeypatch):
    db = ScheduleDB()
    client = next(make_app(monkeypatch, db))

    response = client.get(
        "/farmer/api/schedules?submission_id=51&preferred_date=2026-12-22&crop_name=Wheat"
    )

    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    assert response.json["selected_crop"] == "Wheat"
    assert [slot["crop_name"] for slot in response.json["slots"]] == ["Wheat"]


def test_crop_schedule_api_rejects_mismatched_crop_and_other_farmer_submission(monkeypatch):
    db = ScheduleDB()
    client = next(make_app(monkeypatch, db))

    mismatched = client.get(
        "/farmer/api/schedules?submission_id=51&preferred_date=2026-12-22&crop_name=Paddy"
    )
    assert mismatched.status_code == 409

    with client.session_transaction() as state:
        state["farmer_id"] = "99"
    not_owned = client.get(
        "/farmer/api/schedules?submission_id=51&preferred_date=2026-12-22&crop_name=Wheat"
    )
    assert not_owned.status_code == 404


def test_schedule_realtime_token_is_limited_to_owned_submission_filter(monkeypatch):
    db = ScheduleDB()
    client = next(make_app(monkeypatch, db))
    client.application.config.update(
        SUPABASE_REALTIME_URL="https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY="sb_publishable_test",
        SUPABASE_JWT_SECRET="test-signing-secret",
    )

    response = client.get(
        "/farmer/api/schedule-realtime-token?submission_id=51&preferred_date=2026-12-22&crop_name=Wheat"
    )

    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    payload = response.json["token"].split(".")[1]
    claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
    assert claims["app_metadata"] == {
        "harvestlink_scope": "farmer",
        "farmer_id": 17,
        "schedule_date": "2026-12-22",
        "crop_name": "Wheat",
    }

    wrong_filter = client.get(
        "/farmer/api/schedule-realtime-token?submission_id=51&preferred_date=2026-12-23&crop_name=Wheat"
    )
    assert wrong_filter.status_code == 409


def test_preferred_date_endpoint_is_owner_scoped_and_validates_date(monkeypatch):
    db = ScheduleDB()
    client = next(make_app(monkeypatch, db))

    with client.session_transaction() as state:
        state["farmer_id"] = "99"
    response = client.post("/farmer/crops/51/preferred-date", json={"preferred_date": "2026-12-23"})
    assert response.status_code == 404

    with client.session_transaction() as state:
        state["farmer_id"] = "17"
    response = client.post("/farmer/crops/51/preferred-date", json={"preferred_date": "not-a-date"})
    assert response.status_code == 400


def test_approved_only_slot_capacity_calculation_does_not_count_pending(monkeypatch):
    assert farmer_routes._remaining_capacity_kg(2000, 500, 3000, 900) == 1500
    assert farmer_routes._remaining_capacity_kg(2000, 2000, 3000, 1800) == 0
    assert farmer_routes._remaining_capacity_kg(2000, 0, 1000, 1500) == 0
