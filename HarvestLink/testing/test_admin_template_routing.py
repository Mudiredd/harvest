from pathlib import Path

from dotenv import load_dotenv
from jinja2 import nodes
from flask import session

from app import app as harvest_app
from database.database import get_db
from services.admin_auth_service import resolve_admin_context


ACCOUNTS = (
    (8, 8, "Archana", "archana@admin.com", "M.G.R", "CENTRE-001"),
    (9, 9, "Prathyusha", "prathyusha@admin.com", "R.G.M", "CENTRE-002"),
)


def test_all_admin_template_url_for_endpoints_are_registered():
    template_root = Path(harvest_app.template_folder)
    referenced = set()
    templates = sorted((template_root / "procurement_center").rglob("*.html"))

    for template_path in templates:
        ast = harvest_app.jinja_env.parse(template_path.read_text(encoding="utf-8"))
        for call in ast.find_all(nodes.Call):
            if (
                isinstance(call.node, nodes.Name)
                and call.node.name == "url_for"
                and call.args
                and isinstance(call.args[0], nodes.Const)
            ):
                referenced.add(call.args[0].value)

    assert templates
    assert referenced <= set(harvest_app.view_functions)


def test_admin_portal_routes_render_and_remain_centre_scoped(monkeypatch):
    load_dotenv(Path(harvest_app.root_path) / ".env")
    monkeypatch.setitem(harvest_app.config, "TESTING", True)
    client = harvest_app.test_client()
    page_routes = (
        "/procurement-center/dashboard",
        "/procurement-center/farmers",
        "/procurement-center/schedules",
        "/procurement-center/bookings",
        "/procurement-center/tokens",
        "/procurement-center/queue",
        "/procurement-center/procurement",
        "/procurement-center/reports",
        "/procurement-center/rescheduling",
        "/procurement-center/profile",
        "/procurement-center/reset-password",
    )

    for admin_id, centre_id, name, email, centre_name, centre_code in ACCOUNTS:
        with client.session_transaction() as state:
            state.clear()
            state.update(
                admin_id=admin_id,
                admin_centre_id=centre_id,
                admin_csrf_token="admin-route-test-csrf",
                csrf_token="admin-route-test-csrf",
            )

        for path in page_routes:
            response = client.get(path)
            assert response.status_code == 200, (email, path, response.status_code)
            if path == "/procurement-center/profile":
                assert name.encode() in response.data
                assert centre_name.encode() in response.data
                assert centre_code.encode() in response.data
            if path == "/procurement-center/dashboard":
                assert name.encode() in response.data
                assert centre_name.encode() in response.data

        profile_response = client.get("/procurement-center/api/profile")
        assert profile_response.status_code == 200
        profile = profile_response.get_json()
        assert profile["admin_id"] == admin_id
        assert profile["name"] == name
        assert profile["email"] == email
        assert profile["centre_id"] == centre_id
        assert profile["centre_name"] == centre_name
        assert profile["centre_code"] == centre_code

        with harvest_app.test_request_context():
            session["admin_id"] = admin_id
            session["admin_centre_id"] = centre_id
            scoped_context = resolve_admin_context(get_db(), admin_id)
        assert scoped_context["centre_id"] == centre_id


def test_admin_page_routes_have_no_duplicate_path_and_method_pairs():
    seen = {}
    for rule in harvest_app.url_map.iter_rules():
        if not rule.rule.startswith("/procurement-center/"):
            continue
        for method in rule.methods - {"HEAD", "OPTIONS"}:
            key = (rule.rule, method)
            seen.setdefault(key, []).append(rule.endpoint)
    assert {key: endpoints for key, endpoints in seen.items() if len(endpoints) > 1} == {}


def test_admin_navigation_urls_are_url_map_destinations():
    adapter = harvest_app.url_map.bind("localhost")
    expected = {
        "admin.dashboard": "/procurement-center/dashboard",
        "procurement_center_manage_farmers": "/procurement-center/farmers",
        "procurement_center_schedules": "/procurement-center/schedules",
        "procurement_center_bookings": "/procurement-center/bookings",
        "procurement_center_tokens": "/procurement-center/tokens",
        "procurement_center_queue": "/procurement-center/queue",
        "admin.procurement_update_page": "/procurement-center/procurement",
        "procurement_center_rescheduling": "/procurement-center/rescheduling",
        "procurement_center_reports": "/procurement-center/reports",
        "admin.profile": "/procurement-center/profile",
        "admin.reset_password": "/procurement-center/reset-password",
    }
    for endpoint, path in expected.items():
        assert adapter.build(endpoint) == path