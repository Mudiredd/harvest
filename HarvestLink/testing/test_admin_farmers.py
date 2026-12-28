from flask import Flask

import routes.admin_routes as admin_routes


class Result:
    def __init__(self, rows):
        self.rows = rows

    def fetchall(self):
        return self.rows


class ProcurementFarmersDB:
    def __init__(self, rows):
        self.rows = rows
        self.query = ""
        self.parameters = ()

    def execute(self, query, parameters=()):
        self.query = " ".join(query.split())
        self.parameters = parameters
        return Result(self.rows)


def make_client(monkeypatch, db):
    monkeypatch.setattr(admin_routes, "get_db", lambda: db)
    monkeypatch.setattr(admin_routes, "current_admin_context", lambda: {"admin_id": 9, "centre_id": 6})
    app = Flask(__name__)
    app.config.update(TESTING=True, SECRET_KEY="admin-farmers-test")
    app.register_blueprint(admin_routes.admin_bp)
    client = app.test_client()
    with client.session_transaction() as state:
        state["admin_id"] = 9
        state["admin_centre_id"] = 6
        state["admin_csrf_token"] = "test-csrf"
    return client


def booking_row(farmer_id, booking_id, *, date, request_status, procurement_status="Waiting for Approval"):
    return {
        "farmer_id": farmer_id,
        "farmer_name": f"Farmer {farmer_id}",
        "mobile": f"98765432{farmer_id:02d}",
        "village": "Greenfield",
        "district": "Rangareddy",
        "booking_id": booking_id,
        "public_ref": f"BK-{booking_id}",
        "created_at": f"2026-12-{booking_id:02d} 10:00:00",
        "booking_request_status": request_status,
        "status": "Completed" if procurement_status == "Completed" else "Confirmed",
        "procurement_status": procurement_status,
        "procurement_date": date,
    }


def test_farmers_api_returns_only_distinct_farmers_with_centre_booking_history(monkeypatch):
    rows = [
        booking_row(12, 102, date="2026-12-22", request_status="Approved"),
        booking_row(12, 101, date="2026-12-20", request_status="Pending"),
        # A duplicate join row must not inflate farmer or booking counts.
        booking_row(12, 102, date="2026-12-22", request_status="Approved"),
        booking_row(18, 103, date="2026-12-18", request_status="Rejected", procurement_status="Rejected"),
        booking_row(27, 104, date="2026-12-21", request_status="Approved", procurement_status="Completed"),
    ]
    db = ProcurementFarmersDB(rows)
    response = make_client(monkeypatch, db).get("/procurement-center/api/farmers")

    assert response.status_code == 200
    payload = response.get_json()
    farmers = payload["farmers"]
    assert [farmer["id"] for farmer in farmers] == [12, 18, 27]
    assert farmers[0]["booking_count"] == 2
    assert farmers[0]["latest_procurement_date"] == "2026-12-22"
    assert farmers[0]["latest_booking_status"] == "Approved"
    assert farmers[0]["mobile"] == "9876543212"
    assert farmers[0]["village"] == "Greenfield"
    assert farmers[0]["district"] == "Rangareddy"
    assert farmers[2]["latest_booking_status"] == "Completed"
    assert payload["summary"] == {
        "farmer_count": 3,
        "booking_count": 4,
        "status_counts": {"Pending": 1, "Approved": 1, "Rejected": 1, "Completed": 1},
    }
    assert "JOIN submissions AS submission" in db.query
    assert "JOIN procurement_slot_schedules AS slot" in db.query
    assert "WHERE slot.centre_id=?" in db.query
    assert db.parameters == (6,)


def test_registered_farmer_without_any_centre_booking_is_excluded(monkeypatch):
    db = ProcurementFarmersDB([])
    response = make_client(monkeypatch, db).get("/procurement-center/api/farmers")

    assert response.status_code == 200
    assert response.get_json() == {
        "farmers": [],
        "summary": {
            "farmer_count": 0,
            "booking_count": 0,
            "status_counts": {"Pending": 0, "Approved": 0, "Rejected": 0, "Completed": 0},
        },
    }
    assert db.parameters == (6,)
