from flask import Flask

import routes.admin_routes as admin_routes


class FakeResult:
    def fetchone(self):
        return None


class FakeDB:
    def execute(self, query, parameters=()):
        return FakeResult()


def make_client(monkeypatch):
    monkeypatch.setattr(admin_routes, "get_db", lambda: FakeDB())
    app = Flask(__name__, template_folder="../templates", static_folder="../static")
    app.config.update(TESTING=True, SECRET_KEY="admin-login-test")
    app.register_blueprint(admin_routes.admin_bp)
    app.add_url_rule(
        "/assets/library/<path:asset_path>",
        endpoint="asset_library",
        view_func=lambda asset_path: "",
    )
    app.add_url_rule(
        "/procurement-center/login",
        endpoint="procurement_center_login",
        view_func=lambda: "",
    )
    app.add_url_rule(
        "/procurement-center/register",
        endpoint="procurement_center_register",
        view_func=lambda: "",
    )

    @app.context_processor
    def add_csrf():
        return {"csrf_token": "admin-test-csrf"}

    return app.test_client()


def make_profile_client(monkeypatch, context):
    monkeypatch.setattr(admin_routes, "get_db", lambda: FakeDB())
    monkeypatch.setattr(admin_routes, "current_admin_context", lambda: context)
    app = Flask(__name__)
    app.config.update(TESTING=True, SECRET_KEY="admin-profile-test")
    app.register_blueprint(admin_routes.admin_bp)
    client = app.test_client()
    with client.session_transaction() as state:
        state["admin_id"] = context["admin_id"]
        state["admin_centre_id"] = context["centre_id"]
        state["admin_csrf_token"] = "test-csrf"
    return client


def test_admin_login_json_success_returns_dashboard_only_after_session(monkeypatch):
    client = make_client(monkeypatch)
    monkeypatch.setattr(
        admin_routes,
        "authenticate_admin",
        lambda db, identity, password: {
            "admin_id": 17, "centre_id": 4, "name": "Admin User",
        },
    )

    response = client.post(
        "/procurement-center/login",
        data={"identity": "admin@example.test", "password": "valid", "csrf_token": "admin-test-csrf"},
        headers={"Accept": "application/json"},
    )

    assert response.status_code == 200
    assert response.get_json() == {"redirect_url": "/procurement-center/dashboard"}
    with client.session_transaction() as state:
        assert state["admin_id"] == 17
        assert state["admin_centre_id"] == 4
        assert state["admin_name"] == "Admin User"
        assert state["admin_csrf_token"] == state["csrf_token"]


def test_admin_login_json_failure_returns_existing_message_without_session(monkeypatch):
    client = make_client(monkeypatch)
    monkeypatch.setattr(admin_routes, "authenticate_admin", lambda db, identity, password: None)

    response = client.post(
        "/procurement-center/login",
        data={"identity": "admin@example.test", "password": "bad", "csrf_token": "admin-test-csrf"},
        headers={"Accept": "application/json"},
    )

    assert response.status_code == 401
    assert "Email or password is incorrect" in response.get_json()["error"]
    with client.session_transaction() as state:
        assert "admin_id" not in state


def test_admin_login_html_failure_still_renders_existing_error(monkeypatch):
    client = make_client(monkeypatch)
    monkeypatch.setattr(admin_routes, "authenticate_admin", lambda db, identity, password: None)

    response = client.post(
        "/procurement-center/login",
        data={"identity": "admin@example.test", "password": "bad", "csrf_token": "admin-test-csrf"},
    )

    assert response.status_code == 401
    assert b'class="admin-auth-error visible"' in response.data
    assert b"Email or password is incorrect" in response.data


def test_profile_get_returns_only_current_admin_and_centre(monkeypatch):
    profiles = [
        {
            "admin_id": 8, "name": "Archana", "email": "archana@admin.com",
            "centre_id": 8, "role": "centre_admin", "centre_code": "CENTRE-001",
            "centre_name": "M.G.R", "centre_address": "Koyambedu, Chennai, Tamil Nadu",
            "centre_phone": "9876543210",
        },
        {
            "admin_id": 9, "name": "Prathyusha", "email": "prathyusha@admin.com",
            "centre_id": 9, "role": "centre_admin", "centre_code": "CENTRE-002",
            "centre_name": "R.G.M", "centre_address": "Koyambedu, Chennai, Tamil Nadu",
            "centre_phone": "9876543201",
        },
    ]

    for own, other in zip(profiles, reversed(profiles)):
        response = make_profile_client(monkeypatch, own).get("/procurement-center/api/profile")
        assert response.status_code == 200
        payload = response.get_json()
        assert payload["admin_id"] == own["admin_id"]
        assert payload["name"] == own["name"]
        assert payload["email"] == own["email"]
        assert payload["centre_id"] == own["centre_id"]
        assert payload["centre_code"] == own["centre_code"]
        assert payload["centre_name"] == own["centre_name"]
        assert payload["centre_address"] == own["centre_address"]
        assert payload["mobile"] == own["centre_phone"]
        assert payload["designation"] == "Centre Admin"
        assert other["email"] not in str(payload)
        assert response.headers["Cache-Control"] == "no-store"