import routes.farmer_routes as farmer_routes
from flask import Flask


class FakeResult:
    def __init__(self, rows=None):
        self.rows = rows if isinstance(rows, list) else ([rows] if rows is not None else [{"id": 73}])

    def fetchone(self):
        return self.rows[0] if self.rows else None

    def fetchall(self):
        return self.rows


class FakeDB:
    def __init__(self):
        self.insert_query = None
        self.insert_parameters = None
        self.committed = False
        self.rolled_back = False

    def execute(self, query, parameters=()):
        self.insert_query = " ".join(query.split())
        self.insert_parameters = parameters
        return FakeResult()

    def commit(self):
        self.committed = True

    def rollback(self):
        self.rolled_back = True


def make_client(monkeypatch, db):
    monkeypatch.setattr(farmer_routes, "get_db", lambda: db)
    app = Flask(__name__, template_folder="../templates", static_folder="../static")
    app.config.update(TESTING=True, SECRET_KEY="farmer-registration-test")
    app.register_blueprint(farmer_routes.farmer_bp, url_prefix="/farmer")
    app.add_url_rule(
        "/assets/library/<path:asset_path>",
        endpoint="asset_library",
        view_func=lambda asset_path: "",
    )

    @app.context_processor
    def inject_csrf():
        return {"csrf_token": "test-csrf"}

    return app.test_client()


def registration_form():
    return {
        "name": "Test Farmer",
        "mobile": "9876543210",
        "village": "Greenfield",
        "district": "North",
        "password": "valid-passphrase",
        "csrf_token": "test-csrf",
    }


def login_form(**overrides):
    return {
        "mobile": "9876543210",
        "password": "valid-passphrase",
        "csrf_token": "test-csrf",
        **overrides,
    }


def test_successful_farmer_login_redirects_to_dashboard_even_with_tokens_next(monkeypatch):
    client = make_client(monkeypatch, FakeDB())
    monkeypatch.setattr(
        farmer_routes,
        "authenticate_farmer",
        lambda mobile, password: {"id": "73", "name": "Test Farmer"},
    )

    response = client.post(
        "/farmer/login",
        data=login_form(next="/farmer/tokens"),
    )

    assert response.status_code == 302
    assert response.headers["Location"].endswith("/farmer/")
    with client.session_transaction() as state:
        assert state["farmer_id"] == "73"
        assert state["farmer_name"] == "Test Farmer"


def test_farmer_login_json_authenticates_before_returning_success(monkeypatch):
    client = make_client(monkeypatch, FakeDB())
    monkeypatch.setattr(
        farmer_routes,
        "authenticate_farmer",
        lambda mobile, password: {"id": "73", "name": "Test Farmer"}
        if mobile == "9876543210" and password == "valid-passphrase" else None,
    )

    response = client.post(
        "/farmer/login",
        data=login_form(),
        headers={"Accept": "application/json"},
    )

    assert response.status_code == 200
    assert response.get_json() == {"redirect_url": "/farmer/"}
    with client.session_transaction() as state:
        assert state["farmer_id"] == "73"
        assert state["farmer_name"] == "Test Farmer"


def test_farmer_login_json_failure_returns_existing_error_without_session(monkeypatch):
    client = make_client(monkeypatch, FakeDB())
    monkeypatch.setattr(farmer_routes, "authenticate_farmer", lambda mobile, password: None)

    response = client.post(
        "/farmer/login",
        data=login_form(),
        headers={"Accept": "application/json"},
    )

    assert response.status_code == 401
    assert response.get_json() == {"error": "Those test credentials were not accepted."}
    with client.session_transaction() as state:
        assert "farmer_id" not in state


def test_digital_tokens_still_requires_explicit_navigation_after_login(monkeypatch):
    client = make_client(monkeypatch, FakeDB())
    monkeypatch.setattr(farmer_routes, "_load_farmer_tokens", lambda: [])
    monkeypatch.setattr(
        farmer_routes,
        "authenticate_farmer",
        lambda mobile, password: {"id": "73", "name": "Test Farmer"},
    )

    login_response = client.post("/farmer/login", data=login_form())
    tokens_response = client.get("/farmer/tokens")

    assert login_response.status_code == 302
    assert login_response.headers["Location"].endswith("/farmer/")
    assert tokens_response.status_code == 200
    assert b"Digital Tokens" in tokens_response.data


def test_farmer_profile_renders_real_session_data_and_keeps_post_forms(monkeypatch):
    class ProfileDB(FakeDB):
        def execute(self, query, parameters=()):
            normalized = " ".join(query.split())
            assert normalized.startswith(
                "SELECT id, name, phone, village, district, created_at FROM farmers"
            )
            assert parameters == (73,)
            return FakeResult({
                "id": 73,
                "name": "Asha Farmer",
                "phone": "9876543210",
                "village": "Greenfield",
                "district": "North District",
                "created_at": "2025-03-12",
            })

    client = make_client(monkeypatch, ProfileDB())
    with client.session_transaction() as state:
        state["farmer_id"] = "73"

    response = client.get("/farmer/profile")
    body = response.get_data(as_text=True)

    assert response.status_code == 200
    assert "Asha Farmer" in body
    assert "9876543210" in body
    assert "Greenfield" in body
    assert "North District" in body
    assert "2025-03-12" in body
    assert 'action="/farmer/profile/edit" method="post"' in body
    assert 'action="/farmer/profile/password" method="post"' in body
    assert 'action="/farmer/profile/logout" method="post"' in body
    assert body.count('name="csrf_token"') == 3
    assert 'name="new_password" type="password" minlength="8"' in body
    assert 'name="confirm_password" type="password" minlength="8"' in body


def test_registration_page_is_single_step_and_has_no_firebase_or_otp_script(monkeypatch):
    client = make_client(monkeypatch, FakeDB())

    response = client.get("/farmer/register")
    body = response.get_data(as_text=True)

    assert response.status_code == 200
    assert 'method="post" action="/farmer/register"' in body
    assert ">Register</button>" in body
    assert "farmer-registration-otp.js" not in body
    assert "Send OTP" not in body
    assert "firebase" not in body.lower()
    assert client.get("/farmer/verify-otp").status_code == 404


def test_direct_registration_validates_mobile_and_password_without_database_write(monkeypatch):
    db = FakeDB()
    client = make_client(monkeypatch, db)
    invalid_mobile = registration_form()
    invalid_mobile["mobile"] = "123"

    mobile_response = client.post("/farmer/register", data=invalid_mobile)
    invalid_password = registration_form()
    invalid_password["password"] = "short"
    password_response = client.post("/farmer/register", data=invalid_password)

    assert mobile_response.status_code == 400
    assert b"valid 10-digit mobile number" in mobile_response.data
    assert password_response.status_code == 400
    assert b"at least 8 characters" in password_response.data
    assert db.insert_query is None
    assert not db.committed


def test_direct_registration_creates_farmer_and_starts_session_without_otp(monkeypatch):
    db = FakeDB()
    client = make_client(monkeypatch, db)

    response = client.post("/farmer/register", data=registration_form())

    assert response.status_code == 302
    assert response.headers["Location"].endswith("/farmer/")
    assert db.insert_query is not None
    assert "INSERT INTO farmers (name, phone, village, district, password_hash)" in db.insert_query
    assert "phone_verified" not in db.insert_query
    assert db.insert_parameters[:4] == ("Test Farmer", "9876543210", "Greenfield", "North")
    assert db.insert_parameters[4] != "valid-passphrase"
    assert db.committed
    with client.session_transaction() as state:
        assert state["farmer_id"] == "73"
        assert state["farmer_name"] == "Test Farmer"


def test_dashboard_hides_completed_crop_balances_and_renders_responsive_header(monkeypatch):
    db = FakeDB()
    dashboard_queries = iter([
        [
            {
                "id": 5,
                "crop_name": "Paddy",
                "crop_variety": "Common",
                "quantity": 20,
                "quantity_unit": "Quintal",
                "preferred_date": "2026-12-28",
                "preferred_from_date": None,
                "preferred_to_date": None,
                "preferred_centre": "Centre A",
                "submission_status": "Approved",
                "reference": "SUB-5",
                "booked_quantity_kg": 2000,
                "can_manage": False,
                "has_booking": True,
                "action_booking_ref": "BKG-5",
                "action_booking_status": "Approved",
                "action_procurement_status": "Waiting in Queue",
                "action_token_status": "Active",
            },
            {
                "id": 6,
                "crop_name": "Wheat",
                "crop_variety": None,
                "quantity": 10,
                "quantity_unit": "Quintal",
                "preferred_date": None,
                "preferred_from_date": None,
                "preferred_to_date": None,
                "preferred_centre": None,
                "submission_status": "Awaiting Schedule Selection",
                "reference": "SUB-6",
                "booked_quantity_kg": 0,
                "can_manage": True,
                "has_booking": False,
                "action_booking_ref": None,
                "action_booking_status": None,
                "action_procurement_status": None,
                "action_token_status": None,
            },
        ],
        {"completed_kg": 2000, "active_approved_kg": 0},
        {"completed_kg": 0, "active_approved_kg": 500},
    ])

    class DashboardDB(FakeDB):
        def execute(self, query, parameters=()):
            normalized = " ".join(query.split())
            if normalized.startswith("SELECT name FROM farmers"):
                return FakeResult({"name": "Test Farmer"})
            if normalized.startswith("SELECT id, crop_name, crop_variety"):
                return FakeResult(next(dashboard_queries))
            if "AS completed_kg" in normalized and "AS active_approved_kg" in normalized:
                return FakeResult(next(dashboard_queries))
            if "FROM digital_tokens AS t" in normalized:
                return FakeResult([])
            if "FROM booking_reschedule_requests AS r" in normalized:
                return FakeResult([])
            raise AssertionError(f"Unexpected dashboard query: {normalized}")

    client = make_client(monkeypatch, DashboardDB())
    with client.session_transaction() as state:
        state["farmer_id"] = "73"

    response = client.get("/farmer/")
    body = response.get_data(as_text=True)

    assert response.status_code == 200
    assert "dashboard-header-actions" in body
    assert "Welcome back" in body
    assert "SUB-5" in body
    assert "SUB-6" in body
    assert body.count('class="crop-action-button crop-action-schedules"') == 2
    assert "View schedules" in body
    assert "Download Your Token" in body
    assert "/farmer/tokens/BKG-5" in body
    assert "My Bookings" not in body.split('class="submitted-crop-card"', 1)[1].split('</article>', 1)[0]
    assert "Edit details" in body
    assert "Delete crop" in body
    assert "Changes are locked because booking or processing has started." in body
    assert "Approved &amp; Remaining Crops" in body
    approval_section = body.split('class="dashboard-approval-section"', 1)[1]
    assert "SUB-6" in approval_section
    assert "SUB-5" not in approval_section
    assert "5 Quintal" in approval_section
    assert approval_section.count('class="crop-progress-card"') == 1


def test_dashboard_pending_booking_uses_booking_link_and_shows_lock_notice(monkeypatch):
    db = FakeDB()
    submission = {
        "id": 88, "crop_name": "Maize", "crop_variety": None, "quantity": 8,
        "quantity_unit": "Quintal", "preferred_date": "2026-12-28",
        "preferred_from_date": None, "preferred_to_date": None,
        "preferred_centre": None, "submission_status": "Booking Request Pending",
        "reference": "SUB-88", "booked_quantity_kg": 0, "can_manage": False,
        "has_booking": True, "action_booking_ref": "BKG-PENDING-88",
        "action_booking_status": "Pending", "action_procurement_status": "Waiting for Approval",
        "action_token_status": None,
    }

    class PendingDashboardDB(FakeDB):
        def execute(self, query, parameters=()):
            normalized = " ".join(query.split())
            if normalized.startswith("SELECT name FROM farmers"):
                return FakeResult({"name": "Test Farmer"})
            if normalized.startswith("SELECT id, crop_name, crop_variety"):
                return FakeResult([submission])
            if "AS completed_kg" in normalized and "AS active_approved_kg" in normalized:
                return FakeResult({"completed_kg": 0, "active_approved_kg": 0})
            if "FROM digital_tokens AS t" in normalized or "FROM booking_reschedule_requests AS r" in normalized:
                return FakeResult([])
            raise AssertionError(f"Unexpected dashboard query: {normalized}")

    client = make_client(monkeypatch, PendingDashboardDB())
    with client.session_transaction() as state:
        state["farmer_id"] = "73"
    body = client.get("/farmer/").get_data(as_text=True)
    card = body.split('class="submitted-crop-card"', 1)[1].split("</article>", 1)[0]

    assert "My Bookings" in card
    assert "booking_ref=BKG-PENDING-88" in card
    assert "Changes are locked because booking or processing has started." in card
    assert "View schedules" not in card
    assert "Edit details" not in card
    assert "Delete crop" not in card


def test_dashboard_new_submission_without_booking_never_shows_lock_note(monkeypatch):
    submission = {
        "id": 89, "crop_name": "Wheat", "crop_variety": None, "quantity": 3,
        "quantity_unit": "Quintal", "preferred_date": None,
        "preferred_from_date": None, "preferred_to_date": None,
        "preferred_centre": None, "submission_status": "Awaiting Schedule Selection",
        "reference": "SUB-89", "booked_quantity_kg": 0, "can_manage": True,
        "has_booking": False, "action_booking_ref": None,
        "action_booking_status": None, "action_procurement_status": None,
        "action_token_status": None,
    }

    class NewCropDashboardDB(FakeDB):
        def execute(self, query, parameters=()):
            normalized = " ".join(query.split())
            if normalized.startswith("SELECT name FROM farmers"):
                return FakeResult({"name": "Test Farmer"})
            if normalized.startswith("SELECT id, crop_name, crop_variety"):
                return FakeResult([submission])
            if "AS completed_kg" in normalized and "AS active_approved_kg" in normalized:
                return FakeResult({"completed_kg": 0, "active_approved_kg": 0})
            if "FROM digital_tokens AS t" in normalized or "FROM booking_reschedule_requests AS r" in normalized:
                return FakeResult([])
            raise AssertionError(f"Unexpected dashboard query: {normalized}")

    client = make_client(monkeypatch, NewCropDashboardDB())
    with client.session_transaction() as state:
        state["farmer_id"] = "73"
    body = client.get("/farmer/").get_data(as_text=True)
    card = body.split('class="submitted-crop-card"', 1)[1].split("</article>", 1)[0]

    assert "View schedules" in card
    assert "Edit details" in card
    assert "Delete crop" in card
    assert "Changes are locked because booking or processing has started." not in card


def test_dashboard_processing_booking_keeps_lock_and_uses_its_token(monkeypatch):
    submission = {
        "id": 90, "crop_name": "Cotton", "crop_variety": None, "quantity": 4,
        "quantity_unit": "Quintal", "preferred_date": "2026-12-29",
        "preferred_from_date": None, "preferred_to_date": None,
        "preferred_centre": "Centre B", "submission_status": "Booked",
        "reference": "SUB-90", "booked_quantity_kg": 400, "can_manage": False,
        "has_booking": True, "action_booking_ref": "BKG-PROCESSING-90",
        "action_booking_status": "Approved", "action_procurement_status": "Partially Procured",
        "action_token_status": "Used",
    }

    class ProcessingDashboardDB(FakeDB):
        def execute(self, query, parameters=()):
            normalized = " ".join(query.split())
            if normalized.startswith("SELECT name FROM farmers"):
                return FakeResult({"name": "Test Farmer"})
            if normalized.startswith("SELECT id, crop_name, crop_variety"):
                return FakeResult([submission])
            if "AS completed_kg" in normalized and "AS active_approved_kg" in normalized:
                return FakeResult({"completed_kg": 0, "active_approved_kg": 0})
            if "FROM digital_tokens AS t" in normalized or "FROM booking_reschedule_requests AS r" in normalized:
                return FakeResult([])
            raise AssertionError(f"Unexpected dashboard query: {normalized}")

    client = make_client(monkeypatch, ProcessingDashboardDB())
    with client.session_transaction() as state:
        state["farmer_id"] = "73"
    body = client.get("/farmer/").get_data(as_text=True)
    card = body.split('class="submitted-crop-card"', 1)[1].split("</article>", 1)[0]

    assert "Download Your Token" in card
    assert "/farmer/tokens/BKG-PROCESSING-90" in card
    assert "Changes are locked because booking or processing has started." in card
    assert "View schedules" not in card
    assert "My Bookings" not in card
    assert "Edit details" not in card
    assert "Delete crop" not in card


class CropSubmissionDB(FakeDB):
    def __init__(self):
        super().__init__()
        self.saved_row = None
        self.submission_filter = None
        self.insert_count = 0

    def execute(self, query, parameters=()):
        normalized = " ".join(query.split())
        if normalized.startswith("INSERT INTO submissions"):
            self.insert_count += 1
            self.insert_query = normalized
            self.insert_parameters = parameters
            self.saved_row = {
                "id": 901, "crop_name": parameters[2], "crop_variety": parameters[3],
                "quantity": parameters[4], "preferred_date": parameters[5],
                "preferred_from_date": parameters[6], "preferred_to_date": parameters[7],
                "preferred_centre": parameters[8], "quantity_unit": parameters[10],
                "submission_status": "Awaiting Schedule Selection", "reference": parameters[0],
                "booked_quantity_kg": 0, "has_booking": False,
                "action_booking_ref": None, "action_booking_status": None,
                "action_procurement_status": None, "action_token_status": None,
                "can_manage": True,
            }
            return FakeResult({"id": 901})
        if normalized.startswith("SELECT name FROM farmers"):
            return FakeResult({"name": "Test Farmer"})
        if normalized.startswith("SELECT id, crop_name, crop_variety"):
            self.submission_filter = parameters
            return FakeResult([self.saved_row] if self.saved_row else [])
        if "AS completed_kg" in normalized and "AS active_approved_kg" in normalized:
            return FakeResult({"completed_kg": 0, "active_approved_kg": 0})
        if "FROM digital_tokens AS t" in normalized or "FROM booking_reschedule_requests AS r" in normalized:
            return FakeResult([])
        raise AssertionError(f"Unexpected crop workflow query: {normalized}")


def test_crop_submission_prg_confirmation_ok_loads_saved_crop_on_dashboard(monkeypatch):
    db = CropSubmissionDB()
    client = make_client(monkeypatch, db)
    with client.session_transaction() as state:
        state["farmer_id"] = "73"
    form_page = client.get("/farmer/crops/new")
    form_body = form_page.get_data(as_text=True)
    nonce = form_body.split('name="submission_nonce" value="', 1)[1].split('"', 1)[0]

    crop_form = {
        "crop_name": "Paddy", "crop_variety": "Sona", "quantity": "12.5",
        "quantity_unit": "Quintal", "preferred_centre": "Centre A",
        "preferred_date": "2027-01-15", "notes": "Fresh harvest",
        "submission_nonce": nonce,
    }
    response = client.post("/farmer/crops/new", data=crop_form)

    assert response.status_code == 303
    continue_href = response.headers["Location"]
    assert continue_href.endswith("/farmer/?submission_id=901#submitted-crop-901")
    assert "INSERT INTO submissions" in db.insert_query
    assert "RETURNING id" in db.insert_query
    assert db.insert_parameters[1] == 73
    assert db.insert_parameters[2:5] == ("Paddy", "Sona", 12.5)
    assert db.committed

    duplicate_response = client.post("/farmer/crops/new", data=crop_form)
    assert duplicate_response.status_code == 302
    assert "submitted-crop-901" in duplicate_response.headers["Location"]
    assert db.insert_count == 1

    # Follow the one server response that opens the dashboard with its saved card.
    dashboard = client.get(continue_href)
    dashboard_body = dashboard.get_data(as_text=True)
    assert dashboard.status_code == 200
    assert 'data-crop-saved-dialog' in dashboard_body
    assert 'data-close-crop-saved' in dashboard_body
    assert db.submission_filter == (73,)
    assert 'id="submitted-crop-901"' in dashboard_body
    assert 'id="submitted-crops"' in dashboard_body
    assert 'getElementById("submitted-crop-901")' in dashboard_body
    assert "Paddy" in dashboard_body
    assert "CRP-" in dashboard_body
    assert dashboard.headers["Cache-Control"] == "no-store"


def test_crop_delete_returns_json_without_changing_eligibility_checks(monkeypatch):
    class DeleteDB(FakeDB):
        def __init__(self, rowcount=1, fail=False):
            super().__init__()
            self.rowcount = rowcount
            self.fail = fail

        def execute(self, query, parameters=()):
            self.insert_query = " ".join(query.split())
            self.insert_parameters = parameters
            if self.fail:
                raise RuntimeError("database failure")
            return type("DeleteResult", (), {"rowcount": self.rowcount})()

    db = DeleteDB()
    client = make_client(monkeypatch, db)
    with client.session_transaction() as state:
        state["farmer_id"] = "73"

    response = client.post(
        "/farmer/crops/901/delete",
        data={"csrf_token": "test-csrf"},
        headers={"Accept": "application/json"},
    )

    assert response.status_code == 200
    assert response.get_json() == {"message": "Crop submission deleted.", "submission_id": 901}
    assert db.insert_parameters == (901, 73)
    assert "farmer_id = ?" in db.insert_query
    assert "submission_status = 'Awaiting Schedule Selection'" in db.insert_query
    assert "NOT EXISTS (SELECT 1 FROM procurement_bookings" in db.insert_query
    assert db.committed


def test_crop_delete_json_conflict_and_legacy_redirect_are_preserved(monkeypatch):
    class DeleteDB(FakeDB):
        def __init__(self, rowcount):
            super().__init__()
            self.rowcount = rowcount

        def execute(self, query, parameters=()):
            return type("DeleteResult", (), {"rowcount": self.rowcount})()

    client = make_client(monkeypatch, DeleteDB(rowcount=0))
    with client.session_transaction() as state:
        state["farmer_id"] = "73"

    json_response = client.post(
        "/farmer/crops/901/delete",
        data={"csrf_token": "test-csrf"},
        headers={"Accept": "application/json"},
    )
    html_response = client.post("/farmer/crops/901/delete", data={"csrf_token": "test-csrf"})

    assert json_response.status_code == 409
    assert "cannot be deleted" in json_response.get_json()["error"]
    assert html_response.status_code == 302
    assert "crop_notice=" in html_response.headers["Location"]
