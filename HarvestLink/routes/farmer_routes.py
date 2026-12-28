"""Farmer-facing pages and registration routes."""

from datetime import date
from decimal import Decimal, InvalidOperation
import secrets

from flask import Blueprint, abort, current_app, jsonify, make_response, redirect, render_template, request, session, url_for
from psycopg.errors import UniqueViolation
from werkzeug.security import check_password_hash, generate_password_hash

from database.database import get_db
from services.auth_service import authenticate_farmer
from services.date_service import application_today
from services.realtime_auth_service import realtime_access_token, realtime_client_config

farmer_bp = Blueprint("farmer", __name__)

CROP_ILLUSTRATIONS = {
	"paddy": "crop-paddy.svg",
	"wheat": "crop-wheat.svg",
	"maize": "crop-maize.svg",
	"cotton": "crop-cotton.svg",
}
SUPPORTED_CROPS = frozenset({"Paddy", "Wheat", "Maize", "Cotton"})


def _crop_illustration(crop_name):
	return CROP_ILLUSTRATIONS.get(str(crop_name or "").strip().lower(), "crop-paddy.svg")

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
		"quantity_unit": "Quintals",
		"public_ref": "PADDY1025",
	},
]


@farmer_bp.get("/")
def dashboard():
	"""Show the farmer portal dashboard."""
	reschedule_request_sent = session.pop("reschedule_request_sent", False)
	farmer = None
	farmer_id = session.get("farmer_id")
	if isinstance(farmer_id, str) and farmer_id.isdigit():
		farmer_row = get_db().execute(
			"SELECT name FROM farmers WHERE id = ? AND active = 1",
			(int(farmer_id),),
		).fetchone()
		if farmer_row is not None:
			farmer = {"name": farmer_row["name"]}
	elif farmer_id == "demo-farmer":
		farmer = {"name": session.get("farmer_name", "Test Farmer")}
	submissions = _load_farmer_submissions()
	requested_submission_id = request.args.get("submission_id", type=int)
	if requested_submission_id is not None and not any(
		int(submission["id"]) == requested_submission_id for submission in submissions
	):
		requested_submission_id = None
	response = make_response(render_template(
		"farmer/dashboard/index.html",
		farmer=farmer or {"name": session.get("farmer_name", "Farmer")},
		next_booking=None,
		submissions=submissions,
		crop_progress=_load_dashboard_crop_progress(submissions),
		crop_notice=request.args.get("crop_notice"),
		bookings=[],
		tokens=_load_farmer_tokens(),
		reschedule_requests=_load_farmer_reschedule_requests(),
		reschedule_request_sent=reschedule_request_sent,
		focus_submission_id=requested_submission_id,
		saved_submission=session.pop("crop_submission_saved", None),
	))
	response.headers["Cache-Control"] = "no-store"
	return response


@farmer_bp.get("/login")
def login():
	return render_template(
		"farmer/auth/login.html",
		login_error=None,
		demo_auth_enabled=current_app.config.get("DEMO_AUTH_ENABLED", False),
		next=request.args.get("next", ""),
	)


@farmer_bp.post("/login")
def login_submit():
	"""Sign in with a registered account or enabled local testing account."""
	wants_json = request.accept_mimetypes.best == "application/json"
	farmer = authenticate_farmer(
		request.form.get("mobile", ""), request.form.get("password", "")
	)
	if farmer is None:
		if wants_json:
			return jsonify(error="Those test credentials were not accepted."), 401
		return (
			render_template(
				"farmer/auth/login.html",
				login_error="Those test credentials were not accepted.",
				demo_auth_enabled=current_app.config.get("DEMO_AUTH_ENABLED", False),
				next=request.form.get("next", ""),
			),
			401,
		)

	session.clear()
	session["farmer_id"] = farmer["id"]
	session["farmer_name"] = farmer["name"]
	# Farmer sign-in always opens the dashboard. A `next` query is still useful
	# for returning to the login form after an auth-required request, but it
	# must not silently open another section (for example Digital Tokens).
	if wants_json:
		return jsonify(redirect_url=url_for("farmer.dashboard"))
	return redirect(url_for("farmer.dashboard"))


@farmer_bp.get("/register")
def register():
	"""Render the single-step Farmer registration form."""
	return render_template(
		"farmer/auth/register.html",
		register_error=None,
	)


@farmer_bp.post("/register")
def register_submit():
	"""Validate the Farmer form and create an account directly."""
	name = str(request.form.get("name", "")).strip()
	mobile = str(request.form.get("mobile", "")).strip()
	village = str(request.form.get("village", "")).strip()
	district = str(request.form.get("district", "")).strip()
	password = str(request.form.get("password", ""))
	form_data = {"name": name, "mobile": mobile, "village": village, "district": district}
	if not all((name, mobile, village, district, password)) or len(mobile) != 10 or not mobile.isdigit():
		return render_template(
			"farmer/auth/register.html",
			register_error="Enter your name, a valid 10-digit mobile number, village, district, and password.",
			form=form_data,
		), 400
	if len(password) < 8:
		return render_template(
			"farmer/auth/register.html",
			register_error="Password must be at least 8 characters long.",
			form=form_data,
		), 400

	db = get_db()
	try:
		cursor = db.execute(
			"INSERT INTO farmers (name, phone, village, district, password_hash) "
			"VALUES (?, ?, ?, ?, ?) RETURNING id",
			(name, mobile, village, district, generate_password_hash(password)),
		)
		db.commit()
	except Exception as exc:
		db.rollback()
		is_duplicate_phone = (
			"UNIQUE constraint failed: farmers.phone" in str(exc)
			or (
				isinstance(exc, UniqueViolation)
				and getattr(exc.diag, "constraint_name", None) == "farmers_phone_key"
			)
		)
		if is_duplicate_phone:
			return render_template(
				"farmer/auth/register.html",
				register_error="This mobile number is already registered. Please log in.",
				form=form_data,
			), 409
		current_app.logger.exception("Farmer registration failed")
		return jsonify(error="We could not create your account. Please try again."), 500

	session.clear()
	session["farmer_id"] = str(cursor.fetchone()["id"])
	session["farmer_name"] = name
	return redirect(url_for("farmer.dashboard"))


@farmer_bp.get("/forgot-password")
def forgot_password():
	return render_template("farmer/auth/forgot_password.html")


@farmer_bp.get("/reset-password")
def reset_password():
	return render_template("farmer/auth/forgot_password.html")


@farmer_bp.get("/profile")
def farmer_profile():
	farmer = None
	farmer_id = session.get("farmer_id")
	if isinstance(farmer_id, str) and farmer_id.isdigit():
		farmer = get_db().execute(
			"SELECT id, name, phone, village, district, created_at FROM farmers WHERE id = ? AND active = 1",
			(int(farmer_id),),
		).fetchone()
	elif farmer_id == "demo-farmer":
		farmer = {
			"id": "demo-farmer",
			"name": session.get("farmer_name", "Test Farmer"),
			"phone": current_app.config.get("DEMO_FARMER_MOBILE", "9876543210"),
			"village": "—",
			"district": "—",
			"created_at": "Local demo account",
		}
	if farmer is None:
		return redirect(url_for("farmer.login", next=url_for("farmer.farmer_profile")))
	return render_template(
		"farmer/profile/index.html",
		farmer=dict(farmer),
		profile_error=request.args.get("error"),
		profile_success=request.args.get("success"),
	)


@farmer_bp.route("/profile/edit", methods=["GET", "POST"])
def edit_profile():
	if request.method == "GET":
		return redirect(url_for("farmer.farmer_profile"))
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return redirect(url_for("farmer.login", next=url_for("farmer.farmer_profile")))

	name = request.form.get("name", "").strip()
	mobile = request.form.get("mobile", "").strip()
	village = request.form.get("village", "").strip()
	district = request.form.get("district", "").strip()
	if not name or len(mobile) != 10 or not mobile.isdigit() or not village or not district:
		return redirect(url_for("farmer.farmer_profile", error="Enter a valid name, 10-digit mobile number, village, and district."))

	db = get_db()
	try:
		db.execute(
			"UPDATE farmers SET name = ?, phone = ?, village = ?, district = ? WHERE id = ? AND active = 1",
			(name, mobile, village, district, int(farmer_id)),
		)
		db.commit()
		session["farmer_name"] = name
		return redirect(url_for("farmer.farmer_profile", success="Profile details updated successfully."))
	except Exception:
		db.rollback()
		current_app.logger.exception("Could not update farmer profile")
		return redirect(url_for("farmer.farmer_profile", error="Could not save profile details. The mobile number may already be in use."))


@farmer_bp.post("/profile/password")
def change_password():
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return redirect(url_for("farmer.login", next=url_for("farmer.farmer_profile")))

	current_password = request.form.get("current_password", "")
	new_password = request.form.get("new_password", "")
	confirm_password = request.form.get("confirm_password", "")
	if len(new_password) < 8:
		return redirect(url_for("farmer.farmer_profile", error="New password must be at least 8 characters long."))
	if new_password != confirm_password:
		return redirect(url_for("farmer.farmer_profile", error="New password and confirmation do not match."))

	db = get_db()
	farmer = db.execute(
		"SELECT password_hash FROM farmers WHERE id = ? AND active = 1",
		(int(farmer_id),),
	).fetchone()
	if farmer is None or not check_password_hash(farmer["password_hash"], current_password):
		return redirect(url_for("farmer.farmer_profile", error="Current password is incorrect."))

	db.execute(
		"UPDATE farmers SET password_hash = ? WHERE id = ? AND active = 1",
		(generate_password_hash(new_password), int(farmer_id)),
	)
	db.commit()
	return redirect(url_for("farmer.farmer_profile", success="Password updated successfully."))


@farmer_bp.post("/profile/logout")
def logout():
	name = session.get("farmer_name")
	session.clear()
	return redirect(url_for("farmer.login"))


@farmer_bp.get("/schedule")
def procurement_schedule():
	today = application_today().isoformat()
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return redirect(url_for("farmer.login", next=url_for("farmer.procurement_schedule")))
	db = get_db()
	requested_submission = request.args.get("submission_id", "")
	if requested_submission.isdigit():
		submission = db.execute(
			"SELECT id, crop_name, crop_variety, preferred_date, preferred_from_date, quantity_unit, created_at "
			"FROM submissions WHERE id=? AND farmer_id=?",
			(int(requested_submission), int(farmer_id)),
		).fetchone()
	else:
		submission = db.execute(
			"SELECT id, crop_name, crop_variety, preferred_date, preferred_from_date, quantity_unit, created_at "
			"FROM submissions WHERE farmer_id=? ORDER BY created_at DESC NULLS LAST, id DESC LIMIT 1",
			(int(farmer_id),),
		).fetchone()
	if requested_submission and submission is None:
		abort(404)
	preferred_date = (submission["preferred_date"] or submission["preferred_from_date"] or "") if submission else ""
	crop_options = [submission["crop_name"]] if submission else _load_available_crop_options(preferred_date)
	selected_crop = submission["crop_name"] if submission else (crop_options[0] if crop_options else "")
	upcoming_schedule = _load_available_procurement_slots(selected_crop, preferred_date) if preferred_date and selected_crop else []

	past_rows = get_db().execute(
		"SELECT s.schedule_group_ref, MAX(s.schedule_title) AS schedule_title, "
		"MAX(s.description) AS description, MAX(s.required_quantity_kg) AS required_quantity_kg, "
		"MAX(s.procurement_start_date) AS date_from, MAX(s.procurement_end_date) AS date_to, "
		"MAX(s.crop_name) AS crop_name, MAX(s.crop_variety) AS crop_variety, "
		"MAX(s.instructions) AS instructions, MAX(s.quantity_unit) AS quantity_unit, "
		"MAX(c.name) AS centre_name "
		"FROM procurement_slot_schedules s JOIN procurement_centres c ON c.id = s.centre_id "
		"WHERE s.publish_status = 'Published' AND c.is_active = 1 "
		"GROUP BY s.schedule_group_ref "
		"HAVING MAX(COALESCE(s.procurement_end_date, s.procurement_date)) < ? "
		"ORDER BY MAX(COALESCE(s.procurement_end_date, s.procurement_date)) DESC",
		(today,),
	).fetchall()
	past_schedule = []
	for row in past_rows:
		item = dict(row)
		unit = item["quantity_unit"] or "Quintal"
		divisor = 100 if str(unit).lower().startswith("quintal") else 1
		item["quantity_unit"] = unit
		item["required_quantity"] = item["required_quantity_kg"] / divisor
		past_schedule.append(item)
	return render_template(
		"farmer/schedules/index.html",
		upcoming_schedule=upcoming_schedule,
		past_schedule=past_schedule,
		submission=dict(submission) if submission is not None else None,
		preferred_date=preferred_date,
		crop_options=crop_options,
		selected_crop=selected_crop,
		realtime_config=(
			realtime_client_config(
				"farmer", farmer_id=int(farmer_id),
				schedule_date=preferred_date, crop_name=selected_crop,
			)
			if submission is not None and preferred_date and selected_crop else None
		),
		booking_error=request.args.get("error"),
	)


def _load_available_procurement_slots(crop_name: str, preferred_date: str) -> list[dict]:
	"""Return published slots for a crop/date, excluding pending requests from capacity."""
	today = application_today().isoformat()
	rows = get_db().execute(
		"SELECT s.id, s.public_ref, s.schedule_group_ref, s.schedule_title, s.description, "
		"s.required_quantity_kg, s.centre_id, s.crop_name, s.crop_variety, s.procurement_date, "
		"s.start_time, s.end_time, s.capacity_kg, s.status, s.quantity_unit, s.instructions, "
		"c.name AS centre_name, "
		"COALESCE((SELECT SUM(COALESCE(b.approved_quantity_kg,b.quantity_kg)) "
		"FROM procurement_bookings b WHERE b.schedule_id=s.id "
		"AND b.booking_request_status IN ('Approved','Approved Legacy')), 0) AS approved_kg, "
		"COALESCE((SELECT SUM(COALESCE(b.approved_quantity_kg,b.quantity_kg)) "
		"FROM procurement_bookings b JOIN procurement_slot_schedules booked_slot ON booked_slot.id=b.schedule_id "
		"WHERE booked_slot.centre_id=s.centre_id AND booked_slot.crop_name=s.crop_name "
		"AND booked_slot.procurement_date=s.procurement_date "
		"AND b.booking_request_status IN ('Approved','Approved Legacy')), 0) AS daily_approved_kg, "
		"COALESCE((SELECT SUM(daily_slot.capacity_kg) FROM procurement_slot_schedules daily_slot "
		"WHERE daily_slot.centre_id=s.centre_id AND daily_slot.crop_name=s.crop_name "
		"AND daily_slot.procurement_date=s.procurement_date AND daily_slot.publish_status='Published' "
		"AND daily_slot.status <> 'Cancelled'), 0) AS daily_capacity_kg "
		"FROM procurement_slot_schedules s JOIN procurement_centres c ON c.id=s.centre_id "
		"WHERE s.publish_status='Published' AND s.status='Open' AND c.is_active=1 "
		"AND s.crop_name=? AND s.procurement_date=? AND s.procurement_date>=? "
		"AND (s.booking_deadline IS NULL OR SUBSTRING(s.booking_deadline,1,10)>=?) "
		"ORDER BY s.start_time, s.id",
		(crop_name, preferred_date, today, today),
	).fetchall()
	available = []
	for row in rows:
		item = dict(row)
		remaining_kg = _remaining_capacity_kg(
			item["capacity_kg"], item["approved_kg"],
			item["daily_capacity_kg"], item["daily_approved_kg"],
		)
		if remaining_kg <= 0:
			continue
		unit = item["quantity_unit"] or "Quintal"
		divisor = 100 if str(unit).lower().startswith("quintal") else 1
		item.update(
			schedule_title=item["schedule_title"] or f"{item['crop_name']} Procurement",
			display_unit=unit,
			required_quantity=(item["required_quantity_kg"] or 0) / divisor,
			remaining_quantity=remaining_kg / divisor,
			available_quantity_kg=remaining_kg,
		)
		available.append(item)
	return available


def _remaining_capacity_kg(slot_capacity, slot_approved, daily_capacity, daily_approved) -> int:
	"""Compute remaining published slot/daily capacity using approved quantities only."""
	return max(0, min(
		int(slot_capacity or 0) - int(slot_approved or 0),
		int(daily_capacity or 0) - int(daily_approved or 0),
	))


@farmer_bp.post("/crops/<int:submission_id>/preferred-date")
def update_preferred_procurement_date(submission_id: int):
	"""Update only the authenticated farmer's editable submission and refresh slots."""
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return jsonify(error="Authentication required."), 401
	payload = request.get_json(silent=True) or request.form
	preferred_date = str(payload.get("preferred_date", "")).strip()
	try:
		parsed_date = date.fromisoformat(preferred_date)
	except ValueError:
		return jsonify(error="Choose a valid preferred procurement date."), 400
	if parsed_date.isoformat() != preferred_date:
		return jsonify(error="Choose a valid preferred procurement date."), 400
	db = get_db()
	try:
		owned_submission = db.execute(
			"SELECT id, crop_name, submission_status, COALESCE(booked_quantity_kg,0) AS booked_quantity_kg "
			"FROM submissions WHERE id=? AND farmer_id=?",
			(submission_id, int(farmer_id)),
		).fetchone()
		if owned_submission is None:
			return jsonify(error="This crop submission could not be found for your account."), 404
		with db.transaction():
			cursor = db.execute(
				"UPDATE submissions SET preferred_date=?, preferred_from_date=?, preferred_to_date=? "
				"WHERE id=? AND farmer_id=? AND submission_status='Awaiting Schedule Selection' "
				"AND COALESCE(booked_quantity_kg,0)=0 "
				"AND NOT EXISTS (SELECT 1 FROM procurement_bookings b WHERE b.submission_id=submissions.id)",
				(preferred_date, preferred_date, preferred_date, submission_id, int(farmer_id)),
			)
			if cursor.rowcount != 1:
				return jsonify(error="This crop submission cannot be updated."), 409
		slots = _load_available_procurement_slots(owned_submission["crop_name"], preferred_date)
		selected_crop = owned_submission["crop_name"]
		crop_options = [selected_crop]
		slots = _load_available_procurement_slots(selected_crop, preferred_date)
	except Exception:
		db.rollback()
		current_app.logger.exception("Could not update preferred procurement date")
		return jsonify(error="Could not update your preferred date. Please try again."), 500
	response = jsonify(preferred_date=preferred_date, slots=slots, crop_options=crop_options, selected_crop=selected_crop)
	response.headers["Cache-Control"] = "no-store"
	return response


@farmer_bp.get("/api/schedules")
def available_procurement_schedules():
	"""Return slots matching an owned submission's crop and currently saved date."""
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return jsonify(error="Authentication required."), 401
	submission_id = request.args.get("submission_id", type=int)
	preferred_date = request.args.get("preferred_date", "").strip()
	crop_name = request.args.get("crop_name", "").strip()
	if submission_id is None or not preferred_date or not crop_name:
		return jsonify(error="Choose a crop submission, date, and crop."), 400
	try:
		parsed_date = date.fromisoformat(preferred_date)
	except ValueError:
		return jsonify(error="Choose a valid preferred procurement date."), 400
	if parsed_date.isoformat() != preferred_date:
		return jsonify(error="Choose a valid preferred procurement date."), 400
	submission = get_db().execute(
		"SELECT crop_name, COALESCE(preferred_date, preferred_from_date) AS preferred_date "
		"FROM submissions WHERE id=? AND farmer_id=?",
		(submission_id, int(farmer_id)),
	).fetchone()
	if submission is None:
		return jsonify(error="This crop submission could not be found for your account."), 404
	if crop_name != submission["crop_name"] or preferred_date != submission["preferred_date"]:
		return jsonify(error="Schedules must match this submission's crop and preferred date."), 409
	slots = _load_available_procurement_slots(submission["crop_name"], preferred_date)
	response = jsonify(slots=slots, crop_options=[submission["crop_name"]], selected_crop=submission["crop_name"])
	response.headers["Cache-Control"] = "no-store"
	return response


@farmer_bp.get("/api/schedule-realtime-token")
def schedule_realtime_token():
	"""Issue a short-lived schedule subscription token for the Farmer's current filter."""
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return jsonify(error="Authentication required."), 401
	submission_id = request.args.get("submission_id", type=int)
	preferred_date = request.args.get("preferred_date", "").strip()
	crop_name = request.args.get("crop_name", "").strip()
	if submission_id is None or not preferred_date or not crop_name:
		return jsonify(error="Choose a crop submission, date, and crop."), 400
	submission = get_db().execute(
		"SELECT crop_name, COALESCE(preferred_date, preferred_from_date) AS preferred_date "
		"FROM submissions WHERE id=? AND farmer_id=?",
		(submission_id, int(farmer_id)),
	).fetchone()
	if submission is None:
		return jsonify(error="This crop submission could not be found for your account."), 404
	if crop_name != submission["crop_name"] or preferred_date != submission["preferred_date"]:
		return jsonify(error="Schedules must match this submission's crop and preferred date."), 409
	token = realtime_access_token(
		"farmer", farmer_id=int(farmer_id), schedule_date=preferred_date, crop_name=crop_name
	)
	if token is None:
		return jsonify(error="Realtime is not configured."), 503
	response = jsonify(token=token)
	response.headers["Cache-Control"] = "no-store"
	return response


@farmer_bp.route("/schedule/<int:schedule_id>/book", methods=["GET", "POST"])
def request_schedule_booking(schedule_id: int):
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return redirect(url_for("farmer.login", next=url_for("farmer.request_schedule_booking", schedule_id=schedule_id)))

	db = get_db()
	schedule = db.execute(
		"SELECT s.*, c.name AS centre_name, (s.capacity_kg - COALESCE((SELECT SUM(COALESCE(b.approved_quantity_kg,b.quantity_kg)) "
		"FROM procurement_bookings b WHERE b.schedule_id=s.id "
		"AND b.booking_request_status IN ('Approved','Approved Legacy')), 0)) AS remaining_kg "
		"FROM procurement_slot_schedules AS s "
		"JOIN procurement_centres AS c ON c.id = s.centre_id "
		"WHERE s.id = ? AND s.publish_status = 'Published' AND s.status = 'Open' "
		"AND c.is_active = 1 "
		"AND (s.booking_deadline IS NULL OR s.booking_deadline >= CAST(CURRENT_TIMESTAMP AS TEXT))",
		(schedule_id,),
	).fetchone()
	requested_submission_id = request.args.get("submission_id", type=int)
	submission_filter = "AND id = ? " if requested_submission_id is not None else ""
	submission_parameters = (int(farmer_id), schedule_id) + (
		(requested_submission_id,) if requested_submission_id is not None else ()
	)
	submission = db.execute(
		"SELECT * FROM submissions WHERE farmer_id = ? AND crop_name = (SELECT crop_name FROM procurement_slot_schedules WHERE id = ?) "
		"AND submission_status IN ('Awaiting Schedule Selection','Booking Request Pending') "
		+ submission_filter + "ORDER BY id DESC LIMIT 1",
		submission_parameters,
	).fetchone()
	if schedule is None:
		return redirect(url_for("farmer.procurement_schedule", error="This schedule slot is no longer available."))
	if submission is not None and (
		schedule["crop_name"] != submission["crop_name"]
		or schedule["procurement_date"] != (submission["preferred_date"] or submission["preferred_from_date"])
	):
		return redirect(url_for(
			"farmer.procurement_schedule",
			submission_id=submission["id"],
			error="Choose an available slot matching your crop and preferred procurement date.",
		))
	schedule = dict(schedule)
	slot_approved = db.execute(
		"SELECT COALESCE(SUM(COALESCE(approved_quantity_kg,quantity_kg)),0) AS total "
		"FROM procurement_bookings WHERE schedule_id=? AND booking_request_status IN ('Approved','Approved Legacy')",
		(schedule_id,),
	).fetchone()["total"]
	daily_capacity = db.execute(
		"SELECT COALESCE(SUM(capacity_kg),0) AS total FROM procurement_slot_schedules "
		"WHERE centre_id=? AND crop_name=? AND procurement_date=? AND publish_status='Published' AND status<>'Cancelled'",
		(schedule["centre_id"], schedule["crop_name"], schedule["procurement_date"]),
	).fetchone()["total"]
	daily_approved = db.execute(
		"SELECT COALESCE(SUM(COALESCE(b.approved_quantity_kg,b.quantity_kg)),0) AS total "
		"FROM procurement_bookings b JOIN procurement_slot_schedules s ON s.id=b.schedule_id "
		"WHERE s.centre_id=? AND s.crop_name=? AND s.procurement_date=? "
		"AND b.booking_request_status IN ('Approved','Approved Legacy')",
		(schedule["centre_id"], schedule["crop_name"], schedule["procurement_date"]),
	).fetchone()["total"]
	schedule["remaining_kg"] = _remaining_capacity_kg(
		schedule["capacity_kg"], slot_approved, daily_capacity, daily_approved
	)

	def booking_form_context(submission_row):
		quantity_unit = submission_row["quantity_unit"] or "Quintal"
		is_quintal = str(quantity_unit).lower().startswith("quintal")
		submitted_available_kg = max(0, submission_row["quantity"] * (100 if is_quintal else 1) - submission_row["booked_quantity_kg"])
		available_kg = max(0, min(schedule["remaining_kg"], submitted_available_kg))
		divisor = 100 if is_quintal else 1
		return {
			"quantity_unit": quantity_unit,
			"slot_remaining_display": f"{schedule['remaining_kg'] / divisor:.2f}".rstrip("0").rstrip("."),
			"submitted_available_display": f"{submitted_available_kg / divisor:.2f}".rstrip("0").rstrip("."),
			"quantity_max": f"{available_kg / divisor:.2f}".rstrip("0").rstrip("."),
			"quantity_min": "0.01" if is_quintal else "1",
			"quantity_step": "0.01" if is_quintal else "1",
		}

	if request.method == "POST":
		if submission is None:
			return redirect(url_for("farmer.procurement_schedule", error="Submit crop details before booking a schedule slot."))
		quantity_text = request.form.get("quantity", "").strip()
		try:
			quantity = float(quantity_text)
		except ValueError:
			quantity = 0
		if quantity <= 0:
			context = booking_form_context(submission)
			return render_template("farmer/bookings/form.html", schedule=dict(schedule), submission=dict(submission), booking_error="Enter a valid quantity.", **context), 400
		quantity_unit = submission["quantity_unit"] or "Quintal"
		quantity_kg = int(round(quantity * 100 if str(quantity_unit).lower().startswith("quintal") else quantity))
		booking_ref = f"BKG-{secrets.token_hex(5).upper()}"
		try:
			with db.transaction():
				lock_query = (
					"SELECT id FROM procurement_slot_schedules WHERE centre_id=? AND crop_name=? "
					"AND procurement_date=? ORDER BY id"
					+ (" FOR UPDATE" if current_app.config.get("DATABASE_URL") else "")
				)
				db.execute(lock_query, (schedule["centre_id"], schedule["crop_name"], schedule["procurement_date"])).fetchall()
				owned_submission = db.execute(
					"SELECT id FROM submissions WHERE id=? AND farmer_id=? AND crop_name=? "
					"AND preferred_date=? AND submission_status IN ('Awaiting Schedule Selection','Booking Request Pending')",
					(submission["id"], int(farmer_id), schedule["crop_name"], schedule["procurement_date"]),
				).fetchone()
				if owned_submission is None:
					return redirect(url_for(
						"farmer.procurement_schedule",
						submission_id=submission["id"],
						error="Your preferred date or crop changed. Refresh schedules before booking.",
					))
				locked_slot = db.execute(
					"SELECT capacity_kg FROM procurement_slot_schedules WHERE id=? AND publish_status='Published' "
					"AND status='Open' AND (booking_deadline IS NULL OR booking_deadline>=CAST(CURRENT_TIMESTAMP AS TEXT))",
					(schedule_id,),
				).fetchone()
				if locked_slot is None:
					return redirect(url_for("farmer.procurement_schedule", error="This schedule slot is no longer available."))
				slot_approved_now = db.execute(
					"SELECT COALESCE(SUM(COALESCE(approved_quantity_kg,quantity_kg)),0) AS total "
					"FROM procurement_bookings WHERE schedule_id=? AND booking_request_status IN ('Approved','Approved Legacy')",
					(schedule_id,),
				).fetchone()["total"]
				daily_capacity_now = db.execute(
					"SELECT COALESCE(SUM(capacity_kg),0) AS total FROM procurement_slot_schedules "
					"WHERE centre_id=? AND crop_name=? AND procurement_date=? AND publish_status='Published' AND status<>'Cancelled'",
					(schedule["centre_id"], schedule["crop_name"], schedule["procurement_date"]),
				).fetchone()["total"]
				daily_approved_now = db.execute(
					"SELECT COALESCE(SUM(COALESCE(b.approved_quantity_kg,b.quantity_kg)),0) AS total "
					"FROM procurement_bookings b JOIN procurement_slot_schedules s ON s.id=b.schedule_id "
					"WHERE s.centre_id=? AND s.crop_name=? AND s.procurement_date=? "
					"AND b.booking_request_status IN ('Approved','Approved Legacy')",
					(schedule["centre_id"], schedule["crop_name"], schedule["procurement_date"]),
				).fetchone()["total"]
				available_kg = min(
					_remaining_capacity_kg(
						locked_slot["capacity_kg"], slot_approved_now,
						daily_capacity_now, daily_approved_now,
					),
					max(0, int(submission["quantity"] * (100 if str(quantity_unit).lower().startswith("quintal") else 1) - submission["booked_quantity_kg"])),
				)
				if quantity_kg > available_kg:
					context = booking_form_context(submission)
					return render_template("farmer/bookings/form.html", schedule=dict(schedule), submission=dict(submission), booking_error="The quantity exceeds your submitted or available capacity.", **context), 400
				db.execute(
					"INSERT INTO procurement_bookings (public_ref, submission_id, schedule_id, farmer_id, quantity_kg, queue_sequence, booking_request_status, status, procurement_status) "
					"VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(queue_sequence), 0) + 1 FROM procurement_bookings WHERE schedule_id = ?), 'Pending', 'Confirmed', 'Waiting for Approval')",
					(booking_ref, submission["id"], schedule_id, int(farmer_id), quantity_kg, schedule_id),
				)
				db.execute("UPDATE submissions SET submission_status = 'Booking Request Pending' WHERE id = ?", (submission["id"],))
		except Exception:
			db.rollback()
			current_app.logger.exception("Could not create schedule booking")
			return redirect(url_for("farmer.procurement_schedule", error="The booking request could not be saved. Please try again."))
		return redirect(url_for("farmer.my_bookings"))
	return render_template(
		"farmer/bookings/form.html",
		schedule=dict(schedule),
		submission=dict(submission) if submission else None,
		booking_error=request.args.get("error"),
		**(booking_form_context(submission) if submission else {
			"quantity_unit": "Quintal",
			"slot_remaining_display": "0",
			"submitted_available_display": "0",
			"quantity_max": "0",
			"quantity_min": "0.01",
			"quantity_step": "0.01",
		}),
	)


@farmer_bp.get("/bookings")
def my_bookings():
	farmer_id = session.get("farmer_id")
	bookings = _load_farmer_bookings(farmer_id)
	booking_ref = request.args.get("booking_ref", "").strip()
	requested_booking = next((item for item in bookings if item["public_ref"] == booking_ref), None)
	if booking_ref and requested_booking is None:
		booking_ref = ""
	elif requested_booking is not None:
		bookings = [requested_booking] + [item for item in bookings if item is not requested_booking]
	return render_template(
		"farmer/bookings/index.html",
		bookings=bookings,
		highlight_booking_ref=booking_ref,
		active_bookings=[
			item for item in bookings
			if not item["queue_completed"] and item["booking_status_key"] in {"pending", "approved"}
		],
		attention_bookings=[
			item for item in bookings
			if item["booking_status_key"] in {"rejected", "cancelled"}
		],
		completed_bookings=[item for item in bookings if item["booking_status_key"] == "completed"],
		realtime_config=(
			realtime_client_config("farmer", farmer_id=int(farmer_id))
			if isinstance(farmer_id, str) and farmer_id.isdigit() else None
		),
	)


def _load_farmer_bookings(farmer_id: str) -> list[dict]:
	"""Load booking cards scoped to the signed-in Farmer."""
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return []
	rows = get_db().execute(
		"SELECT b.id AS booking_id, b.public_ref, b.quantity_kg, b.approved_quantity_kg, b.status, b.procurement_status, "
		"b.booking_request_status, b.rejection_reason, s.crop_name, s.crop_variety, s.quantity_unit, "
		"slot.procurement_date, c.name AS centre_name, t.token_number, "
		"q.current_position AS queue_position, q.queue_status "
		"FROM procurement_bookings AS b "
		"JOIN submissions AS s ON s.id = b.submission_id "
		"JOIN procurement_slot_schedules AS slot ON slot.id = b.schedule_id "
		"JOIN procurement_centres AS c ON c.id = slot.centre_id "
		"LEFT JOIN digital_tokens AS t ON t.booking_id = b.id "
		"LEFT JOIN queue_entries AS q ON q.booking_id=b.id "
		"WHERE b.farmer_id = ? ORDER BY b.created_at DESC",
		(int(farmer_id),),
	).fetchall()
	bookings = []
	for row in rows:
		item = dict(row)
		unit = item["quantity_unit"] or "Quintal"
		divisor = 100 if str(unit).lower().startswith("quintal") else 1
		item["quantity_unit"] = unit
		item["requested_quantity"] = item["quantity_kg"] / divisor
		item["approved_quantity"] = (
			(item["approved_quantity_kg"] or item["quantity_kg"]) / divisor
		)
		item["approved_quantity_confirmed"] = item["approved_quantity_kg"] is not None
		item["queue_completed"] = (
			item["queue_status"] == "Completed"
			or item["procurement_status"] == "Completed"
			or item["status"] == "Completed"
		)
		if item["booking_request_status"] == "Rejected":
			item["booking_status_key"] = "rejected"
			item["booking_status_label"] = "Rejected"
		elif item["status"] == "Cancelled" or item["procurement_status"] == "Cancelled":
			item["booking_status_key"] = "cancelled"
			item["booking_status_label"] = "Cancelled"
		elif item["queue_completed"]:
			item["booking_status_key"] = "completed"
			item["booking_status_label"] = "Completed"
		elif item["booking_request_status"] in ("Pending", "Pending Approval"):
			item["booking_status_key"] = "pending"
			item["booking_status_label"] = "Pending approval"
		elif item["booking_request_status"] in ("Approved", "Approved Legacy"):
			item["booking_status_key"] = "approved"
			item["booking_status_label"] = "Approved"
		else:
			item["booking_status_key"] = "pending"
			item["booking_status_label"] = item["procurement_status"] or "Pending"
		item["queue_active"] = (
			item["queue_status"] in ("Waiting", "Called", "In Service")
			and item["queue_position"] is not None
		)
		if item["queue_completed"]:
			item["queue_position"] = None
			item["ahead"] = 0
			item["waiting_time"] = None
		if item["queue_active"]:
			item["ahead"] = max(0, int(item["queue_position"]) - 1)
			item["waiting_time"] = (
				"Now serving" if item["queue_status"] in ("Called", "In Service")
				else f"~ {item['ahead'] * 15} minutes"
			)
		else:
			item["waiting_time"] = None
		bookings.append(item)
	return bookings


@farmer_bp.get("/api/bookings")
def farmer_bookings_snapshot():
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return jsonify(error="Authentication required."), 401
	bookings = _load_farmer_bookings(farmer_id)
	response = jsonify(bookings=bookings)
	response.headers["Cache-Control"] = "no-store"
	return response


@farmer_bp.get("/crops/new")
def crop_submission():
	selected_crop = request.args.get("crop_name", "")
	submission_nonce = secrets.token_urlsafe(24)
	session["crop_submission_nonce"] = submission_nonce
	return render_template(
		"farmer/crops/form.html",
		selected_crop=selected_crop,
		selected_date=request.args.get("preferred_date", ""),
		selected_illustration=_crop_illustration(selected_crop),
		form=None,
		form_error=request.args.get("error"),
		submission_nonce=submission_nonce,
		saved_submission=None,
	)


@farmer_bp.post("/crops/new")
def crop_submission_submit():
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return redirect(url_for("farmer.login", next=url_for("farmer.crop_submission")))
	submission_nonce = request.form.get("submission_nonce", "")
	if not submission_nonce or submission_nonce != session.get("crop_submission_nonce"):
		saved_submission_id = session.get("last_crop_submission_nonce")
		if saved_submission_id and saved_submission_id[0] == submission_nonce:
			return redirect(url_for(
				"farmer.dashboard", submission_id=saved_submission_id[1],
				_anchor=f"submitted-crop-{saved_submission_id[1]}",
			))
		return redirect(url_for("farmer.dashboard", crop_notice="This crop submission was already processed. Check My Submitted Crops."))
	crop_name = request.form.get("crop_name", "").strip()
	quantity_text = request.form.get("quantity", "").strip()
	quantity_unit = request.form.get("quantity_unit", "Quintal").strip()
	preferred_date = request.form.get("preferred_date", "").strip()
	try:
		quantity = float(quantity_text)
	except ValueError:
		quantity = 0
	try:
		parsed_date = date.fromisoformat(preferred_date)
	except ValueError:
		parsed_date = None
	if crop_name not in SUPPORTED_CROPS or quantity <= 0 or quantity_unit not in {"Quintal", "kg"} or parsed_date is None or parsed_date.isoformat() != preferred_date:
		session["crop_submission_nonce"] = secrets.token_urlsafe(24)
		return render_template(
			"farmer/crops/form.html",
			selected_crop=crop_name,
			selected_date=preferred_date,
			selected_illustration=_crop_illustration(crop_name),
			form={
				"crop_name": crop_name,
				"crop_variety": request.form.get("crop_variety", "").strip(),
				"quantity": quantity_text,
				"quantity_unit": quantity_unit,
				"preferred_centre": request.form.get("preferred_centre", "").strip(),
				"preferred_date": preferred_date,
				"notes": request.form.get("notes", "").strip(),
			},
			form_error="Check the crop, quantity, unit, and preferred procurement date.",
			submission_nonce=session["crop_submission_nonce"],
			saved_submission=None,
		), 400
	reference = f"CRP-{secrets.token_hex(5).upper()}"
	db = get_db()
	try:
		inserted_submission = db.execute(
			"INSERT INTO submissions (reference, farmer_id, crop_name, crop_variety, quantity, preferred_date, preferred_from_date, preferred_to_date, preferred_centre, notes, quantity_unit, submission_status) "
			"VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Awaiting Schedule Selection') RETURNING id",
			(reference, int(farmer_id), crop_name, request.form.get("crop_variety", "").strip(), quantity,
			 preferred_date, preferred_date, preferred_date, request.form.get("preferred_centre", "").strip(),
			 request.form.get("notes", "").strip(), quantity_unit),
		).fetchone()
		if inserted_submission is None:
			raise RuntimeError("Crop submission insert did not return its new record ID")
		db.commit()
	except Exception:
		db.rollback()
		current_app.logger.exception("Could not save crop submission")
		return redirect(url_for("farmer.crop_submission", error="Could not save crop details. Please try again."))

	session["crop_submission_saved"] = {"id": inserted_submission["id"], "crop_name": crop_name, "reference": reference, "preferred_date": preferred_date}
	session.pop("crop_submission_nonce", None)
	session["last_crop_submission_nonce"] = (submission_nonce, inserted_submission["id"])
	return redirect(url_for(
		"farmer.dashboard", submission_id=inserted_submission["id"],
		_anchor=f"submitted-crop-{inserted_submission['id']}",
	), code=303)


def _editable_submission(submission_id: int, farmer_id: int):
	return get_db().execute(
		"SELECT s.* FROM submissions AS s "
		"WHERE s.id = ? AND s.farmer_id = ? "
		"AND s.submission_status = 'Awaiting Schedule Selection' "
		"AND COALESCE(s.booked_quantity_kg, 0) = 0 "
		"AND NOT EXISTS (SELECT 1 FROM procurement_bookings AS b WHERE b.submission_id = s.id)",
		(submission_id, farmer_id),
	).fetchone()


@farmer_bp.route("/crops/<int:submission_id>/edit", methods=["GET", "POST"])
def edit_crop_submission(submission_id: int):
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return redirect(url_for("farmer.login", next=url_for("farmer.dashboard")))
	db = get_db()
	submission = _editable_submission(submission_id, int(farmer_id))
	if submission is None:
		return redirect(url_for("farmer.dashboard", crop_notice="This crop can no longer be edited because it has bookings or is being processed."))
	if request.method == "GET":
		return render_template(
			"farmer/crops/form.html",
			selected_crop=submission["crop_name"],
			selected_date=submission["preferred_date"] or submission["preferred_from_date"] or "",
			selected_illustration=_crop_illustration(submission["crop_name"]),
			form=dict(submission),
			form_error=None,
			form_action=url_for("farmer.edit_crop_submission", submission_id=submission_id),
			is_edit=True,
			saved_submission=None,
		)

	form = {key: request.form.get(key, "").strip() for key in (
		"crop_name", "crop_variety", "quantity", "quantity_unit", "preferred_centre",
		"preferred_date", "notes",
	)}
	try:
		quantity = float(form["quantity"])
	except ValueError:
		quantity = 0
	valid_crops = {"Paddy", "Wheat", "Maize", "Cotton"}
	valid_units = {"Quintal", "kg"}
	try:
		preferred_date = date.fromisoformat(form["preferred_date"])
		valid_dates = preferred_date.isoformat() == form["preferred_date"]
	except ValueError:
		valid_dates = False
	if form["crop_name"] not in valid_crops or quantity <= 0 or form["quantity_unit"] not in valid_units or not valid_dates:
		return render_template(
			"farmer/crops/form.html",
			selected_crop=form["crop_name"],
			selected_date=form["preferred_date"],
			selected_illustration=_crop_illustration(form["crop_name"]),
			form=form,
			form_error="Check the crop, quantity, unit, and date range, then try again.",
			form_action=url_for("farmer.edit_crop_submission", submission_id=submission_id),
			is_edit=True,
			saved_submission=None,
		), 400
	try:
		cursor = db.execute(
			"UPDATE submissions SET crop_name = ?, crop_variety = ?, quantity = ?, quantity_unit = ?, "
			"preferred_date = ?, preferred_from_date = ?, preferred_to_date = ?, preferred_centre = ?, notes = ? "
			"WHERE id = ? AND farmer_id = ? AND submission_status = 'Awaiting Schedule Selection' "
			"AND COALESCE(booked_quantity_kg, 0) = 0 "
			"AND NOT EXISTS (SELECT 1 FROM procurement_bookings AS b WHERE b.submission_id = submissions.id)",
			(form["crop_name"], form["crop_variety"], quantity, form["quantity_unit"],
			 form["preferred_date"], form["preferred_date"], form["preferred_date"],
			 form["preferred_centre"], form["notes"], submission_id, int(farmer_id)),
		)
		if cursor.rowcount != 1:
			db.rollback()
			return redirect(url_for("farmer.dashboard", crop_notice="This crop can no longer be edited."))
		db.commit()
	except Exception:
		db.rollback()
		current_app.logger.exception("Could not update crop submission")
		return redirect(url_for("farmer.dashboard", crop_notice="Could not update crop details. Please try again."))
	return redirect(url_for("farmer.dashboard", crop_notice="Crop details updated."), code=303)


@farmer_bp.post("/crops/<int:submission_id>/delete")
def delete_crop_submission(submission_id: int):
	wants_json = request.accept_mimetypes.best == "application/json"
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		if wants_json:
			return jsonify(error="Authentication required."), 401
		return redirect(url_for("farmer.login", next=url_for("farmer.dashboard")))
	db = get_db()
	try:
		cursor = db.execute(
			"DELETE FROM submissions WHERE id = ? AND farmer_id = ? "
			"AND submission_status = 'Awaiting Schedule Selection' "
			"AND COALESCE(booked_quantity_kg, 0) = 0 "
			"AND NOT EXISTS (SELECT 1 FROM procurement_bookings AS b WHERE b.submission_id = submissions.id)",
			(submission_id, int(farmer_id)),
		)
		if cursor.rowcount != 1:
			db.rollback()
			if wants_json:
				return jsonify(error="This crop cannot be deleted because it has bookings or is being processed."), 409
			return redirect(url_for("farmer.dashboard", crop_notice="This crop cannot be deleted because it has bookings or is being processed."))
		db.commit()
	except Exception:
		db.rollback()
		current_app.logger.exception("Could not delete crop submission")
		if wants_json:
			return jsonify(error="Could not delete crop details. Please try again."), 500
		return redirect(url_for("farmer.dashboard", crop_notice="Could not delete crop details. Please try again."))
	if wants_json:
		return jsonify(message="Crop submission deleted.", submission_id=submission_id)
	return redirect(url_for("farmer.dashboard", crop_notice="Crop submission deleted."), code=303)


@farmer_bp.get("/notifications")
def notification():
	farmer_id = session.get("farmer_id")
	notifications = []
	if isinstance(farmer_id, str) and farmer_id.isdigit():
		rows = get_db().execute(
			"SELECT id, title, message, is_read FROM notifications WHERE farmer_id = ? ORDER BY id DESC",
			(int(farmer_id),),
		).fetchall()
		notifications = [dict(row) for row in rows]
	return render_template("farmer/notifications/index.html", notifications=notifications)


@farmer_bp.post("/notifications/read")
def mark_notifications_read():
	return redirect(url_for("farmer.notification"))


@farmer_bp.post("/notifications/<int:notification_id>/read")
def mark_notification_read(notification_id: int):
	return redirect(url_for("farmer.notification"))


@farmer_bp.get("/tokens")
def my_tokens():
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return redirect(url_for("farmer.login", next=url_for("farmer.my_tokens")))
	tokens = _load_farmer_tokens()
	return render_template("farmer/tokens/index.html", tokens=tokens)


@farmer_bp.get("/api/tokens")
def farmer_tokens_snapshot():
	"""Return the signed-in Farmer's current tokens for silent client refresh."""
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return jsonify(error="Authentication required."), 401
	response = jsonify(tokens=_load_farmer_tokens())
	response.headers["Cache-Control"] = "no-store"
	return response


@farmer_bp.get("/tokens/<booking_ref>")
def view_token(booking_ref: str):
	booking = next((item for item in _load_farmer_tokens() if item["public_ref"] == booking_ref), None)
	if booking is None:
		farmer_id = session.get("farmer_id")
		if not isinstance(farmer_id, str) or not farmer_id.isdigit():
			return redirect(url_for("farmer.login", next=url_for("farmer.view_token", booking_ref=booking_ref)))
		abort(404)
	return render_template("farmer/tokens/detail.html", booking=booking)


@farmer_bp.get("/reschedules")
def my_reschedules():
	return render_template("farmer/reschedules/index.html", reschedule_requests=_load_farmer_reschedule_requests())


@farmer_bp.get("/bookings/<public_ref>/queue")
def booking_queue(public_ref: str):
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return redirect(url_for("farmer.login", next=url_for("farmer.booking_queue", public_ref=public_ref)))
	row = get_db().execute(
		"SELECT b.id AS booking_id, b.public_ref, b.procurement_status, b.booking_request_status, "
		"COALESCE(b.approved_quantity_kg,b.quantity_kg) AS approved_quantity_kg, s.quantity_unit, s.crop_name, "
		"slot.procurement_date, c.name AS centre_name, t.token_number, "
		"q.id AS queue_entry_id, q.queue_status, q.arrival_status, "
		"CASE WHEN q.queue_status IN ('Waiting','Called','In Service') THEN q.current_position ELSE NULL END AS queue_position, "
		"(SELECT COUNT(*) FROM queue_entries AS ahead WHERE ahead.schedule_id=q.schedule_id "
		"AND ahead.queue_status IN ('Waiting','Called','In Service') "
		"AND ahead.current_position < q.current_position) AS ahead "
		"FROM procurement_bookings AS b "
		"JOIN submissions AS s ON s.id = b.submission_id "
		"JOIN procurement_slot_schedules AS slot ON slot.id = b.schedule_id "
		"JOIN procurement_centres AS c ON c.id = slot.centre_id "
		"LEFT JOIN digital_tokens AS t ON t.booking_id = b.id "
		"LEFT JOIN queue_entries AS q ON q.booking_id=b.id "
		"WHERE b.public_ref = ? AND b.farmer_id = ?",
		(public_ref, int(farmer_id)),
	).fetchone()
	if row is None:
		return redirect(url_for("farmer.my_bookings"))
	booking = dict(row)
	booking["queue_completed"] = booking["queue_status"] == "Completed"
	booking["queue_joined"] = booking["queue_active"]
	booking["queue_active"] = booking["queue_entry_id"] is not None and booking["queue_status"] in ("Waiting", "Called", "In Service")
	booking["reschedule_allowed"] = not booking["queue_active"]
	booking["ahead"] = max(0, int(booking["ahead"] or 0))
	booking["waiting_time"] = (
		"Now serving" if booking["queue_status"] in {"Called", "In Service"}
		else f"~ {booking['ahead'] * 15} minutes" if booking["queue_status"] == "Waiting" else None
	)
	if booking["queue_completed"]:
		booking["queue_position"] = None
		booking["ahead"] = 0
		booking["waiting_time"] = None
	booking["approved_quantity_display"] = f"{(int(booking['approved_quantity_kg'] or 0) / (100 if str(booking['quantity_unit'] or 'Quintal').lower().startswith('quintal') else 1)):,.2f}".rstrip("0").rstrip(".")
	return render_template(
		"farmer/queue/detail.html",
		booking=booking,
		realtime_config=realtime_client_config("farmer", farmer_id=int(farmer_id)),
	)


@farmer_bp.get("/queue")
def farmer_queue():
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return redirect(url_for("farmer.login", next=url_for("farmer.farmer_queue")))
	row = get_db().execute(
		"SELECT b.id AS booking_id, b.public_ref, b.procurement_status, b.booking_request_status, "
		"COALESCE(b.approved_quantity_kg,b.quantity_kg) AS approved_quantity_kg, s.quantity_unit, s.crop_name, "
		"slot.procurement_date, c.name AS centre_name, c.verified_address AS centre_address, t.token_number, "
		"q.id AS queue_entry_id, q.queue_status, q.arrival_status, "
		"CASE WHEN q.queue_status IN ('Waiting','Called','In Service') THEN q.current_position ELSE NULL END AS queue_position, "
		"(SELECT COUNT(*) FROM queue_entries AS ahead WHERE ahead.schedule_id=q.schedule_id "
		"AND ahead.queue_status IN ('Waiting','Called','In Service') "
		"AND ahead.current_position < q.current_position) AS ahead "
		"FROM procurement_bookings AS b "
		"JOIN submissions AS s ON s.id = b.submission_id "
		"JOIN procurement_slot_schedules AS slot ON slot.id = b.schedule_id "
		"JOIN procurement_centres AS c ON c.id = slot.centre_id "
		"LEFT JOIN digital_tokens AS t ON t.booking_id = b.id "
		"LEFT JOIN queue_entries AS q ON q.booking_id=b.id "
		"WHERE b.farmer_id = ? AND t.id IS NOT NULL "
		"ORDER BY CASE WHEN q.queue_status IN ('Waiting','Called','In Service') THEN 0 ELSE 1 END, "
		"b.created_at DESC LIMIT 1",
		(int(farmer_id),),
	).fetchone()
	booking = dict(row) if row else {
		"public_ref": "", "crop_name": "No booking yet", "centre_name": "—",
		"procurement_date": "—", "queue_position": "—", "ahead": 0,
		"procurement_status": "Book and get approval to receive a token", "token_number": "—",
		"queue_joined": False, "queue_entry_id": None, "queue_status": None,
	}
	if row:
		booking["queue_completed"] = booking["queue_status"] == "Completed"
		booking["queue_active"] = booking["queue_entry_id"] is not None and booking["queue_status"] in ("Waiting", "Called", "In Service")
		booking["queue_joined"] = booking["queue_active"]
		booking["reschedule_allowed"] = not booking["queue_active"]
		booking["ahead"] = max(0, int(booking["ahead"] or 0))
		booking["waiting_time"] = (
			"Now serving" if booking["queue_status"] in {"Called", "In Service"}
			else f"~ {booking['ahead'] * 15} minutes"
			if booking["queue_status"] == "Waiting" else None
		)
		if booking["queue_completed"]:
			booking["queue_position"] = None
			booking["ahead"] = 0
			booking["waiting_time"] = None
		booking["approved_quantity_display"] = f"{(int(booking['approved_quantity_kg'] or 0) / (100 if str(booking['quantity_unit'] or 'Quintal').lower().startswith('quintal') else 1)):,.2f}".rstrip("0").rstrip(".")
	else:
		booking.update(queue_completed=False, queue_active=False, reschedule_allowed=False, approved_quantity_display=None, waiting_time=None)
	return render_template(
		"farmer/queue/detail.html",
		booking=booking,
		realtime_config=realtime_client_config("farmer", farmer_id=int(farmer_id)),
	)


@farmer_bp.get("/api/queue-tracking/<public_ref>")
def queue_tracking_snapshot(public_ref: str):
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return jsonify(error="Authentication required."), 401
	row = get_db().execute(
		"SELECT b.id AS booking_id, b.public_ref, b.procurement_status, b.booking_request_status, "
		"s.crop_name, s.quantity_unit, COALESCE(b.approved_quantity_kg,b.quantity_kg) AS approved_quantity_kg, "
		"slot.procurement_date, c.name AS centre_name, c.verified_address AS centre_address, t.token_number, "
		"q.id AS queue_entry_id, q.queue_status, q.arrival_status, "
		"CASE WHEN q.queue_status IN ('Waiting','Called','In Service') THEN q.current_position ELSE NULL END AS queue_position, "
		"(SELECT COUNT(*) FROM queue_entries AS ahead WHERE ahead.schedule_id=q.schedule_id "
		"AND ahead.queue_status IN ('Waiting','Called','In Service') "
		"AND ahead.current_position < q.current_position) AS ahead "
		"FROM procurement_bookings AS b "
		"JOIN submissions AS s ON s.id=b.submission_id "
		"JOIN procurement_slot_schedules AS slot ON slot.id=b.schedule_id "
		"JOIN procurement_centres AS c ON c.id=slot.centre_id "
		"LEFT JOIN digital_tokens AS t ON t.booking_id=b.id "
		"LEFT JOIN queue_entries AS q ON q.booking_id=b.id "
		"WHERE b.public_ref=? AND b.farmer_id=?",
		(public_ref, int(farmer_id)),
	).fetchone()
	if row is None:
		return jsonify(error="Booking not found."), 404
	booking = dict(row)
	booking["queue_completed"] = booking["queue_status"] == "Completed"
	booking["queue_active"] = booking["queue_entry_id"] is not None and booking["queue_status"] in ("Waiting", "Called", "In Service")
	booking["queue_joined"] = booking["queue_active"]
	booking["reschedule_allowed"] = not booking["queue_active"]
	booking["queue_active"] = booking["queue_entry_id"] is not None and booking["queue_status"] in ("Waiting", "Called", "In Service")
	booking["reschedule_allowed"] = not booking["queue_active"]
	booking["ahead"] = max(0, int(booking["ahead"] or 0))
	booking["waiting_time"] = None if booking["queue_completed"] else (
		"Now serving" if booking["queue_status"] in {"Called", "In Service"}
		else f"~ {booking['ahead'] * 15} minutes" if booking["queue_status"] == "Waiting" else None
	)
	if booking["queue_completed"]:
		booking["queue_position"] = None
		booking["ahead"] = 0
	booking["approved_quantity_display"] = f"{(int(booking['approved_quantity_kg'] or 0) / (100 if str(booking['quantity_unit'] or 'Quintal').lower().startswith('quintal') else 1)):,.2f}".rstrip("0").rstrip(".")
	response = jsonify(booking)
	response.headers["Cache-Control"] = "no-store"
	return response


@farmer_bp.get("/api/queue-tracking")
def farmer_queue_tracking_snapshot():
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return jsonify(error="Authentication required."), 401
	row = get_db().execute(
		"SELECT b.id AS booking_id, b.public_ref, b.procurement_status, b.booking_request_status, "
		"COALESCE(b.approved_quantity_kg,b.quantity_kg) AS approved_quantity_kg, "
		"s.crop_name, s.quantity_unit, slot.procurement_date, c.name AS centre_name, c.verified_address AS centre_address, t.token_number, "
		"q.id AS queue_entry_id, q.queue_status, q.arrival_status, "
		"CASE WHEN q.queue_status IN ('Waiting','Called','In Service') THEN q.current_position ELSE NULL END AS queue_position, "
		"(SELECT COUNT(*) FROM queue_entries AS ahead WHERE ahead.schedule_id=q.schedule_id "
		"AND ahead.queue_status IN ('Waiting','Called','In Service') AND ahead.current_position < q.current_position) AS ahead "
		"FROM procurement_bookings AS b JOIN submissions AS s ON s.id=b.submission_id "
		"JOIN procurement_slot_schedules AS slot ON slot.id=b.schedule_id "
		"JOIN procurement_centres AS c ON c.id=slot.centre_id "
		"JOIN digital_tokens AS t ON t.booking_id=b.id LEFT JOIN queue_entries AS q ON q.booking_id=b.id "
		"WHERE b.farmer_id=? "
		"ORDER BY CASE WHEN q.queue_status IN ('Waiting','Called','In Service') THEN 0 ELSE 1 END, b.created_at DESC LIMIT 1",
		(int(farmer_id),),
	).fetchone()
	if row is None:
		return jsonify(error="No token-backed booking found."), 404
	booking = dict(row)
	booking["queue_completed"] = booking["queue_status"] == "Completed"
	booking["queue_joined"] = (
		booking["queue_entry_id"] is not None and not booking["queue_completed"]
	)
	booking["queue_active"] = booking["queue_entry_id"] is not None and booking["queue_status"] in ("Waiting", "Called", "In Service")
	booking["reschedule_allowed"] = not booking["queue_active"]
	booking["ahead"] = max(0, int(booking["ahead"] or 0))
	booking["waiting_time"] = None if booking["queue_completed"] else (
		"Now serving" if booking["queue_status"] in {"Called", "In Service"}
		else f"~ {booking['ahead'] * 15} minutes" if booking["queue_status"] == "Waiting" else None
	)
	if booking["queue_completed"]:
		booking["queue_position"] = None
		booking["ahead"] = 0
	booking["approved_quantity_display"] = f"{(int(row['approved_quantity_kg'] or 0) / (100 if str(row['quantity_unit'] or 'Quintal').lower().startswith('quintal') else 1)):,.2f}".rstrip("0").rstrip(".")
	response = jsonify(booking)
	response.headers["Cache-Control"] = "no-store"
	return response


@farmer_bp.get("/api/queue-realtime-token")
def farmer_queue_realtime_token():
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return jsonify(error="Authentication required."), 401
	token = realtime_access_token("farmer", farmer_id=int(farmer_id))
	if token is None:
		return jsonify(error="Realtime is not configured."), 503
	response = jsonify(token=token)
	response.headers["Cache-Control"] = "no-store"
	return response


@farmer_bp.route("/bookings/<public_ref>/reschedule", methods=["GET", "POST"])
def reschedule_booking(public_ref: str):
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return redirect(url_for("farmer.login", next=url_for("farmer.reschedule_booking", public_ref=public_ref)))
	row = get_db().execute(
		"SELECT b.public_ref, s.crop_name, slot.procurement_date, c.name AS centre_name, "
		"q.queue_status, q.id AS queue_entry_id "
		"FROM procurement_bookings AS b "
		"JOIN submissions AS s ON s.id=b.submission_id "
		"JOIN procurement_slot_schedules AS slot ON slot.id=b.schedule_id "
		"JOIN procurement_centres AS c ON c.id=slot.centre_id "
		"LEFT JOIN queue_entries AS q ON q.booking_id=b.id "
		"WHERE b.public_ref=? AND b.farmer_id=?",
		(public_ref, int(farmer_id)),
	).fetchone()
	if row is None:
		abort(404)
	booking = dict(row)
	if booking["queue_entry_id"] is not None and booking["queue_status"] in ("Waiting", "Called", "In Service"):
		if request.method == "POST":
			return jsonify(error="Rescheduling is unavailable after queue check-in."), 409
		abort(404, description="Rescheduling is unavailable after queue check-in.")
	if request.method == "POST":
		return redirect(url_for("farmer.my_reschedules"))
	return render_template("farmer/reschedules/form.html", booking=booking, form={}, reschedule_error=request.args.get("error"))


@farmer_bp.get("/crops/<int:submission_id>/schedules")
def matching_schedules(submission_id: int):
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return redirect(url_for("farmer.login", next=url_for("farmer.matching_schedules", submission_id=submission_id)))
	owned = get_db().execute(
		"SELECT id FROM submissions WHERE id=? AND farmer_id=?",
		(submission_id, int(farmer_id)),
	).fetchone()
	if owned is None:
		abort(404)
	return redirect(url_for("farmer.procurement_schedule", submission_id=submission_id))


def _load_farmer_submissions():
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return []
	rows = get_db().execute(
		"SELECT id, crop_name, crop_variety, quantity, quantity_unit, preferred_date, preferred_from_date, "
		"preferred_to_date, preferred_centre, submission_status, reference, booked_quantity_kg, "
		"EXISTS (SELECT 1 FROM procurement_bookings AS b WHERE b.submission_id = submissions.id) AS has_booking, "
		"(SELECT b.public_ref FROM procurement_bookings AS b LEFT JOIN digital_tokens AS t ON t.booking_id = b.id WHERE b.submission_id = submissions.id "
		"ORDER BY CASE WHEN b.booking_request_status IN ('Pending', 'Pending Approval') THEN 0 WHEN t.token_status IS NOT NULL AND t.token_status <> 'Cancelled' THEN 1 WHEN b.booking_request_status IN ('Approved', 'Approved Legacy') THEN 2 ELSE 3 END, b.id DESC LIMIT 1) AS action_booking_ref, "
		"(SELECT b.booking_request_status FROM procurement_bookings AS b LEFT JOIN digital_tokens AS t ON t.booking_id = b.id WHERE b.submission_id = submissions.id "
		"ORDER BY CASE WHEN b.booking_request_status IN ('Pending', 'Pending Approval') THEN 0 WHEN t.token_status IS NOT NULL AND t.token_status <> 'Cancelled' THEN 1 WHEN b.booking_request_status IN ('Approved', 'Approved Legacy') THEN 2 ELSE 3 END, b.id DESC LIMIT 1) AS action_booking_status, "
		"(SELECT b.procurement_status FROM procurement_bookings AS b LEFT JOIN digital_tokens AS t ON t.booking_id = b.id WHERE b.submission_id = submissions.id "
		"ORDER BY CASE WHEN b.booking_request_status IN ('Pending', 'Pending Approval') THEN 0 WHEN t.token_status IS NOT NULL AND t.token_status <> 'Cancelled' THEN 1 WHEN b.booking_request_status IN ('Approved', 'Approved Legacy') THEN 2 ELSE 3 END, b.id DESC LIMIT 1) AS action_procurement_status, "
		"(SELECT t.token_status FROM procurement_bookings AS b LEFT JOIN digital_tokens AS t ON t.booking_id = b.id "
		"WHERE b.submission_id = submissions.id ORDER BY CASE WHEN b.booking_request_status IN ('Pending', 'Pending Approval') THEN 0 WHEN t.token_status IS NOT NULL AND t.token_status <> 'Cancelled' THEN 1 WHEN b.booking_request_status IN ('Approved', 'Approved Legacy') THEN 2 ELSE 3 END, b.id DESC LIMIT 1) AS action_token_status, "
		"NOT EXISTS (SELECT 1 FROM procurement_bookings AS b WHERE b.submission_id = submissions.id) "
		"AND COALESCE(booked_quantity_kg, 0) = 0 "
		"AND submission_status = 'Awaiting Schedule Selection' AS can_manage FROM submissions "
		"WHERE farmer_id = ? ORDER BY id DESC",
		(int(farmer_id),),
	).fetchall()
	submissions = []
	for row in rows:
		item = {**dict(row), "crop_illustration": _crop_illustration(row["crop_name"])}
		booking_status = item.get("action_booking_status")
		token_status = item.get("action_token_status")
		item["changes_locked"] = bool(
			item.get("has_booking")
			or Decimal(str(item.get("booked_quantity_kg") or 0)) > 0
			or item.get("submission_status") in {
				"Booking Request Pending", "Booked", "Approved", "Processing",
				"In Progress", "Partially Procured", "Completed",
			}
		)
		if booking_status in ("Pending", "Pending Approval"):
			item["action_type"] = "bookings"
		elif token_status and token_status != "Cancelled":
			item["action_type"] = "token"
		elif item.get("has_booking") and booking_status in ("Approved", "Approved Legacy"):
			item["action_type"] = "bookings"
		elif item.get("submission_status") == "Awaiting Schedule Selection":
			item["action_type"] = "schedules"
		else:
			item["action_type"] = "bookings"
		submissions.append(item)
	return submissions


def _load_farmer_tokens():
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return []
	rows = get_db().execute(
		"SELECT t.token_number, t.token_status, t.created_at, b.public_ref, b.farmer_id, f.name AS farmer_name, "
		"COALESCE(b.approved_quantity_kg, b.quantity_kg) AS approved_quantity_kg, s.crop_name, s.crop_variety, s.quantity_unit, "
		"q.current_position AS queue_position, q.queue_status, "
		"(SELECT COUNT(*) FROM queue_entries AS ahead WHERE ahead.schedule_id=q.schedule_id "
		"AND ahead.queue_status IN ('Waiting','Called','In Service') "
		"AND ahead.current_position < q.current_position) AS ahead, "
		"slot.procurement_date, c.name AS centre_name, c.verified_address AS centre_address "
		"FROM digital_tokens AS t "
		"JOIN procurement_bookings AS b ON b.id = t.booking_id "
		"JOIN farmers AS f ON f.id = b.farmer_id "
		"JOIN submissions AS s ON s.id = b.submission_id "
		"JOIN procurement_slot_schedules AS slot ON slot.id = b.schedule_id "
		"JOIN procurement_centres AS c ON c.id = slot.centre_id "
		"LEFT JOIN queue_entries AS q ON q.booking_id=b.id "
		"WHERE b.farmer_id = ? ORDER BY t.id DESC",
		(int(farmer_id),),
	).fetchall()
	status_labels = {"Active": ("active", "Active"), "Verified": ("verified", "Verified"), "Used": ("used", "Used"), "Cancelled": ("cancelled", "Cancelled")}
	tokens = []
	for row in rows:
		item = dict(row)
		unit = item["quantity_unit"] or "Quintal"
		divisor = 100 if str(unit).lower().startswith("quintal") else 1
		item["quantity_unit"] = unit
		item["approved_quantity"] = item["approved_quantity_kg"] / divisor
		item["approved_quantity_display"] = f"{item['approved_quantity']:,.2f}".rstrip("0").rstrip(".")
		item["queue_active"] = item["queue_status"] in ("Waiting", "Called", "In Service") and item["queue_position"] is not None
		item["ahead"] = max(0, int(item.get("ahead") or 0))
		item["waiting_time"] = (
			"Now serving" if item["queue_status"] in {"Called", "In Service"}
			else f"~ {item['ahead'] * 15} minutes" if item["queue_status"] == "Waiting" else None
		)
		if item["token_status"] in {"Used", "Cancelled"}:
			item["queue_position"] = None
			item["waiting_time"] = None
		item["token_status_class"], item["token_status_label"] = status_labels.get(
			item["token_status"], (str(item["token_status"] or "unknown").lower(), item["token_status"] or "Unknown")
		)
		tokens.append(item)
	return tokens


def _load_farmer_reschedule_requests():
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return []
	rows = get_db().execute(
		"SELECT r.status, r.preferred_date, r.review_note, b.public_ref, s.crop_name, slot.procurement_date AS current_date "
		"FROM booking_reschedule_requests AS r "
		"JOIN procurement_bookings AS b ON b.id = r.booking_id "
		"JOIN submissions AS s ON s.id = b.submission_id "
		"JOIN procurement_slot_schedules AS slot ON slot.id = b.schedule_id "
		"WHERE b.farmer_id = ? ORDER BY r.id DESC",
		(int(farmer_id),),
	).fetchall()
	return [dict(row) for row in rows]


def _load_dashboard_crop_progress(submissions):
	progress = []
	for submission in submissions:
		unit = submission["quantity_unit"] or "Quintal"
		is_quintal = str(unit).lower().startswith("quintal")
		total_kg = Decimal(str(submission["quantity"])) * (100 if is_quintal else 1)
		booking_totals = get_db().execute(
			"SELECT "
			"COALESCE(SUM(CASE WHEN procurement_status = 'Completed' "
			"THEN COALESCE(approved_quantity_kg, quantity_kg) ELSE 0 END), 0) AS completed_kg, "
			"COALESCE(SUM(CASE WHEN booking_request_status IN ('Approved', 'Approved Legacy') "
			"AND COALESCE(procurement_status, '') <> 'Completed' "
			"THEN COALESCE(approved_quantity_kg, quantity_kg) ELSE 0 END), 0) AS active_approved_kg "
			"FROM procurement_bookings WHERE submission_id = ?",
			(submission["id"],),
		).fetchone()
		completed_kg = Decimal(str(booking_totals["completed_kg"] if booking_totals else 0))
		approved_kg = Decimal(str(booking_totals["active_approved_kg"] if booking_totals else 0))
		available_kg = max(Decimal(0), total_kg - completed_kg)
		remaining_kg = max(Decimal(0), available_kg - approved_kg)
		if available_kg <= 0:
			continue
		divisor = 100 if is_quintal else 1
		progress.append({
			"submission_id": submission["id"],
			"reference": submission["reference"],
			"crop_name": submission["crop_name"],
			"crop_variety": submission["crop_variety"],
			"quantity_unit": unit,
			"total": f"{available_kg / divisor:.2f}".rstrip("0").rstrip("."),
			"approved": f"{approved_kg / divisor:.2f}".rstrip("0").rstrip("."),
			"remaining": f"{remaining_kg / divisor:.2f}".rstrip("0").rstrip("."),
			"remaining_kg": float(remaining_kg),
			"submission_status": submission["submission_status"] or "Awaiting Schedule Selection",
		})
	return progress


@farmer_bp.get("/bookings/<public_ref>/request")
def booking_request_submitted(public_ref: str):
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return redirect(url_for("farmer.login", next=url_for("farmer.booking_request_submitted", public_ref=public_ref)))
	row = get_db().execute(
		"SELECT b.public_ref, b.quantity_kg, b.booking_request_status, b.rejection_reason, "
		"s.crop_name, s.quantity_unit, slot.procurement_date, c.name AS centre_name, t.token_number "
		"FROM procurement_bookings AS b "
		"JOIN submissions AS s ON s.id = b.submission_id "
		"JOIN procurement_slot_schedules AS slot ON slot.id = b.schedule_id "
		"JOIN procurement_centres AS c ON c.id = slot.centre_id "
		"LEFT JOIN digital_tokens AS t ON t.booking_id = b.id "
		"WHERE b.public_ref = ? AND b.farmer_id = ?",
		(public_ref, int(farmer_id)),
	).fetchone()
	if row is None:
		return redirect(url_for("farmer.my_bookings"))
	booking = dict(row)
	unit = booking["quantity_unit"] or "Quintal"
	booking["requested_quantity"] = booking["quantity_kg"] / 100 if str(unit).lower().startswith("quintal") else booking["quantity_kg"]
	booking["quantity_unit"] = unit
	return render_template("farmer/bookings/request_status.html", booking=booking)


def _load_available_crop_options(preferred_date: str) -> list[str]:
	"""Return crop names with at least one published available slot on a date."""
	if not preferred_date:
		return []
	today = application_today().isoformat()
	rows = get_db().execute(
		"SELECT DISTINCT s.crop_name FROM procurement_slot_schedules s "
		"JOIN procurement_centres c ON c.id=s.centre_id "
		"WHERE s.publish_status='Published' AND s.status='Open' AND c.is_active=1 "
		"AND s.procurement_date=? AND s.procurement_date>=? "
		"AND (s.booking_deadline IS NULL OR SUBSTRING(s.booking_deadline,1,10)>=?) "
		"AND (s.capacity_kg - COALESCE((SELECT SUM(COALESCE(b.approved_quantity_kg,b.quantity_kg)) "
		"FROM procurement_bookings b WHERE b.schedule_id=s.id "
		"AND b.booking_request_status IN ('Approved','Approved Legacy')),0))>0 "
		"ORDER BY s.crop_name",
		(preferred_date, today, today),
	).fetchall()
	return [str(row["crop_name"]) for row in rows if row["crop_name"]]


def _load_available_slots_by_crop(preferred_date: str) -> dict[str, list[dict]]:
	"""Return available published schedules grouped by crop for one date."""
	return {
		crop: _load_available_procurement_slots(crop, preferred_date)
		for crop in _load_available_crop_options(preferred_date)
	}


@farmer_bp.get("/marketplace/opportunities")
def opportunities():
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return redirect(url_for("farmer.login", next=url_for("farmer.opportunities")))
	search = request.args.get("q", "").strip()
	return render_template(
		"farmer/marketplace/opportunities.html",
		demands=[],
		search=search,
	)


@farmer_bp.get("/marketplace/demands/<public_ref>")
def demand_detail(public_ref: str):
	if not session.get("farmer_id"):
		return redirect(url_for("farmer.login", next=url_for("farmer.demand_detail", public_ref=public_ref)))
	abort(404)


@farmer_bp.post("/marketplace/demands/<public_ref>/reserve")
def submit_offer(public_ref: str):
	if not session.get("farmer_id"):
		return redirect(url_for("farmer.login", next=url_for("farmer.opportunities")))
	return redirect(url_for("farmer.opportunities"))


@farmer_bp.get("/marketplace/offers")
def my_offers():
	if not session.get("farmer_id"):
		return redirect(url_for("farmer.login", next=url_for("farmer.my_offers")))
	return render_template("farmer/marketplace/my_offers.html", offers=[])


@farmer_bp.get("/marketplace/offers/<public_ref>")
def offer_detail(public_ref: str):
	if not session.get("farmer_id"):
		return redirect(url_for("farmer.login", next=url_for("farmer.offer_detail", public_ref=public_ref)))
	abort(404)
