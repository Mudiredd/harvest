"""Farmer-facing page routes; form handling is intentionally not implemented."""

from flask import Blueprint, current_app, redirect, render_template, request, session, url_for

from services.auth_service import authenticate_demo_farmer

farmer_bp = Blueprint("farmer", __name__)

# UI-only examples shared by the bookings list and details screen.
PREVIEW_BOOKINGS = [
	{
		"reference": "PADDY1025",
		"crop_name": "Paddy",
		"procurement_date": "16 Dec 2026",
		"quantity": 20,
		"unit": "Qt",
		"time": "10:00 AM",
		"location": "Centre A",
		"status": "Waiting",
	},
	{
		"reference": "WHEAT0876",
		"crop_name": "Wheat",
		"procurement_date": "14 Dec 2026",
		"quantity": 15,
		"unit": "Qt",
		"time": "9:30 AM",
		"location": "Centre A",
		"status": "Completed",
	},
	{
		"reference": "PADDY0543",
		"crop_name": "Paddy",
		"procurement_date": "10 Dec 2026",
		"quantity": 25,
		"unit": "Qt",
		"time": "11:00 AM",
		"location": "Centre B",
		"status": "Completed",
	},
]


@farmer_bp.get("/")
def dashboard():
	"""Show the farmer portal dashboard."""
	farmer = None
	if session.get("farmer_id") == "demo-farmer":
		farmer = {"name": session.get("farmer_name", "Test Farmer")}
	# Screenshot-matching preview only; replace this example with database data later.
	preview_booking = {
		"crop_name": "Paddy",
		"quantity": 20,
		"unit": "Quintals",
		"procurement_date": "16 Dec 2026",
		"location": "Centre A",
	}
	return render_template(
		"farmer/pages/mobile-dashboard.html",
		farmer=farmer or {"name": "Ramesh"},
		next_booking=preview_booking,
	)


@farmer_bp.get("/login")
def login():
	return render_template(
		"farmer/pages/auth-login.html",
		login_error=None,
		demo_auth_enabled=current_app.config.get("DEMO_AUTH_ENABLED", False),
	)


@farmer_bp.post("/login")
def login_submit():
	"""Sign in with the local testing account when demo auth is enabled."""
	farmer = authenticate_demo_farmer(
		request.form.get("mobile", ""), request.form.get("password", "")
	)
	if farmer is None:
		return (
			render_template(
				"farmer/pages/auth-login.html",
				login_error="Those test credentials were not accepted.",
				demo_auth_enabled=current_app.config.get("DEMO_AUTH_ENABLED", False),
			),
			401,
		)

	session.clear()
	session["farmer_id"] = farmer["id"]
	session["farmer_name"] = farmer["name"]
	return redirect(url_for("farmer.dashboard"))


@farmer_bp.get("/register")
def register():
	return render_template("farmer/pages/auth-register.html")


@farmer_bp.get("/forgot-password")
def forgot_password():
	return render_template("farmer/pages/auth-forgot-password.html")


@farmer_bp.get("/verify-otp")
def verify_otp():
	return render_template("farmer/pages/auth-verify-otp.html")


@farmer_bp.get("/reset-password")
def reset_password():
	return render_template("farmer/pages/auth-forgot-password.html")


@farmer_bp.get("/profile")
def farmer_profile():
	return render_template("farmer/pages/mobile-booking-details.html", booking={
		"reference": session.get("farmer_name", "Farmer profile"),
		"crop_name": "Farmer profile",
		"quantity": "—",
		"unit": "",
		"procurement_date": "Profile information",
		"time": "",
		"location": "",
		"status": "Profile",
	})


@farmer_bp.get("/profile/edit")
def edit_profile():
	return redirect(url_for("farmer.farmer_profile"))


@farmer_bp.get("/crops/new")
def crop_submission():
	return render_template(
		"farmer/pages/mobile-crop-submission.html",
		selected_crop=request.args.get("crop_name", ""),
		selected_date=request.args.get("preferred_date", ""),
	)


@farmer_bp.post("/crops/new")
def crop_submission_submit():
	"""Show a confirmation preview for the submitted crop form."""
	crop_name = request.form.get("crop_name", "").strip()
	quantity = request.form.get("quantity", "").strip()
	preferred_date = request.form.get("preferred_date", "").strip()
	if not crop_name or not quantity or not preferred_date:
		return render_template("farmer/pages/mobile-crop-submission.html"), 400

	# Create only a presentation token for this confirmation screen; no record is saved.
	booking = {
		"reference": f"{crop_name.upper()[:5]}1025",
		"crop_name": crop_name,
		"quantity": quantity,
		"procurement_date": preferred_date,
		"time": "10:00 AM",
	}
	session["last_booking_preview"] = booking
	return render_template("farmer/pages/mobile-booking-confirmed.html", booking=booking)


@farmer_bp.get("/crops")
def my_crops():
	return render_template("farmer/pages/mobile-dashboard.html", farmer={"name": session.get("farmer_name", "Farmer")}, next_booking=None)


@farmer_bp.get("/crops/details")
def crop_details():
	return redirect(url_for("farmer.my_crops"))


@farmer_bp.get("/crops/edit")
def edit_crop():
	return redirect(url_for("farmer.crop_submission"))


@farmer_bp.get("/bookings/confirmed")
def booking_confirmed():
	booking = session.get("last_booking_preview")
	if booking is None:
		booking = {
			"reference": "Booking token",
			"procurement_date": "To be confirmed",
			"time": None,
		}
	return render_template("farmer/pages/mobile-booking-confirmed.html", booking=booking)


@farmer_bp.get("/schedule")
def procurement_schedule():
	# Reference-only schedule entries for the visual prototype; not saved or bookable.
	upcoming_schedule = [
		{
			"date": "16 Dec 2026",
			"iso_date": "2026-12-16",
			"crop": "Paddy",
			"quantity": 20,
			"location": "Centre A",
		},
		{
			"date": "17 Dec 2026",
			"iso_date": "2026-12-17",
			"crop": "Wheat",
			"quantity": 15,
			"location": "Centre A",
		},
		{
			"date": "18 Dec 2026",
			"iso_date": "2026-12-18",
			"crop": "Paddy",
			"quantity": 25,
			"location": "Centre B",
		},
	]
	return render_template(
		"farmer/pages/mobile-schedule.html", upcoming_schedule=upcoming_schedule
	)


@farmer_bp.get("/bookings/details")
def booking_details():
	booking = session.get("last_booking_preview") or {
		"reference": "PADDY1025",
		"crop_name": "Paddy",
		"quantity": 20,
		"unit": "Quintals",
		"procurement_date": "16 Dec 2026",
		"time": "10:00 AM",
		"location": "Centre A",
		"status": "Waiting",
	}
	return render_template("farmer/pages/mobile-booking-details.html", booking=booking)


@farmer_bp.get("/bookings/token")
def view_token():
	"""Display the digital token for the most recent crop form preview."""
	booking = session.get("last_booking_preview")
	if booking is None:
		booking = {
			"reference": "PADDY1025",
			"procurement_date": "16 Dec 2026",
			"time": "10:00 AM",
		}
	return render_template("farmer/pages/mobile-token.html", booking=booking)


@farmer_bp.get("/bookings")
def my_bookings():
	return render_template("farmer/pages/mobile-bookings.html", bookings=PREVIEW_BOOKINGS)


@farmer_bp.get("/bookings/details/<reference>")
def booking_details_by_reference(reference: str):
	"""Show a preview booking record for a selected reference ID."""
	booking = next(
		(item for item in PREVIEW_BOOKINGS if item["reference"] == reference),
		None,
	)
	if booking is None:
		return render_template("farmer/pages/mobile-booking-details.html", booking={}), 404
	return render_template("farmer/pages/mobile-booking-details.html", booking=booking)


@farmer_bp.get("/status")
def status_tracking():
	return render_template("farmer/pages/mobile-status-tracking.html", booking=None)


@farmer_bp.get("/notifications")
def notification():
	return render_template("farmer/pages/mobile-status-tracking.html", booking=None)


@farmer_bp.get("/help")
def help_support():
	return render_template("farmer/pages/role-selection.html")


@farmer_bp.get("/about")
def about():
	return render_template("farmer/pages/landing.html")
