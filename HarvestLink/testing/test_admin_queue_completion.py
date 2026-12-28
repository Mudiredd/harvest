from flask import Flask

import routes.admin_routes as admin_routes


class Result:
    def __init__(self, row=None, rowcount=1):
        self.row = row
        self.rowcount = rowcount

    def fetchone(self):
        return self.row


class QueueCompletionDB:
    def __init__(self, *, approved_kg=1000, received_kg=400):
        self.approved_kg = approved_kg
        self.received_kg = received_kg
        self.mutations = []
        self.rolled_back = False

    def execute(self, query, parameters=()):
        normalized = " ".join(query.split())
        if normalized.startswith("SELECT q.*,slot.procurement_date FROM queue_entries"):
            return Result({
                "id": 91,
                "booking_id": 27,
                "schedule_id": 3,
                "queue_status": "Called",
                "current_position": 1,
                "procurement_date": "2026-12-19",
            })
        if normalized.startswith("SELECT b.booking_request_status"):
            return Result({
                "booking_request_status": "Approved",
                "approved_kg": self.approved_kg,
                "received_kg": self.received_kg,
            })
        self.mutations.append((normalized, parameters))
        raise AssertionError(f"Unexpected query: {normalized}")

    def rollback(self):
        self.rolled_back = True


def test_queue_cannot_be_marked_complete_before_full_approved_quantity_is_received(monkeypatch):
    db = QueueCompletionDB()
    monkeypatch.setattr(admin_routes, "get_db", lambda: db)
    monkeypatch.setattr(admin_routes, "current_admin_context", lambda: {"admin_id": 8, "centre_id": 4})
    app = Flask(__name__)
    app.config.update(TESTING=True, SECRET_KEY="queue-completion-tests")
    app.register_blueprint(admin_routes.admin_bp)
    client = app.test_client()
    with client.session_transaction() as state:
        state["admin_id"] = 8
        state["admin_centre_id"] = 4
        state["admin_csrf_token"] = "test-csrf"

    response = client.post(
        "/procurement-center/api/queue/91/action",
        json={"action": "complete"},
        headers={"X-CSRF-Token": "test-csrf"},
    )

    assert response.status_code == 409
    assert "full approved quantity" in response.json["error"]
    assert db.rolled_back
    assert db.mutations == []
