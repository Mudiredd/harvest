"""Farmer-facing page routes; form handling is intentionally not implemented."""

from datetime import date
from decimal import Decimal, InvalidOperation
import secrets

from flask import Blueprint, current_app, redirect, render_template, request, session, url_for
from werkzeug.security import check_password_hash, generate_password_hash

from database.database import get_db
from services.auth_service import authenticate_farmer

farmer_bp = Blueprint("farmer", __name__)

CROP_ILLUSTRATIONS = {
	"paddy": "crop-paddy.svg",
	"wheat": "crop-wheat.svg",
	"maize": "crop-maize.svg",
	"cotton": "crop-cotton.svg",
}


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
	return render_template(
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
	)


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
	farmer = authenticate_farmer(
		request.form.get("mobile", ""), request.form.get("password", "")
	)
	if farmer is None:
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
	next_url = request.form.get("next", "")
	if next_url.startswith("/farmer/") and not next_url.startswith("//"):
		return redirect(next_url)
	return redirect(url_for("farmer.dashboard"))


@farmer_bp.get("/register")
@farmer_bp.post("/register")
def register():
	"""Register a Farmer account and start a session."""
	if request.method == "GET":
		return render_template("farmer/auth/register.html", register_error=None)

	name = request.form.get("name", "").strip()
	mobile = request.form.get("mobile", "").strip()
	village = request.form.get("village", "").strip()
	district = request.form.get("district", "").strip()
	password = request.form.get("password", "")
	form_data = {
		"name": name,
		"mobile": mobile,
		"village": village,
		"district": district,
	}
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
			"VALUES (?, ?, ?, ?, ?)",
			(name, mobile, village, district, generate_password_hash(password)),
		)
		db.commit()
	except Exception as exc:
		db.rollback()
		if "UNIQUE constraint failed: farmers.phone" in str(exc):
			return render_template(
				"farmer/auth/register.html",
				register_error="An account with that mobile number already exists. Please log in.",
				form=form_data,
			), 409
		current_app.logger.exception("Farmer registration failed")
		return render_template(
			"farmer/auth/register.html",
			register_error="We could not create your account. Please try again.",
			form=form_data,
		), 500

	session.clear()
	session["farmer_id"] = str(cursor.lastrowid)
	session["farmer_name"] = name
	return redirect(url_for("farmer.dashboard"))


@farmer_bp.get("/forgot-password")
def forgot_password():
	return render_template("farmer/auth/forgot_password.html")


@farmer_bp.get("/verify-otp")
def verify_otp():
	return render_template("farmer/auth/verify_otp.html")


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
	rows = get_db().execute(
		"SELECT s.id, s.public_ref, s.crop_name, s.crop_variety, s.procurement_date, "
		"s.start_time, s.end_time, s.capacity_kg, s.booked_quantity_kg, s.status, "
		"s.quantity_unit, s.instructions, c.name AS centre_name "
		"FROM procurement_slot_schedules AS s "
		"JOIN procurement_centres AS c ON c.id = s.centre_id "
		"WHERE s.publish_status = 'Published' AND s.status = 'Open' "
		"AND (s.capacity_kg - s.booked_quantity_kg) > 0 "
		"ORDER BY s.procurement_date, s.start_time"
	).fetchall()
	upcoming_schedule = []
	for row in rows:
		item = dict(row)
		item["remaining_quantity"] = max(0, item["capacity_kg"] - item["booked_quantity_kg"])
		item["display_unit"] = item["quantity_unit"] if item["quantity_unit"] else "Quintal"
		if str(item["display_unit"]).lower().startswith("quintal"):
			item["remaining_quantity"] = item["remaining_quantity"] / 100
		upcoming_schedule.append(item)
	return render_template(
		"farmer/schedules/index.html",
		upcoming_schedule=upcoming_schedule,
		booking_error=request.args.get("error"),
	)


@farmer_bp.route("/schedule/<int:schedule_id>/book", methods=["GET", "POST"])
def request_schedule_booking(schedule_id: int):
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return redirect(url_for("farmer.login", next=url_for("farmer.request_schedule_booking", schedule_id=schedule_id)))

	db = get_db()
	schedule = db.execute(
		"SELECT s.*, c.name AS centre_name, (s.capacity_kg - s.booked_quantity_kg) AS remaining_kg "
		"FROM procurement_slot_schedules AS s "
		"JOIN procurement_centres AS c ON c.id = s.centre_id "
		"WHERE s.id = ? AND s.publish_status = 'Published' AND s.status = 'Open'",
		(schedule_id,),
	).fetchone()
	submission = db.execute(
		"SELECT * FROM submissions WHERE farmer_id = ? AND crop_name = (SELECT crop_name FROM procurement_slot_schedules WHERE id = ?) "
		"AND submission_status = 'Awaiting Schedule Selection' ORDER BY id DESC LIMIT 1",
		(int(farmer_id), schedule_id),
	).fetchone()
	if schedule is None:
		return redirect(url_for("farmer.procurement_schedule", error="This schedule slot is no longer available."))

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
		available_kg = min(schedule["remaining_kg"], submission["quantity"] * (100 if str(quantity_unit).lower().startswith("quintal") else 1) - submission["booked_quantity_kg"])
		if quantity_kg > available_kg:
			context = booking_form_context(submission)
			return render_template("farmer/bookings/form.html", schedule=dict(schedule), submission=dict(submission), booking_error="The quantity exceeds your submitted or available capacity.", **context), 400
		booking_ref = f"BKG-{secrets.token_hex(5).upper()}"
		try:
			db.execute(
				"INSERT INTO procurement_bookings (public_ref, submission_id, schedule_id, farmer_id, quantity_kg, queue_sequence, booking_request_status) "
				"VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(queue_sequence), 0) + 1 FROM procurement_bookings WHERE schedule_id = ?), 'Pending')",
				(booking_ref, submission["id"], schedule_id, int(farmer_id), quantity_kg, schedule_id),
			)
			db.execute("UPDATE procurement_slot_schedules SET booked_quantity_kg = booked_quantity_kg + ? WHERE id = ?", (quantity_kg, schedule_id))
			db.execute("UPDATE submissions SET booked_quantity_kg = booked_quantity_kg + ?, submission_status = 'Booking Request Pending' WHERE id = ?", (quantity_kg, submission["id"]))
			db.commit()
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
	bookings = []
	if isinstance(farmer_id, str) and farmer_id.isdigit():
		rows = get_db().execute(
			"SELECT b.public_ref, b.quantity_kg, b.queue_sequence, b.status, b.procurement_status, "
			"b.booking_request_status, b.rejection_reason, s.crop_name, s.quantity_unit, "
			"slot.procurement_date, c.name AS centre_name, t.token_number "
			"FROM procurement_bookings AS b "
			"JOIN submissions AS s ON s.id = b.submission_id "
			"JOIN procurement_slot_schedules AS slot ON slot.id = b.schedule_id "
			"JOIN procurement_centres AS c ON c.id = slot.centre_id "
			"LEFT JOIN digital_tokens AS t ON t.booking_id = b.id "
			"WHERE b.farmer_id = ? ORDER BY b.created_at DESC",
			(int(farmer_id),),
		).fetchall()
		for row in rows:
			item = dict(row)
			unit = item["quantity_unit"] or "Quintal"
			if str(unit).lower().startswith("quintal"):
				item["requested_quantity"] = item["quantity_kg"] / 100
			else:
				item["requested_quantity"] = item["quantity_kg"]
			item["quantity_unit"] = unit
			item["centre_name"] = item["centre_name"]
			item["public_ref"] = item["public_ref"]
			item["queue_position"] = item["queue_sequence"]
			bookings.append(item)
	return render_template("farmer/bookings/index.html", bookings=bookings)


@farmer_bp.get("/crops/new")
def crop_submission():
	selected_crop = request.args.get("crop_name", "")
	return render_template(
		"farmer/crops/form.html",
		selected_crop=selected_crop,
		selected_date=request.args.get("preferred_date", ""),
		selected_illustration=_crop_illustration(selected_crop),
		form=None,
		form_error=request.args.get("error"),
		saved_submission=session.pop("crop_submission_saved", None),
	)


@farmer_bp.post("/crops/new")
def crop_submission_submit():
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return redirect(url_for("farmer.login", next=url_for("farmer.crop_submission")))
	crop_name = request.form.get("crop_name", "").strip()
	quantity_text = request.form.get("quantity", "").strip()
	quantity_unit = request.form.get("quantity_unit", "Quintal").strip()
	try:
		quantity = float(quantity_text)
	except ValueError:
		quantity = 0
	if not crop_name or quantity <= 0:
		return redirect(url_for("farmer.crop_submission", error="Enter a crop and valid quantity."))
	reference = f"CRP-{secrets.token_hex(5).upper()}"
	db = get_db()
	try:
		db.execute(
			"INSERT INTO submissions (reference, farmer_id, crop_name, crop_variety, quantity, preferred_date, preferred_from_date, preferred_to_date, preferred_centre, notes, quantity_unit, submission_status) "
			"VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Awaiting Schedule Selection')",
			(reference, int(farmer_id), crop_name, request.form.get("crop_variety", "").strip(), quantity,
			 request.form.get("preferred_from_date", ""), request.form.get("preferred_from_date", ""),
			 request.form.get("preferred_to_date", ""), request.form.get("preferred_centre", "").strip(),
			 request.form.get("notes", "").strip(), quantity_unit),
		)
		db.commit()
	except Exception:
		db.rollback()
		current_app.logger.exception("Could not save crop submission")
		return redirect(url_for("farmer.crop_submission", error="Could not save crop details. Please try again."))
	session["crop_submission_saved"] = {"id": db.execute("SELECT id FROM submissions WHERE reference = ?", (reference,)).fetchone()[0], "crop_name": crop_name, "reference": reference}
	return redirect(url_for("farmer.crop_submission"), code=303)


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
			selected_date=submission["preferred_from_date"] or "",
			selected_illustration=_crop_illustration(submission["crop_name"]),
			form=dict(submission),
			form_error=None,
			form_action=url_for("farmer.edit_crop_submission", submission_id=submission_id),
			is_edit=True,
			saved_submission=None,
		)

	form = {key: request.form.get(key, "").strip() for key in (
		"crop_name", "crop_variety", "quantity", "quantity_unit", "preferred_centre",
		"preferred_from_date", "preferred_to_date", "notes",
	)}
	try:
		quantity = float(form["quantity"])
	except ValueError:
		quantity = 0
	valid_crops = {"Paddy", "Wheat", "Maize", "Cotton"}
	valid_units = {"Quintal", "kg"}
	try:
		from_date = date.fromisoformat(form["preferred_from_date"])
		to_date = date.fromisoformat(form["preferred_to_date"])
		valid_dates = from_date <= to_date
	except ValueError:
		valid_dates = False
	if form["crop_name"] not in valid_crops or quantity <= 0 or form["quantity_unit"] not in valid_units or not valid_dates:
		return render_template(
			"farmer/crops/form.html",
			selected_crop=form["crop_name"],
			selected_date=form["preferred_from_date"],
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
			 form["preferred_from_date"], form["preferred_from_date"], form["preferred_to_date"],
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
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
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
			return redirect(url_for("farmer.dashboard", crop_notice="This crop cannot be deleted because it has bookings or is being processed."))
		db.commit()
	except Exception:
		db.rollback()
		current_app.logger.exception("Could not delete crop submission")
		return redirect(url_for("farmer.dashboard", crop_notice="Could not delete crop details. Please try again."))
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
	return render_template("farmer/tokens/index.html", tokens=_load_farmer_tokens())


@farmer_bp.get("/tokens/<booking_ref>")
def view_token(booking_ref: str):
	booking = next((item for item in _load_farmer_tokens() if item["public_ref"] == booking_ref), None)
	if booking is None:
		booking = {"public_ref": booking_ref, "crop_name": "Crop Booking", "token_number": "Pending", "procurement_date": "To be confirmed", "centre_name": "Procurement Centre", "queue_position": "—"}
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
		"SELECT b.public_ref, b.queue_sequence AS queue_position, b.procurement_status, "
		"b.booking_request_status, s.crop_name, slot.procurement_date, c.name AS centre_name, "
		"t.token_number, (SELECT COUNT(*) FROM procurement_bookings AS ahead "
		"WHERE ahead.schedule_id = b.schedule_id AND ahead.queue_sequence < b.queue_sequence "
		"AND ahead.booking_request_status NOT IN ('Rejected', 'Cancelled')) AS ahead "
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
	return render_template("farmer/queue/detail.html", booking=dict(row))


@farmer_bp.get("/queue")
def farmer_queue():
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		if farmer_id == "demo-farmer":
			booking = {
				"public_ref": "PADDY1025", "crop_name": "Paddy", "centre_name": "Centre A",
				"procurement_date": "18 Dec 2026", "queue_position": 1, "ahead": 0,
				"procurement_status": "Waiting in Queue", "token_number": "HL-1025",
			}
			return render_template("farmer/queue/detail.html", booking=booking)
		return redirect(url_for("farmer.login", next=url_for("farmer.farmer_queue")))
	row = get_db().execute(
		"SELECT b.public_ref, b.queue_sequence AS queue_position, b.procurement_status, "
		"b.booking_request_status, s.crop_name, slot.procurement_date, c.name AS centre_name, "
		"t.token_number, (SELECT COUNT(*) FROM procurement_bookings AS ahead "
		"WHERE ahead.schedule_id = b.schedule_id AND ahead.queue_sequence < b.queue_sequence "
		"AND ahead.booking_request_status NOT IN ('Rejected', 'Cancelled')) AS ahead "
		"FROM procurement_bookings AS b "
		"JOIN submissions AS s ON s.id = b.submission_id "
		"JOIN procurement_slot_schedules AS slot ON slot.id = b.schedule_id "
		"JOIN procurement_centres AS c ON c.id = slot.centre_id "
		"LEFT JOIN digital_tokens AS t ON t.booking_id = b.id "
		"WHERE b.farmer_id = ? ORDER BY b.created_at DESC LIMIT 1",
		(int(farmer_id),),
	).fetchone()
	booking = dict(row) if row else {
		"public_ref": "", "crop_name": "No booking yet", "centre_name": "—",
		"procurement_date": "—", "queue_position": "—", "ahead": 0,
		"procurement_status": "Book a schedule to start tracking", "token_number": "—",
	}
	return render_template("farmer/queue/detail.html", booking=booking)


@farmer_bp.route("/bookings/<public_ref>/reschedule", methods=["GET", "POST"])
def reschedule_booking(public_ref: str):
	if request.method == "POST":
		return redirect(url_for("farmer.my_reschedules"))
	booking = {"public_ref": public_ref, "crop_name": "Crop booking", "centre_name": "Procurement Centre", "procurement_date": "To be confirmed"}
	return render_template("farmer/reschedules/form.html", booking=booking, form={}, reschedule_error=request.args.get("error"))


@farmer_bp.get("/crops/<int:submission_id>/schedules")
def matching_schedules(submission_id: int):
	return redirect(url_for("farmer.procurement_schedule"))


def _load_farmer_submissions():
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return []
	rows = get_db().execute(
		"SELECT id, crop_name, crop_variety, quantity, quantity_unit, preferred_date, preferred_from_date, "
		"preferred_to_date, preferred_centre, submission_status, reference, booked_quantity_kg, "
		"NOT EXISTS (SELECT 1 FROM procurement_bookings AS b WHERE b.submission_id = submissions.id) "
		"AND COALESCE(booked_quantity_kg, 0) = 0 "
		"AND submission_status = 'Awaiting Schedule Selection' AS can_manage FROM submissions "
		"WHERE farmer_id = ? ORDER BY id DESC",
		(int(farmer_id),),
	).fetchall()
	return [{**dict(row), "crop_illustration": _crop_illustration(row["crop_name"])} for row in rows]


def _load_farmer_tokens():
	farmer_id = session.get("farmer_id")
	if not isinstance(farmer_id, str) or not farmer_id.isdigit():
		return []
	rows = get_db().execute(
		"SELECT t.token_number, b.public_ref, b.quantity_kg, s.crop_name, slot.procurement_date, c.name AS centre_name "
		"FROM digital_tokens AS t "
		"JOIN procurement_bookings AS b ON b.id = t.booking_id "
		"JOIN submissions AS s ON s.id = b.submission_id "
		"JOIN procurement_slot_schedules AS slot ON slot.id = b.schedule_id "
		"JOIN procurement_centres AS c ON c.id = slot.centre_id "
		"WHERE b.farmer_id = ? ORDER BY t.id DESC",
		(int(farmer_id),),
	).fetchall()
	return [dict(row) for row in rows]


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
		total_kg = submission["quantity"] * (100 if is_quintal else 1)
		approved_row = get_db().execute(
			"SELECT COALESCE(SUM(quantity_kg), 0) FROM procurement_bookings "
			"WHERE submission_id = ? AND booking_request_status IN ('Approved', 'Approved Legacy')",
			(submission["id"],),
		).fetchone()
		reserved_row = get_db().execute(
			"SELECT COALESCE(SUM(quantity_kg), 0) FROM procurement_bookings "
			"WHERE submission_id = ? AND booking_request_status NOT IN ('Rejected', 'Cancelled')",
			(submission["id"],),
		).fetchone()
		approved_kg = approved_row[0] if approved_row else 0
		reserved_kg = reserved_row[0] if reserved_row else 0
		remaining_kg = max(0, total_kg - approved_kg)
		divisor = 100 if is_quintal else 1
		progress.append({
			"reference": submission["reference"],
			"crop_name": submission["crop_name"],
			"crop_variety": submission["crop_variety"],
			"quantity_unit": unit,
			"total": f"{total_kg / divisor:.2f}".rstrip("0").rstrip("."),
			"approved": f"{approved_kg / divisor:.2f}".rstrip("0").rstrip("."),
			"reserved": f"{reserved_kg / divisor:.2f}".rstrip("0").rstrip("."),
			"remaining": f"{remaining_kg / divisor:.2f}".rstrip("0").rstrip("."),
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
