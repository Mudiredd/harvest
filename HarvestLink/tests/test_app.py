"""Basic startup and SQLite initialization checks."""

import os
import tempfile
import unittest

from app import create_app
from database.database import get_db


class HarvestLinkAppTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.database_path = os.path.join(self.temp_dir.name, "test.sqlite3")
        self.app = create_app()
        self.app.config.update(TESTING=True, DATABASE=self.database_path)
        # Initialize this test's isolated database using the same schema function.
        with self.app.app_context():
            from database.database import init_db

            init_db()
        self.client = self.app.test_client()

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def test_home_route_renders(self) -> None:
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"HarvestLink", response.data)
        self.assertIn(b"Get Started", response.data)
        self.assertIn(b"/choose-account", response.data)

    def test_role_selection_routes_farmer_to_login(self) -> None:
        response = self.client.get("/choose-account")
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Farmer", response.data)
        self.assertIn(b"Procurer", response.data)
        self.assertIn(b"/farmer/login", response.data)
        self.assertIn(b"/admin/", response.data)

    def test_database_schema_is_initialized(self) -> None:
        with self.app.app_context():
            tables = get_db().execute(
                "SELECT name FROM sqlite_master WHERE type = 'table'"
            ).fetchall()
        self.assertIn("farmers", {row["name"] for row in tables})
        self.assertIn("bookings", {row["name"] for row in tables})

    def test_role_blueprints_are_registered(self) -> None:
        self.assertIn("farmer", self.app.blueprints)
        self.assertIn("admin", self.app.blueprints)

    def test_farmer_pages_render(self) -> None:
        farmer_rules = [
            rule.rule
            for rule in self.app.url_map.iter_rules()
            if rule.endpoint.startswith("farmer.")
            and "GET" in rule.methods
            and "<" not in rule.rule
        ]
        self.assertEqual(len(farmer_rules), 21)
        for path in farmer_rules:
            with self.subTest(path=path):
                response = self.client.get(path, follow_redirects=True)
                self.assertEqual(response.status_code, 200)

    def test_mobile_farmer_screens_render(self) -> None:
        for path, expected_text in (
            ("/farmer/login", b"Welcome Back!"),
            ("/farmer/register", b"Create Account"),
            ("/farmer/forgot-password", b"Forgot Password?"),
            ("/farmer/verify-otp", b"Verify OTP"),
            ("/farmer/crops/new", b"Submit Crop Details"),
            ("/farmer/bookings", b"My Bookings"),
            ("/farmer/bookings/details", b"Booking Details"),
            ("/farmer/bookings/confirmed", b"Booking Confirmed!"),
            ("/farmer/bookings/token", b"Your Digital Token"),
            ("/farmer/schedule", b"Procurement Schedule"),
            ("/farmer/status", b"Procurement Status"),
        ):
            with self.subTest(path=path):
                response = self.client.get(path)
                self.assertEqual(response.status_code, 200)
                self.assertIn(expected_text, response.data)

    def test_dashboard_uses_reference_mobile_layout(self) -> None:
        response = self.client.get("/farmer/")
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Smart Procurement", response.data)
        self.assertIn(b"Submit", response.data)
        self.assertIn(b"Upcoming Schedule", response.data)
        self.assertIn(b"Paddy", response.data)

    def test_schedule_page_matches_reference_preview(self) -> None:
        response = self.client.get("/farmer/schedule")
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Upcoming", response.data)
        self.assertIn(b"Past", response.data)
        self.assertIn(b"16 Dec 2026", response.data)
        self.assertIn(b"Centre B", response.data)

    def test_asset_library_files_are_served_and_used(self) -> None:
        for asset_path, mime_prefix in (
            ("svg/branding/harvestlink_leaf_mark.svg", "image/svg+xml"),
            ("svg/icons/calendar.svg", "image/svg+xml"),
            ("png/illustrations/farmer_back_view.png", "image/png"),
            ("png/illustrations/paddy_field_landscape.png", "image/png"),
        ):
            with self.subTest(asset_path=asset_path):
                response = self.client.get(f"/assets/library/{asset_path}")
                self.assertEqual(response.status_code, 200)
                self.assertTrue(response.content_type.startswith(mime_prefix))
                response.close()

        landing = self.client.get("/")
        self.assertIn(b"/assets/library/svg/branding/harvestlink_leaf_mark.svg", landing.data)
        dashboard = self.client.get("/farmer/")
        self.assertIn(b"/assets/library/png/illustrations/farmer_back_view.png", dashboard.data)

    def test_bookings_page_matches_reference_preview(self) -> None:
        response = self.client.get("/farmer/bookings")
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"PADDY1025", response.data)
        self.assertIn(b"WHEAT0876", response.data)
        self.assertIn(b"PADDY0543", response.data)
        self.assertIn(b"Waiting", response.data)
        self.assertIn(b"/farmer/bookings/details/PADDY1025", response.data)

    def test_booking_detail_page_matches_selected_preview(self) -> None:
        response = self.client.get("/farmer/bookings/details/WHEAT0876")
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"WHEAT0876", response.data)
        self.assertIn(b"Wheat", response.data)
        self.assertIn(b"Completed", response.data)
        self.assertIn(b"Centre A", response.data)

    def test_crop_submission_shows_animated_booking_confirmation(self) -> None:
        response = self.client.post(
            "/farmer/crops/new",
            data={
                "crop_name": "Paddy",
                "quantity": "20",
                "preferred_date": "2026-12-16",
            },
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Booking Confirmed!", response.data)
        self.assertIn(b"PADDY1025", response.data)
        self.assertIn(b"2026-12-16", response.data)
        token = self.client.get("/farmer/bookings/token")
        self.assertEqual(token.status_code, 200)
        self.assertIn(b"PADDY1025", token.data)

    def test_crop_submission_requires_fields(self) -> None:
        response = self.client.post("/farmer/crops/new", data={"crop_name": "Paddy"})
        self.assertEqual(response.status_code, 400)
        self.assertIn(b"Submit Crop Details", response.data)

    def test_demo_farmer_can_log_in(self) -> None:
        response = self.client.post(
            "/farmer/login",
            data={"mobile": "9876543210", "password": "TestFarmer123!"},
        )
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers["Location"], "/farmer/")
        dashboard = self.client.get("/farmer/")
        self.assertIn(b"Test Farmer", dashboard.data)

    def test_invalid_demo_credentials_are_rejected(self) -> None:
        response = self.client.post(
            "/farmer/login", data={"mobile": "9876543210", "password": "wrong"}
        )
        self.assertEqual(response.status_code, 401)
        self.assertIn(b"Those test credentials were not accepted", response.data)


if __name__ == "__main__":
    unittest.main()
