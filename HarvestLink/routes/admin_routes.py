"""Authenticated Procurement Centre administration routes."""

from __future__ import annotations

import secrets
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
from functools import wraps
from urllib.parse import urlparse

from flask import Blueprint, abort, current_app, jsonify, redirect, render_template, request, session, url_for

from database.database import get_db
from services.admin_auth_service import authenticate_admin, resolve_admin_context
from services.date_service import application_today, procurement_date_is_today
from services.realtime_auth_service import realtime_access_token

admin_bp = Blueprint("admin", __name__, url_prefix="/procurement-center")
FARMER_SUPPORTED_CROPS = frozenset({"Paddy", "Wheat", "Maize", "Cotton"})


def _admin_csrf_ok() -> bool:
    expected = session.get("admin_csrf_token", "")
    supplied = request.form.get("csrf_token", "") or request.headers.get("X-CSRF-Token", "")
    return bool(expected and supplied and __import__("hmac").compare_digest(expected, supplied))


def current_admin_context() -> dict | None:
    admin_id = session.get("admin_id")
    if not isinstance(admin_id, int):
        return None
    context = resolve_admin_context(get_db(), admin_id)
    if context is None:
        session.pop("admin_id", None)
        session.pop("admin_centre_id", None)
        session.pop("admin_name", None)
        return None
    if session.get("admin_centre_id") != context["centre_id"]:
        session.pop("admin_id", None)
        session.pop("admin_centre_id", None)
        session.pop("admin_name", None)
        return None
    return context


def admin_login_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        context = current_admin_context()
        if context is None:
            if request.path.startswith("/procurement-center/api/"):
                return jsonify(error="Your Admin session has expired. Please sign in again."), 401
            return redirect(url_for("admin.login", next=request.full_path.rstrip("?")))
        if request.method not in {"GET", "HEAD", "OPTIONS"} and not _admin_csrf_ok():
            if request.path.startswith("/procurement-center/api/"):
                return jsonify(error="The request token is invalid or expired. Reload the page and try again."), 400
            return abort(400, description="The form expired or is invalid. Reload and try again.")
        return view(*args, **kwargs)

    return wrapped


def _safe_next(value: str) -> str | None:
    if not value:
        return None
    parsed = urlparse(value)
    if parsed.scheme or parsed.netloc or not value.startswith("/procurement-center/") or value.startswith("//"):
        return None
    return value

def _page(template: str, **context):
    admin = current_admin_context()
    return render_template(template, admin=admin, **context)


def _schedule_progress(required_kg: int, actual_kg: int) -> dict:
    required = max(0, int(required_kg or 0))
    actual = max(0, int(actual_kg or 0))
    capped_actual = min(required, actual) if required else 0
    return {
        "required_kg": required,
        "actual_kg": capped_actual,
        "remaining_kg": max(0, required - capped_actual),
        "progress_percent": min(100.0, capped_actual / required * 100) if required else 0.0,
        "completed": bool(required and capped_actual >= required),
    }


def _capacity_transfer(source_capacity_kg: int, target_capacity_kg: int, amount_kg: int,
                       source_floor_kg: int, required_total_kg: int) -> tuple[int, int]:
    """Validate an in-group capacity move while preserving the original required total."""
    source = int(source_capacity_kg)
    target = int(target_capacity_kg)
    amount = int(amount_kg)
    floor = max(0, int(source_floor_kg))
    required = int(required_total_kg)
    if amount <= 0 or source - amount < floor:
        raise ValueError("Reallocation exceeds the source date's unprocured capacity after approved bookings.")
    if target < 0 or required <= 0:
        raise ValueError("Schedule capacity and required quantity must be positive.")
    # Moving the same amount from one slot to another preserves the group total,
    # even when the schedule contains more than two daily slots.
    return source - amount, target + amount


def _daily_plan_metrics(planned_kg: int, actual_kg: int) -> dict:
    planned = max(0, int(planned_kg or 0))
    actual = max(0, int(actual_kg or 0))
    return {
        "planned_kg": planned,
        "actual_kg": actual,
        "shortfall_kg": max(0, planned - actual),
    }


def _schedule_group_totals(centre_id: int, *, selected_date: str | None = None) -> list[dict]:
    """Return required, planned and receipt-derived totals for active published groups."""
    date_filter = "AND slot.procurement_date = ? " if selected_date else ""
    parameters = (centre_id, selected_date) if selected_date else (centre_id,)
    rows = get_db().execute(
        "SELECT slot.schedule_group_ref, MAX(slot.schedule_title) AS title, "
        "MAX(slot.crop_name) AS crop_name, MAX(slot.crop_variety) AS crop_variety, "
        "MAX(slot.procurement_start_date) AS date_from, MAX(slot.procurement_end_date) AS date_to, "
        "MAX(slot.required_quantity_kg) AS required_kg, "
        "SUM(CASE WHEN slot.status <> 'Cancelled' THEN slot.capacity_kg ELSE 0 END) AS planned_kg, "
        "COALESCE((SELECT SUM(LEAST(COALESCE(booking.approved_quantity_kg,booking.quantity_kg), "
        "COALESCE((SELECT SUM(receipt.received_quantity_kg) FROM procurement_receipts receipt "
        "WHERE receipt.booking_id=booking.id),0))) FROM procurement_bookings booking "
        "JOIN procurement_slot_schedules booking_slot ON booking_slot.id=booking.schedule_id "
        "WHERE booking_slot.centre_id=slot.centre_id AND booking_slot.schedule_group_ref=slot.schedule_group_ref "
        "AND booking.booking_request_status IN ('Approved','Approved Legacy')),0) AS actual_kg, "
        "MIN(CASE WHEN slot.status='Completed' THEN 1 ELSE 0 END) AS is_completed "
        "FROM procurement_slot_schedules slot WHERE slot.centre_id=? AND slot.publish_status='Published' "
        "AND slot.status <> 'Cancelled' "
        + date_filter
        + "GROUP BY slot.centre_id, slot.schedule_group_ref "
        "ORDER BY MAX(slot.procurement_start_date), slot.schedule_group_ref",
        parameters,
    ).fetchall()
    groups = []
    for row in rows:
        progress = _schedule_progress(row["required_kg"], row["actual_kg"])
        groups.append({**dict(row), **progress, "planned_kg": int(row["planned_kg"] or 0),
                       "is_completed": bool(row["is_completed"]) or progress["completed"]})
    return groups


def _daily_procurement_totals(centre_id: int, selected_date: str) -> dict:
    db = get_db()
    row = db.execute(
        "SELECT COALESCE(SUM(slot.capacity_kg),0) AS planned_kg, "
        "COALESCE((SELECT SUM(LEAST(COALESCE(booking.approved_quantity_kg,booking.quantity_kg), "
        "COALESCE((SELECT SUM(receipt.received_quantity_kg) FROM procurement_receipts receipt "
        "WHERE receipt.booking_id=booking.id),0))) FROM procurement_bookings booking "
        "JOIN procurement_slot_schedules receipt_slot ON receipt_slot.id=booking.schedule_id "
        "WHERE receipt_slot.centre_id=? AND receipt_slot.procurement_date=? "
        "AND booking.booking_request_status IN ('Approved','Approved Legacy')),0) AS actual_kg, "
        "COALESCE((SELECT COUNT(DISTINCT booking.farmer_id) FROM procurement_bookings booking "
        "JOIN procurement_slot_schedules booked_slot ON booked_slot.id=booking.schedule_id "
        "WHERE booked_slot.centre_id=? AND booked_slot.procurement_date=?),0) AS farmers_booked "
        "FROM procurement_slot_schedules slot WHERE slot.centre_id=? AND slot.procurement_date=? "
        "AND slot.publish_status='Published' AND slot.status <> 'Cancelled'",
        (centre_id, selected_date, centre_id, selected_date, centre_id, selected_date),
    ).fetchone()
    planned = int(row["planned_kg"] or 0)
    actual = int(row["actual_kg"] or 0)
    return {
        **_daily_plan_metrics(planned, actual),
        "farmers_booked": int(row["farmers_booked"] or 0),
    }


def _reallocation_groups(centre_id: int) -> list[dict]:
    """Return editable daily slots and transferable capacity above approved/received quantities."""
    rows = get_db().execute(
        "SELECT slot.id, slot.schedule_group_ref, slot.public_ref, slot.schedule_title, "
        "slot.crop_name, slot.crop_variety, slot.procurement_date, slot.capacity_kg, slot.booked_quantity_kg, "
        "slot.required_quantity_kg, slot.status, "
        "COALESCE((SELECT SUM(COALESCE(b.approved_quantity_kg,b.quantity_kg)) "
        "FROM procurement_bookings b WHERE b.schedule_id=slot.id "
        "AND b.booking_request_status IN ('Approved','Approved Legacy')),0) AS approved_kg, "
        "COALESCE((SELECT SUM(r.received_quantity_kg) FROM procurement_receipts r "
        "JOIN procurement_bookings b ON b.id=r.booking_id WHERE b.schedule_id=slot.id),0) AS actual_kg "
        "FROM procurement_slot_schedules slot WHERE slot.centre_id=? AND slot.publish_status='Published' "
        "AND slot.status='Open' ORDER BY slot.schedule_group_ref,slot.procurement_date,slot.id",
        (centre_id,),
    ).fetchall()
    groups: dict[str, dict] = {}
    today = application_today().isoformat()
    for row in rows:
        item = dict(row)
        required = int(item["required_quantity_kg"] or 0)
        group = groups.setdefault(item["schedule_group_ref"], {
            "schedule_group_ref": item["schedule_group_ref"],
            "title": item["schedule_title"], "crop_name": item["crop_name"],
            "crop_variety": item["crop_variety"], "required_kg": required, "days": [],
        })
        item["capacity_kg"] = int(item["capacity_kg"] or 0)
        item["approved_kg"] = int(item["approved_kg"] or 0)
        item["actual_kg"] = int(item["actual_kg"] or 0)
        item["booked_quantity_kg"] = int(item.get("booked_quantity_kg") or 0)
        item["reallocatable_kg"] = max(
            0, item["capacity_kg"] - max(item["approved_kg"], item["actual_kg"], item["booked_quantity_kg"])
        )
        item["can_receive_reallocation"] = item["procurement_date"] >= today
        group["days"].append(item)
    result = []
    for group in groups.values():
        approved_floor = sum(day["approved_kg"] for day in group["days"])
        actual_total = sum(day["actual_kg"] for day in group["days"])
        progress = _schedule_progress(group["required_kg"], actual_total)
        group.update(progress)
        group["is_completed"] = progress["completed"]
        group["approved_total_kg"] = approved_floor
        if not progress["completed"]:
            result.append(group)
    return result


def _dashboard_procurement_context(centre_id: int, today: date) -> dict:
    today_iso = today.isoformat()
    yesterday_iso = (today - timedelta(days=1)).isoformat()
    daily = _daily_procurement_totals(centre_id, today_iso)
    yesterday = _daily_procurement_totals(centre_id, yesterday_iso)
    groups = _schedule_group_totals(centre_id)
    total_required = sum(group["required_kg"] for group in groups)
    total_actual = sum(group["actual_kg"] for group in groups)
    overall = _schedule_progress(total_required, total_actual)
    total_remaining = overall["remaining_kg"]
    progress = overall["progress_percent"]
    pending = get_db().execute(
        "SELECT COUNT(*) FROM procurement_bookings booking "
        "JOIN procurement_slot_schedules slot ON slot.id=booking.schedule_id "
        "WHERE slot.centre_id=? AND booking.booking_request_status='Pending'",
        (centre_id,),
    ).fetchone()[0]
    activity_rows = get_db().execute(
        "SELECT farmer.name AS farmer_name, slot.crop_name, booking.quantity_kg, "
        "slot.procurement_date, booking.booking_request_status "
        "FROM procurement_bookings booking JOIN farmers farmer ON farmer.id=booking.farmer_id "
        "JOIN procurement_slot_schedules slot ON slot.id=booking.schedule_id "
        "WHERE slot.centre_id=? ORDER BY booking.created_at DESC, booking.id DESC LIMIT 6",
        (centre_id,),
    ).fetchall()
    return {
        "dashboard_today": today_iso,
        "today_procurement": daily,
        "yesterday_procurement": yesterday,
        "overall_required_kg": total_required,
        "overall_actual_kg": total_actual,
        "overall_remaining_kg": total_remaining,
        "overall_progress_percent": progress,
        "pending_booking_count": int(pending or 0),
        "recent_activity": [dict(row) for row in activity_rows],
    }


@admin_bp.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "GET":
        if current_admin_context() is not None:
            return redirect(url_for("admin.dashboard"))
        return render_template(
            "procurement_center/auth/login.html",
            login_error=None,
            next=_safe_next(request.args.get("next", "")),
        )

    wants_json = request.accept_mimetypes.best == "application/json"
    identity = request.form.get("identity", "")
    password = request.form.get("password", "")
    admin = authenticate_admin(get_db(), identity, password)
    if admin is None:
        error_message = "Email or password is incorrect, or this account has no active centre assignment."
        if wants_json:
            return jsonify(error=error_message), 401
        return render_template(
            "procurement_center/auth/login.html",
            login_error=error_message,
            next=_safe_next(request.form.get("next", "")),
        ), 401

    session.clear()
    session["admin_id"] = admin["admin_id"]
    session["admin_centre_id"] = admin["centre_id"]
    session["admin_name"] = admin["name"]
    session["admin_csrf_token"] = secrets.token_urlsafe(32)
    session["csrf_token"] = session["admin_csrf_token"]
    destination = _safe_next(request.form.get("next", "")) or url_for("admin.dashboard")
    if wants_json:
        return jsonify(redirect_url=destination)
    return redirect(destination)


@admin_bp.post("/logout")
@admin_login_required
def logout():
    session.clear()
    return redirect(url_for("admin.login"))


@admin_bp.get("/register")
def register_disabled():
    # Account and centre creation is system-owner-only; keep this endpoint a
    # harmless redirect rather than accepting public registration/claiming.
    return redirect(url_for("admin.login"))


@admin_bp.get("/dashboard")
@admin_login_required
def dashboard():
    context = current_admin_context()
    return _page(
        "procurement_center/dashboard/dashboard.html",
        **_dashboard_procurement_context(context["centre_id"], application_today()),
    )


@admin_bp.get("/api/dashboard/procurement")
@admin_login_required
def dashboard_procurement_data():
    context = current_admin_context()
    response = jsonify(_dashboard_procurement_context(context["centre_id"], application_today()))
    response.headers["Cache-Control"] = "no-store"
    return response


@admin_bp.get("/profile")
@admin_login_required
def profile():
    context = current_admin_context()
    return _page("procurement_center/settings/profile_settings.html", admin_profile=context)


def _admin_profile_payload(context: dict) -> dict:
    role = str(context.get("role") or "").strip()
    designation = " ".join(role.replace("_", " ").split()).title() or "—"
    return {
        "admin_id": context["admin_id"],
        "name": context["name"],
        "email": context["email"],
        "mobile": context["centre_phone"],
        "designation": designation,
        "centre_id": context["centre_id"],
        "centre_code": context["centre_code"],
        "centre_name": context["centre_name"],
        "centre_address": context["centre_address"],
        "centre_phone": context["centre_phone"],
    }


@admin_bp.route("/api/profile", methods=["GET", "PUT"])
@admin_login_required
def admin_profile_api():
    """Read or update only the currently authenticated Admin's profile."""
    context = current_admin_context()
    if request.method == "GET":
        response = jsonify(_admin_profile_payload(context))
        response.headers["Cache-Control"] = "no-store"
        return response

    payload = request.get_json(silent=True) or {}
    name = str(payload.get("name", "")).strip()
    email = str(payload.get("email", "")).strip()
    if not name or len(name) > 160:
        return jsonify(error="Enter a valid name."), 400
    if not email or len(email) > 254 or "@" not in email:
        return jsonify(error="Enter a valid email address."), 400
    db = get_db()
    try:
        with db.transaction():
            duplicate = db.execute(
                "SELECT id FROM admin_users WHERE LOWER(email)=LOWER(?) AND id<>?",
                (email, context["admin_id"]),
            ).fetchone()
            if duplicate:
                return jsonify(error="That email address is already assigned to another Admin."), 409
            updated = db.execute(
                "UPDATE admin_users SET name=?,email=? WHERE id=? AND active=1",
                (name, email, context["admin_id"]),
            )
            if updated.rowcount != 1:
                return jsonify(error="The Admin profile could not be updated."), 409
        session["admin_name"] = name
        updated_context = resolve_admin_context(db, context["admin_id"])
        if updated_context is None or updated_context["centre_id"] != context["centre_id"]:
            session.clear()
            return jsonify(error="The Admin centre assignment changed. Please sign in again."), 409
        return jsonify(_admin_profile_payload(updated_context))
    except Exception:
        db.rollback()
        current_app.logger.exception("Could not update current Admin profile")
        return jsonify(error="The profile could not be saved. Please try again."), 500


@admin_bp.get("/procurement")
@admin_login_required
def procurement_update_page():
    selected_date = request.args.get("date") or application_today().isoformat()
    try:
        selected_date = date.fromisoformat(selected_date).isoformat()
    except ValueError:
        return redirect(url_for("admin.procurement_update_page", date=application_today().isoformat()))
    context = current_admin_context()
    centre = get_db().execute(
        "SELECT name FROM procurement_centres WHERE id=? AND is_active=1",
        (context["centre_id"],),
    ).fetchone()
    payload = _procurement_payload(selected_date, context["centre_id"])
    import json
    from decimal import Decimal

    def json_safe(value):
        if isinstance(value, Decimal):
            return float(value)
        raise TypeError(f"Unsupported JSON value: {type(value).__name__}")

    return render_template(
        "procurement_center/procurement/update_procurement.html",
        selected_date=selected_date,
        centre_name=centre["name"] if centre else "Procurement Centre",
        procurement_data_json=json.dumps(payload, default=json_safe),
    )


@admin_bp.get("/reset-password")
@admin_login_required
def reset_password():
    return _page("procurement_center/settings/reset_password.html")


@admin_bp.get("/api/schedules")
@admin_login_required
def list_schedules():
    context = current_admin_context()
    progress_by_ref = {
        group["schedule_group_ref"]: group
        for group in _schedule_group_totals(context["centre_id"])
    }
    rows = get_db().execute(
        "SELECT schedule_group_ref, MAX(schedule_title) AS title, MAX(crop_name) AS crop_name, "
        "MAX(crop_variety) AS crop_variety, MAX(required_quantity_kg) AS required_quantity_kg, "
        "MAX(procurement_start_date) AS date_from, MAX(procurement_end_date) AS date_to, "
        "MAX(description) AS description, MAX(instructions) AS instructions, "
        "MAX(publish_status) AS publish_status, "
        "SUM(CASE WHEN status <> 'Cancelled' THEN capacity_kg ELSE 0 END) AS configured_capacity_kg, "
        "COUNT(*) AS day_count "
        "FROM procurement_slot_schedules WHERE centre_id = ? "
        "GROUP BY schedule_group_ref ORDER BY MAX(procurement_start_date) DESC, schedule_group_ref",
        (context["centre_id"],),
    ).fetchall()
    schedules = []
    for row in rows:
        item = dict(row)
        slots = get_db().execute(
            "SELECT procurement_date, capacity_kg FROM procurement_slot_schedules "
            "WHERE centre_id = ? AND schedule_group_ref = ? AND status <> 'Cancelled' "
            "ORDER BY procurement_date",
            (context["centre_id"], item["schedule_group_ref"]),
        ).fetchall()
        item["capacities"] = {slot["procurement_date"]: float(slot["capacity_kg"] or 0) / 100 for slot in slots}
        item["capacities"] = {
            day: (quantity if quantity > 0 else None)
            for day, quantity in item["capacities"].items()
        }
        progress = progress_by_ref.get(item["schedule_group_ref"])
        item["actual_kg"] = progress["actual_kg"] if progress else 0
        item["is_completed"] = bool(progress and progress["is_completed"])
        schedules.append(item)
    return jsonify(schedules)


def _validated_schedule_payload(payload: dict, *, publish: bool) -> dict:
    title = str(payload.get("title", "")).strip()
    crop = str(payload.get("cropType", "")).strip()
    variety = str(payload.get("cropVariety", "")).strip()
    description = str(payload.get("description", "")).strip()
    instructions = str(payload.get("instructions", "")).strip()
    if not title or not crop:
        raise ValueError("Schedule title and crop type are required.")
    if crop not in FARMER_SUPPORTED_CROPS:
        raise ValueError("Choose a crop supported by Farmer submissions.")
    try:
        required = Decimal(str(payload.get("requiredQuantity", "")))
        start = date.fromisoformat(str(payload.get("dateFrom", "")))
        end = date.fromisoformat(str(payload.get("dateTo", "")))
    except (InvalidOperation, ValueError, TypeError):
        raise ValueError("Enter a valid required quantity and procurement date range.") from None
    if not required.is_finite() or required <= 0 or required * 100 != (required * 100).to_integral_value():
        raise ValueError("Required quantity must be greater than zero and use at most two decimal places.")
    if end < start:
        raise ValueError("The end date cannot be before the start date.")
    if (end - start).days > 364:
        raise ValueError("A schedule date range cannot exceed 365 days.")
    required_kg = int(required * 100)
    raw_capacities = payload.get("capacities") or {}
    if not isinstance(raw_capacities, dict):
        raise ValueError("Daily capacities must be provided as a date-to-quantity map.")
    capacities = {}
    for day, raw_quantity in raw_capacities.items():
        try:
            parsed_day = date.fromisoformat(str(day))
            quantity = Decimal(str(raw_quantity))
        except (InvalidOperation, ValueError, TypeError):
            raise ValueError("Enter valid dates and daily capacities.") from None
        if parsed_day < start or parsed_day > end:
            raise ValueError("Daily capacity dates must fall within the selected date range.")
        if not quantity.is_finite() or quantity < 0 or quantity * 100 != (quantity * 100).to_integral_value():
            raise ValueError("Daily capacities must be non-negative and use at most two decimal places.")
        capacities[parsed_day.isoformat()] = int(quantity * 100)
    if publish:
        expected_days = {(start + timedelta(days=offset)).isoformat() for offset in range((end - start).days + 1)}
        if set(capacities) != expected_days or any(value <= 0 for value in capacities.values()):
            raise ValueError("Set a positive daily capacity for every date before publishing.")
        if sum(capacities.values()) != required_kg:
            raise ValueError("The total daily capacity must equal the required quantity.")
    elif sum(capacities.values()) > required_kg:
        raise ValueError("Configured draft capacity cannot exceed the required quantity.")
    return {
        "title": title, "crop": crop, "variety": variety, "description": description,
        "instructions": instructions, "required_kg": required_kg,
        "date_from": start.isoformat(), "date_to": end.isoformat(), "capacities": capacities,
    }


def _save_schedule(payload: dict, *, schedule_group_ref: str | None = None, publish: bool):
    context = current_admin_context()
    if schedule_group_ref is not None and payload.get("metadata_only") is True:
        db = get_db()
        rows = db.execute(
            "SELECT status, publish_status FROM procurement_slot_schedules "
            "WHERE schedule_group_ref=? AND centre_id=?",
            (schedule_group_ref, context["centre_id"]),
        ).fetchall()
        if not rows:
            return jsonify(error="Schedule not found."), 404
        if any(row["publish_status"] != "Published" for row in rows):
            return jsonify(error="Only published schedules can use metadata-only updates."), 409
        if any(row["status"] == "Completed" for row in rows):
            return jsonify(error="Completed schedules are read-only."), 409
        title = str(payload.get("title", "")).strip()
        if not title:
            return jsonify(error="Enter a schedule title."), 400
        try:
            db.execute(
                "UPDATE procurement_slot_schedules SET schedule_title=?, description=?, instructions=?, "
                "updated_at=CAST(CURRENT_TIMESTAMP AS TEXT) "
                "WHERE schedule_group_ref=? AND centre_id=? AND publish_status='Published'",
                (title, str(payload.get("description", "")).strip(),
                 str(payload.get("instructions", "")).strip(), schedule_group_ref, context["centre_id"]),
            )
            db.commit()
        except Exception:
            db.rollback()
            current_app.logger.exception("Could not update published schedule details")
            return jsonify(error="Schedule details could not be updated."), 500
        return jsonify(schedule_group_ref=schedule_group_ref, status="Published"), 200

    context = current_admin_context()
    try:
        values = _validated_schedule_payload(payload, publish=publish)
    except ValueError as exc:
        return jsonify(error=str(exc)), 400
    db = get_db()
    publish_status = "Published" if publish else "Draft"
    try:
        if schedule_group_ref is None:
            schedule_group_ref = f"SCH-{secrets.token_hex(5).upper()}"
            for offset in range((date.fromisoformat(values["date_to"]) - date.fromisoformat(values["date_from"])).days + 1):
                day = (date.fromisoformat(values["date_from"]) + timedelta(days=offset)).isoformat()
                capacity_kg = values["capacities"].get(day, 0)
                public_ref = f"{schedule_group_ref}-{day.replace('-', '')}"
                db.execute(
                    "INSERT INTO procurement_slot_schedules "
                    "(public_ref, schedule_group_ref, schedule_title, description, required_quantity_kg, "
                    "procurement_start_date, procurement_end_date, centre_id, crop_name, crop_variety, "
                    "procurement_date, capacity_kg, created_by_admin_id, instructions, publish_status, "
                    "quantity_unit, start_time, end_time) "
                    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Quintal', '09:00', '17:00')",
                    (public_ref, schedule_group_ref, values["title"], values["description"], values["required_kg"],
                     values["date_from"], values["date_to"], context["centre_id"], values["crop"], values["variety"],
                     day, capacity_kg, context["admin_id"], values["instructions"], publish_status),
                )
        else:
            rows = db.execute(
                "SELECT id, procurement_date, publish_status, booked_quantity_kg, received_quantity_kg "
                "FROM procurement_slot_schedules "
                "WHERE schedule_group_ref = ? AND centre_id = ?",
                (schedule_group_ref, context["centre_id"]),
            ).fetchall()
            if not rows:
                return jsonify(error="Schedule not found."), 404
            current_statuses = {row["publish_status"] for row in rows}
            if current_statuses == {"Published"} and payload.get("metadata_only") is True:
                title = str(payload.get("title", "")).strip()
                if not title:
                    return jsonify(error="Enter a schedule title."), 400
                db.execute(
                    "UPDATE procurement_slot_schedules SET schedule_title=?, description=?, instructions=?, "
                    "updated_at=CAST(CURRENT_TIMESTAMP AS TEXT) "
                    "WHERE schedule_group_ref=? AND centre_id=? AND publish_status='Published'",
                    (title, str(payload.get("description", "")).strip(),
                     str(payload.get("instructions", "")).strip(), schedule_group_ref, context["centre_id"]),
                )
                db.commit()
                return jsonify(schedule_group_ref=schedule_group_ref, status="Published"), 200
            if current_statuses == {"Published"} and publish:
                return jsonify(error="This schedule is already published."), 409
            if current_statuses != {"Draft"}:
                return jsonify(error="Only draft schedules can be edited or published."), 409
            has_bookings = db.execute(
                "SELECT 1 FROM procurement_bookings WHERE schedule_id IN "
                "(SELECT id FROM procurement_slot_schedules WHERE schedule_group_ref = ? AND centre_id = ?) LIMIT 1",
                (schedule_group_ref, context["centre_id"]),
            ).fetchone()
            if has_bookings:
                return jsonify(error="A draft with booking records cannot be edited."), 409
            if any(row["booked_quantity_kg"] or row["received_quantity_kg"] for row in rows):
                return jsonify(error="A schedule with reserved or received quantities cannot be edited."), 409
            new_days = set()
            for offset in range((date.fromisoformat(values["date_to"]) - date.fromisoformat(values["date_from"])).days + 1):
                day = (date.fromisoformat(values["date_from"]) + timedelta(days=offset)).isoformat()
                new_days.add(day)
                capacity_kg = values["capacities"].get(day, 0)
                existing = next((row for row in rows if row["procurement_date"] == day), None)
                if existing:
                    db.execute(
                        "UPDATE procurement_slot_schedules SET schedule_title=?, description=?, required_quantity_kg=?, "
                        "procurement_start_date=?, procurement_end_date=?, crop_name=?, crop_variety=?, capacity_kg=?, "
                        "instructions=?, publish_status=?, status='Open', updated_at=CAST(CURRENT_TIMESTAMP AS TEXT) WHERE id=?",
                        (values["title"], values["description"], values["required_kg"], values["date_from"], values["date_to"],
                         values["crop"], values["variety"], capacity_kg, values["instructions"], publish_status, existing["id"]),
                    )
                else:
                    public_ref = f"{schedule_group_ref}-{day.replace('-', '')}"
                    db.execute(
                        "INSERT INTO procurement_slot_schedules "
                        "(public_ref, schedule_group_ref, schedule_title, description, required_quantity_kg, "
                        "procurement_start_date, procurement_end_date, centre_id, crop_name, crop_variety, "
                        "procurement_date, capacity_kg, created_by_admin_id, instructions, publish_status, "
                        "quantity_unit, start_time, end_time) "
                        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Quintal', '09:00', '17:00')",
                        (public_ref, schedule_group_ref, values["title"], values["description"], values["required_kg"],
                         values["date_from"], values["date_to"], context["centre_id"], values["crop"], values["variety"],
                         day, capacity_kg, context["admin_id"], values["instructions"], publish_status),
                    )
            for row in rows:
                if row["procurement_date"] not in new_days:
                    db.execute(
                        "UPDATE procurement_slot_schedules SET status='Cancelled', updated_at=CAST(CURRENT_TIMESTAMP AS TEXT) WHERE id=?",
                        (row["id"],),
                    )
        db.commit()
    except Exception:
        db.rollback()
        current_app.logger.exception("Could not save procurement schedule")
        return jsonify(error="The schedule could not be saved."), 500
    return jsonify(schedule_group_ref=schedule_group_ref, status=publish_status), 200 if publish else 201


@admin_bp.post("/api/schedules")
@admin_login_required
def create_schedules():
    payload = request.get_json(silent=True) or {}
    return _save_schedule(payload, publish=str(payload.get("status", "Published")).lower() == "published")


@admin_bp.put("/api/schedules/<schedule_group_ref>")
@admin_login_required
def update_schedule(schedule_group_ref: str):
    payload = request.get_json(silent=True) or {}
    return _save_schedule(
        payload,
        schedule_group_ref=schedule_group_ref,
        publish=str(payload.get("status", "Draft")).lower() == "published",
    )


def _booking_history_status(row: dict) -> str:
    values = {
        str(row.get("booking_request_status") or "").strip().lower(),
        str(row.get("status") or "").strip().lower(),
        str(row.get("procurement_status") or "").strip().lower(),
    }
    if "completed" in values:
        return "Completed"
    request_status = str(row.get("booking_request_status") or "").strip().lower()
    if request_status in {"approved", "approved legacy"}:
        return "Approved"
    if request_status in {"rejected", "declined"}:
        return "Rejected"
    if request_status in {"pending", "pending approval"}:
        return "Pending"
    return str(row.get("booking_request_status") or row.get("procurement_status") or row.get("status") or "Unknown")


@admin_bp.get("/api/farmers")
@admin_login_required
def list_procurement_farmers():
    """List distinct farmers with booking history at the authenticated Admin's centre."""
    context = current_admin_context()
    rows = get_db().execute(
        "SELECT farmer.id AS farmer_id, farmer.name AS farmer_name, farmer.phone AS mobile, "
        "farmer.village, farmer.district, booking.id AS booking_id, booking.public_ref, booking.created_at, "
        "booking.booking_request_status, booking.status, booking.procurement_status, "
        "slot.procurement_date "
        "FROM procurement_bookings AS booking "
        "JOIN farmers AS farmer ON farmer.id=booking.farmer_id "
        "JOIN submissions AS submission ON submission.id=booking.submission_id "
        "JOIN procurement_slot_schedules AS slot ON slot.id=booking.schedule_id "
        "WHERE slot.centre_id=? "
        "ORDER BY farmer.id, slot.procurement_date DESC NULLS LAST, booking.created_at DESC NULLS LAST, booking.id DESC",
        (context["centre_id"],),
    ).fetchall()

    farmers: dict[int, dict] = {}
    booking_statuses: dict[int, str] = {}
    latest_booking_order: dict[int, tuple] = {}
    for row in rows:
        item = dict(row)
        farmer_id = int(item["farmer_id"])
        booking_id = int(item["booking_id"])
        order_key = (str(item.get("procurement_date") or ""), str(item.get("created_at") or ""), booking_id)
        if farmer_id not in farmers:
            farmers[farmer_id] = {
                "id": farmer_id,
                "name": item["farmer_name"] or "",
                "mobile": item["mobile"] or "",
                "village": item["village"] or "",
                "district": item["district"] or "",
                "booking_count": 0,
                "latest_procurement_date": item["procurement_date"],
                "latest_booking_status": _booking_history_status(item),
            }
        farmer = farmers[farmer_id]
        if booking_id not in booking_statuses:
            farmer["booking_count"] += 1
            booking_statuses[booking_id] = _booking_history_status(item)
        if farmer_id not in latest_booking_order or order_key > latest_booking_order[farmer_id]:
            latest_booking_order[farmer_id] = order_key
            farmer["latest_procurement_date"] = item.get("procurement_date")
            farmer["latest_booking_status"] = _booking_history_status(item)

    records = sorted(farmers.values(), key=lambda farmer: (farmer["name"].casefold(), farmer["id"]))
    status_counts = {"Pending": 0, "Approved": 0, "Rejected": 0, "Completed": 0}
    for booking_status in booking_statuses.values():
        if booking_status in status_counts:
            status_counts[booking_status] += 1
    return jsonify({
        "farmers": records,
        "summary": {
            "farmer_count": len(records),
            "booking_count": len(booking_statuses),
            "status_counts": status_counts,
        },
    })


@admin_bp.get("/api/bookings")
@admin_login_required
def list_booking_requests():
    context = current_admin_context()
    rows = get_db().execute(
        "SELECT b.id, b.public_ref, b.farmer_id, b.quantity_kg, b.queue_sequence, b.status, "
        "b.procurement_status, b.booking_request_status, b.rejection_reason, "
        "b.created_at, b.approved_quantity_kg, f.name AS farmer, f.phone, f.village, s.crop_name, s.crop_variety, "
        "s.quantity_unit, slot.id AS schedule_id, slot.procurement_date, slot.capacity_kg, "
        "slot.crop_name AS schedule_crop, slot.centre_id, slot.start_time, slot.end_time, "
        "slot.instructions, t.token_number "
        "FROM procurement_bookings b JOIN farmers f ON f.id=b.farmer_id "
        "JOIN submissions s ON s.id=b.submission_id "
        "JOIN procurement_slot_schedules slot ON slot.id=b.schedule_id "
        "LEFT JOIN digital_tokens t ON t.booking_id=b.id "
        "WHERE slot.centre_id=? ORDER BY b.created_at DESC, b.id DESC",
        (context["centre_id"],),
    ).fetchall()
    bookings = [dict(row) for row in rows]
    for booking in bookings:
        summary = get_db().execute(
            "SELECT COALESCE(SUM(COALESCE(approved_quantity_kg, quantity_kg)),0) AS approved_kg FROM procurement_bookings "
            "WHERE schedule_id=? AND booking_request_status IN ('Approved','Approved Legacy')",
            (booking["schedule_id"],),
        ).fetchone()
        day_summary = get_db().execute(
            "SELECT COALESCE(SUM(COALESCE(b.approved_quantity_kg,b.quantity_kg)),0) AS approved_kg FROM procurement_bookings b "
            "JOIN procurement_slot_schedules day_slot ON day_slot.id=b.schedule_id "
            "WHERE day_slot.centre_id=? AND day_slot.crop_name=? AND day_slot.procurement_date=? "
            "AND b.booking_request_status IN ('Approved','Approved Legacy')",
            (context["centre_id"], booking["schedule_crop"], booking["procurement_date"]),
        ).fetchone()
        booking["schedule_approved_kg"] = summary["approved_kg"]
        booking["date_approved_kg"] = day_summary["approved_kg"]
        capacity_summary = get_db().execute(
            "SELECT COALESCE(SUM(capacity_kg),0) AS capacity_kg FROM procurement_slot_schedules "
            "WHERE centre_id=? AND crop_name=? AND procurement_date=? AND status <> 'Cancelled'",
            (context["centre_id"], booking["schedule_crop"], booking["procurement_date"]),
        ).fetchone()
        booking["daily_capacity_kg"] = capacity_summary["capacity_kg"]
    return jsonify(bookings)


def _procurement_payload(selected_date: str, centre_id: int) -> dict:
    """Load published schedules, approved bookings, receipt totals and history for one centre/date."""
    db = get_db()
    schedule_rows = db.execute(
        "SELECT s.id, s.public_ref, s.centre_id, s.crop_name, s.crop_variety, s.procurement_date, "
        "s.capacity_kg, s.quantity_unit, s.schedule_group_ref, s.schedule_title, s.status, "
        "COALESCE((SELECT SUM(r.received_quantity_kg) FROM procurement_receipts r "
        "JOIN procurement_bookings rb ON rb.id=r.booking_id WHERE rb.schedule_id=s.id),0) AS actual_kg "
        "FROM procurement_slot_schedules s WHERE s.centre_id=? AND s.procurement_date=? "
        "AND s.publish_status='Published' AND s.status <> 'Cancelled' ORDER BY s.id",
        (centre_id, selected_date),
    ).fetchall()
    schedules = []
    completed_schedules = []
    for row in schedule_rows:
        item = dict(row)
        approved_row = db.execute(
            "SELECT COALESCE(SUM(COALESCE(approved_quantity_kg,quantity_kg)),0) AS approved_kg "
            "FROM procurement_bookings WHERE schedule_id=? "
            "AND booking_request_status IN ('Approved','Approved Legacy')",
            (item["id"],),
        ).fetchone()
        approved_kg = int(approved_row["approved_kg"] or 0)
        actual_kg = int(item.pop("actual_kg") or 0)
        item["required_kg"] = int(item.pop("capacity_kg") or 0)
        item["approved_kg"] = approved_kg
        item["actual_kg"] = actual_kg
        item["remaining_kg"] = max(0, approved_kg - actual_kg)
        item["progress_percent"] = min(100.0, actual_kg / approved_kg * 100) if approved_kg else None
        group_totals = db.execute(
            "SELECT MAX(required_quantity_kg) AS required_kg, "
            "COALESCE((SELECT SUM(r.received_quantity_kg) FROM procurement_receipts r "
            "JOIN procurement_bookings b ON b.id=r.booking_id "
            "JOIN procurement_slot_schedules rs ON rs.id=b.schedule_id "
            "WHERE rs.centre_id=? AND rs.schedule_group_ref=?),0) AS actual_kg "
            "FROM procurement_slot_schedules WHERE centre_id=? AND schedule_group_ref=? "
            "AND publish_status='Published' AND status <> 'Cancelled'",
            (centre_id, item["schedule_group_ref"], centre_id, item["schedule_group_ref"]),
        ).fetchone()
        group_progress = _schedule_progress(group_totals["required_kg"], group_totals["actual_kg"])
        item["overall_required_kg"] = group_progress["required_kg"]
        item["overall_actual_kg"] = group_progress["actual_kg"]
        item["overall_remaining_kg"] = group_progress["remaining_kg"]
        item["overall_progress_percent"] = group_progress["progress_percent"]
        item["group_completed"] = group_progress["completed"]
        item["status"] = "Completed" if item["group_completed"] else (
            "Not Started" if actual_kg <= 0 else "In Progress"
        )
        item["quantity_unit"] = "Qtl"
        if item["status"] == "Completed":
            completed_schedules.append(item)
        else:
            schedules.append(item)

    booking_rows = db.execute(
        "SELECT b.id AS booking_id, b.public_ref AS booking_ref, b.schedule_id, b.farmer_id, "
        "f.name AS farmer_name, s.crop_name, s.crop_variety, s.quantity_unit, "
        "COALESCE(b.approved_quantity_kg,b.quantity_kg) AS approved_quantity_kg, "
        "COALESCE((SELECT SUM(r.received_quantity_kg) FROM procurement_receipts r WHERE r.booking_id=b.id),0) AS received_quantity_kg "
        "FROM procurement_bookings b JOIN submissions s ON s.id=b.submission_id "
        "JOIN farmers f ON f.id=b.farmer_id JOIN procurement_slot_schedules slot ON slot.id=b.schedule_id "
        "WHERE slot.centre_id=? AND slot.procurement_date=? "
        "AND b.booking_request_status IN ('Approved','Approved Legacy') ORDER BY b.id",
        (centre_id, selected_date),
    ).fetchall()
    bookings_by_schedule: dict[int, list[dict]] = {}
    for row in booking_rows:
        booking = dict(row)
        booking["approved_quantity_kg"] = int(booking["approved_quantity_kg"] or 0)
        booking["received_quantity_kg"] = int(booking["received_quantity_kg"] or 0)
        booking["remaining_kg"] = max(0, booking["approved_quantity_kg"] - booking["received_quantity_kg"])
        bookings_by_schedule.setdefault(int(booking["schedule_id"]), []).append(booking)
    for item in schedules:
        item["bookings"] = bookings_by_schedule.get(int(item["id"]), [])

    history_rows = db.execute(
        "SELECT s.id AS schedule_id, s.public_ref, s.crop_name, s.procurement_date, "
        "b.public_ref AS booking_ref, pr.received_quantity_kg, pr.received_at, pr.note, "
        "au.name AS updated_by, pr.booking_id FROM procurement_receipts pr "
        "JOIN procurement_bookings b ON b.id=pr.booking_id "
        "JOIN procurement_slot_schedules s ON s.id=b.schedule_id "
        "LEFT JOIN admin_users au ON au.id=pr.received_by_admin_id "
        "WHERE s.centre_id=? AND s.procurement_date=? ORDER BY pr.received_at, pr.id",
        (centre_id, selected_date),
    ).fetchall()
    cumulative: dict[int, int] = {}
    history = []
    for row in history_rows:
        item = dict(row)
        schedule_id = int(item["schedule_id"])
        cumulative[schedule_id] = cumulative.get(schedule_id, 0) + int(item["received_quantity_kg"] or 0)
        item["cumulative_kg"] = cumulative[schedule_id]
        history.append(item)
    all_groups = _schedule_group_totals(centre_id)
    overall_required = sum(group["required_kg"] for group in all_groups)
    overall_actual = sum(group["actual_kg"] for group in all_groups)
    overall_progress = _schedule_progress(overall_required, overall_actual)
    planned_today = sum(int(item["capacity_kg"] or 0) for item in schedule_rows)
    actual_today = _daily_procurement_totals(centre_id, selected_date)["actual_kg"]
    return {
        "schedules": schedules,
        "completed_schedules": completed_schedules,
        "history": history,
        "daily": _daily_plan_metrics(planned_today, actual_today),
        "overall": overall_progress,
        "reallocation_groups": _reallocation_groups(centre_id),
    }


@admin_bp.get("/api/procurement")
@admin_login_required
def procurement_data():
    selected_date = request.args.get("date", "")
    try:
        selected_date = date.fromisoformat(selected_date).isoformat()
    except ValueError:
        return jsonify(error="Choose a valid procurement date."), 400
    payload = _procurement_payload(selected_date, current_admin_context()["centre_id"])
    response = jsonify(payload)
    response.headers["Cache-Control"] = "no-store"
    return response


@admin_bp.post("/api/procurement/reallocate")
@admin_login_required
def reallocate_daily_capacity():
    """Move unprocured capacity between dates within the same published schedule group."""
    payload = request.get_json(silent=True) or {}
    group_ref = str(payload.get("schedule_group_ref", "")).strip()
    source_date = str(payload.get("source_date", "")).strip()
    target_date = str(payload.get("target_date", "")).strip()
    try:
        amount_qtl = Decimal(str(payload.get("quantity", "")))
        date.fromisoformat(source_date)
        date.fromisoformat(target_date)
    except (InvalidOperation, ValueError, TypeError):
        return jsonify(error="Choose valid procurement dates and a valid quantity."), 400
    if not group_ref or source_date == target_date or not amount_qtl.is_finite() or amount_qtl <= 0:
        return jsonify(error="Choose two different dates and a quantity greater than zero."), 400
    if amount_qtl * 100 != (amount_qtl * 100).to_integral_value():
        return jsonify(error="Reallocated quantity must use at most two decimal places."), 400
    amount_kg = int(amount_qtl * 100)
    centre_id = current_admin_context()["centre_id"]
    db = get_db()
    try:
        with db.transaction():
            slots = db.execute(
                "SELECT * FROM procurement_slot_schedules WHERE centre_id=? AND schedule_group_ref=? "
                "AND publish_status='Published' AND status<>'Cancelled' ORDER BY procurement_date,id FOR UPDATE",
                (centre_id, group_ref),
            ).fetchall()
            source = next((row for row in slots if row["procurement_date"] == source_date), None)
            target = next((row for row in slots if row["procurement_date"] == target_date), None)
            if source is None or target is None or source["status"] != "Open" or target["status"] != "Open":
                return jsonify(error="Both dates must be open days in your centre's published schedule."), 404
            if target_date < application_today().isoformat():
                return jsonify(error="Capacity can only be moved to today or a future procurement date."), 400
            required_kg = int(source["required_quantity_kg"] or 0)
            planned_total = sum(int(row["capacity_kg"] or 0) for row in slots)
            if planned_total != required_kg:
                return jsonify(error="The schedule's configured daily capacity does not match its required quantity; reconcile it before reallocating."), 409
            source_approved = db.execute(
                "SELECT COALESCE(SUM(COALESCE(approved_quantity_kg,quantity_kg)),0) FROM procurement_bookings "
                "WHERE schedule_id=? AND booking_request_status IN ('Approved','Approved Legacy')",
                (source["id"],),
            ).fetchone()[0]
            source_actual = db.execute(
                "SELECT COALESCE(SUM(received_quantity_kg),0) FROM procurement_receipts receipt "
                "JOIN procurement_bookings booking ON booking.id=receipt.booking_id WHERE booking.schedule_id=?",
                (source["id"],),
            ).fetchone()[0]
            source_floor = max(int(source_approved or 0), int(source_actual or 0), int(source["booked_quantity_kg"] or 0))
            try:
                new_source_capacity, new_target_capacity = _capacity_transfer(
                    int(source["capacity_kg"] or 0), int(target["capacity_kg"] or 0),
                    amount_kg, source_floor, required_kg,
                )
            except ValueError as exc:
                return jsonify(error=str(exc)), 409
            source_update = db.execute(
                "UPDATE procurement_slot_schedules SET capacity_kg=?, updated_at=CAST(CURRENT_TIMESTAMP AS TEXT) "
                "WHERE id=? AND centre_id=? AND capacity_kg=?",
                (new_source_capacity, source["id"], centre_id, source["capacity_kg"]),
            )
            target_update = db.execute(
                "UPDATE procurement_slot_schedules SET capacity_kg=?, updated_at=CAST(CURRENT_TIMESTAMP AS TEXT) "
                "WHERE id=? AND centre_id=? AND capacity_kg=?",
                (new_target_capacity, target["id"], centre_id, target["capacity_kg"]),
            )
            if source_update.rowcount != 1 or target_update.rowcount != 1:
                raise RuntimeError("The source or target day changed while capacity was being reassigned.")
        result = _procurement_payload(target_date, centre_id)
        result["reallocation_groups"] = _reallocation_groups(centre_id)
    except Exception:
        db.rollback()
        current_app.logger.exception("Could not reallocate daily procurement capacity")
        return jsonify(error="The daily capacity could not be reassigned."), 500
    response = jsonify(result)
    response.headers["Cache-Control"] = "no-store"
    return response


@admin_bp.post("/api/procurement/receipts")
@admin_login_required
def create_procurement_receipt():
    payload = request.get_json(silent=True) or {}
    try:
        schedule_id = int(payload.get("schedule_id", 0))
        booking_id = int(payload.get("booking_id", 0))
        received_qtl = Decimal(str(payload.get("received_quantity", "")))
    except (TypeError, ValueError, InvalidOperation):
        return jsonify(error="Enter a valid received quantity."), 400
    if schedule_id <= 0 or booking_id <= 0 or not received_qtl.is_finite() or received_qtl <= 0:
        return jsonify(error="Quantity must be greater than zero."), 400
    received_kg_decimal = received_qtl * 100
    if received_kg_decimal != received_kg_decimal.to_integral_value():
        return jsonify(error="Quantity must use at most two decimal places."), 400
    received_kg = int(received_kg_decimal)
    status = str(payload.get("procurement_status", "")).strip()
    if status not in {"In Progress", "Completed"}:
        return jsonify(error="Select a valid procurement status."), 400
    notes = str(payload.get("notes", "")).strip()
    idempotency_key = str(payload.get("idempotency_key", "")).strip()
    if not idempotency_key or len(idempotency_key) > 100:
        return jsonify(error="Refresh the page and retry the update."), 400

    db = get_db()
    admin = current_admin_context()
    centre_id = admin["centre_id"]
    try:
        with db.transaction():
            existing = db.execute(
                "SELECT booking_id, received_quantity_kg, note FROM procurement_receipts WHERE idempotency_key=?",
                (idempotency_key,),
            ).fetchone()
            if existing is not None:
                if (int(existing["booking_id"]) != booking_id
                        or int(existing["received_quantity_kg"]) != received_kg
                    or str(existing["note"] or "").strip() != notes):
                    return jsonify(error="This submission key was already used for a different update."), 409
                schedule_row = db.execute(
                    "SELECT procurement_date FROM procurement_slot_schedules WHERE id=? AND centre_id=?",
                    (schedule_id, centre_id),
                ).fetchone()
                if schedule_row is None:
                    return jsonify(error="This schedule is not available in your centre."), 404
                return jsonify({**_procurement_payload(schedule_row["procurement_date"], centre_id), "duplicate": True})

            schedule_ref = db.execute(
                "SELECT id, centre_id, procurement_date, schedule_group_ref FROM procurement_slot_schedules "
                "WHERE id=? AND centre_id=? AND publish_status='Published'",
                (schedule_id, centre_id),
            ).fetchone()
            if schedule_ref is None:
                return jsonify(error="This schedule is not available in your centre."), 404
            locked_group = db.execute(
                "SELECT id FROM procurement_slot_schedules WHERE centre_id=? AND schedule_group_ref=? "
                "AND publish_status='Published' AND status<>'Cancelled' ORDER BY id FOR UPDATE",
                (centre_id, schedule_ref["schedule_group_ref"]),
            ).fetchall()
            schedule = db.execute(
                "SELECT id, centre_id, procurement_date, schedule_group_ref FROM procurement_slot_schedules "
                "WHERE id=? AND centre_id=? AND publish_status='Published' FOR UPDATE",
                (schedule_id, centre_id),
            ).fetchone()
            if schedule is None or not locked_group:
                return jsonify(error="This schedule is no longer available."), 404
            group_required = int(db.execute(
                "SELECT MAX(required_quantity_kg) FROM procurement_slot_schedules "
                "WHERE centre_id=? AND schedule_group_ref=? AND publish_status='Published' AND status<>'Cancelled'",
                (centre_id, schedule["schedule_group_ref"]),
            ).fetchone()[0] or 0)
            group_received_before = int(db.execute(
                "SELECT COALESCE(SUM(receipt.received_quantity_kg),0) FROM procurement_receipts receipt "
                "JOIN procurement_bookings booking ON booking.id=receipt.booking_id "
                "JOIN procurement_slot_schedules slot ON slot.id=booking.schedule_id "
                "WHERE slot.centre_id=? AND slot.schedule_group_ref=?",
                (centre_id, schedule["schedule_group_ref"]),
            ).fetchone()[0] or 0)
            if group_required > 0 and group_received_before >= group_required:
                return jsonify(error="This published procurement schedule is already complete."), 409
            if group_required <= 0:
                return jsonify(error="This schedule has no valid required quantity."), 409
            if received_kg > max(0, group_required - group_received_before):
                return jsonify(error="Receipt exceeds the procurement schedule's overall remaining quantity."), 409
            booking = db.execute(
                "SELECT b.id, b.schedule_id, b.booking_request_status, "
                "COALESCE(b.approved_quantity_kg,b.quantity_kg) AS approved_kg, "
                "COALESCE((SELECT SUM(r.received_quantity_kg) FROM procurement_receipts r WHERE r.booking_id=b.id),0) AS received_kg "
                "FROM procurement_bookings b JOIN procurement_slot_schedules slot ON slot.id=b.schedule_id "
                "WHERE b.id=? AND b.schedule_id=? AND slot.centre_id=? FOR UPDATE OF b",
                (booking_id, schedule_id, centre_id),
            ).fetchone()
            if booking is None or booking["booking_request_status"] not in {"Approved", "Approved Legacy"}:
                return jsonify(error="Select an approved booking belonging to your centre and schedule."), 404
            queue_entry = db.execute(
                "SELECT id, queue_status, current_position FROM queue_entries "
                "WHERE booking_id=? AND centre_id=? FOR UPDATE",
                (booking_id, centre_id),
            ).fetchone()
            if queue_entry is None or queue_entry["queue_status"] not in {"Called", "In Service"}:
                return jsonify(error="Check in the farmer and call them from the queue before recording procurement."), 409
            approved_kg = int(booking["approved_kg"] or 0)
            received_before_kg = int(booking["received_kg"] or 0)
            remaining_kg = max(0, approved_kg - received_before_kg)
            if approved_kg <= 0 or received_kg > remaining_kg:
                return jsonify(error="Received quantity exceeds this booking's remaining approved quantity."), 400
            cumulative_kg = received_before_kg + received_kg
            completed = cumulative_kg >= approved_kg
            if status == "Completed" and not completed:
                return jsonify(error="Completed is only allowed when the full approved quantity is received."), 400
            if completed and status != "Completed":
                return jsonify(error="Select Completed when the full approved quantity is received."), 400

            db.execute(
                "INSERT INTO procurement_receipts (booking_id, received_quantity_kg, received_by_admin_id, note, idempotency_key) "
                "VALUES (?, ?, ?, ?, ?)",
                (booking_id, received_kg, admin["admin_id"], notes, idempotency_key),
            )
            db.execute(
                "UPDATE procurement_bookings SET received_quantity_kg=?, procurement_status=?, status=?, "
                "updated_at=CAST(CURRENT_TIMESTAMP AS TEXT) WHERE id=?",
                (cumulative_kg, "Completed" if completed else "Partially Procured", "Completed" if completed else "Partially Procured", booking_id),
            )
            schedule_received = db.execute(
                "SELECT COALESCE(SUM(r.received_quantity_kg),0) AS total FROM procurement_receipts r "
                "JOIN procurement_bookings b ON b.id=r.booking_id WHERE b.schedule_id=?",
                (schedule_id,),
            ).fetchone()["total"]
            db.execute(
                "UPDATE procurement_slot_schedules SET received_quantity_kg=?, updated_at=CAST(CURRENT_TIMESTAMP AS TEXT) WHERE id=? AND centre_id=?",
                (int(schedule_received or 0), schedule_id, centre_id),
            )
            if completed:
                queue_update = db.execute(
                    "UPDATE queue_entries SET queue_status='Completed', current_position=NULL, "
                    "updated_at=CAST(CURRENT_TIMESTAMP AS TEXT) WHERE id=? AND centre_id=? "
                    "AND queue_status IN ('Called','In Service')",
                    (queue_entry["id"], centre_id),
                )
                if queue_update.rowcount == 1:
                    db.execute(
                        "UPDATE digital_tokens SET token_status='Used' WHERE booking_id=? AND token_status='Verified'",
                        (booking_id,),
                    )
                    db.execute(
                        "INSERT INTO queue_action_history "
                        "(queue_entry_id, old_status, new_status, old_position, new_position, action, admin_id, note) "
                        "VALUES (?, ?, 'Completed', ?, NULL, 'procurement_completed', ?, "
                        "'Approved quantity received in full.')",
                        (queue_entry["id"], queue_entry["queue_status"], queue_entry["current_position"], admin["admin_id"]),
                    )
                    active_queue = db.execute(
                        "SELECT id FROM queue_entries WHERE schedule_id=? "
                        "AND queue_status IN ('Waiting','Called','In Service') "
                        "ORDER BY CASE WHEN queue_status IN ('Called','In Service') THEN 0 ELSE 1 END, "
                        "current_position NULLS LAST,stable_sequence",
                        (schedule_id,),
                    ).fetchall()
                    for position, active_entry in enumerate(active_queue, start=1):
                        db.execute(
                            "UPDATE queue_entries SET current_position=?, updated_at=CAST(CURRENT_TIMESTAMP AS TEXT) WHERE id=?",
                            (position, active_entry["id"]),
                        )
            group_received_after = group_received_before + received_kg
            group_completed = group_received_after >= group_required
            if group_completed:
                db.execute(
                    "UPDATE procurement_slot_schedules SET status='Completed', "
                    "updated_at=CAST(CURRENT_TIMESTAMP AS TEXT) WHERE centre_id=? AND schedule_group_ref=? "
                    "AND publish_status='Published' AND status<>'Cancelled'",
                    (centre_id, schedule["schedule_group_ref"]),
                )
                db.execute(
                    "UPDATE procurement_bookings SET status='Completed', procurement_status='Completed', "
                    "updated_at=CAST(CURRENT_TIMESTAMP AS TEXT) WHERE schedule_id IN "
                    "(SELECT id FROM procurement_slot_schedules WHERE centre_id=? AND schedule_group_ref=?) "
                    "AND booking_request_status IN ('Approved','Approved Legacy') "
                    "AND COALESCE(received_quantity_kg,0)>=COALESCE(approved_quantity_kg,quantity_kg)",
                    (centre_id, schedule["schedule_group_ref"]),
                )
        result = _procurement_payload(schedule["procurement_date"], centre_id)
    except Exception:
        db.rollback()
        current_app.logger.exception("Could not record procurement receipt")
        return jsonify(error="The procurement update could not be saved."), 500
    response = jsonify(result)
    response.headers["Cache-Control"] = "no-store"
    return response


@admin_bp.get("/api/tokens")
@admin_login_required
def list_digital_tokens():
    """List persisted token records for the authenticated Admin's centre."""
    context = current_admin_context()
    rows = get_db().execute(
        "SELECT t.id, t.token_number, t.token_status, t.created_at, t.verified_at, "
        "b.public_ref AS booking_ref, b.farmer_id, "
        "COALESCE(b.approved_quantity_kg, b.quantity_kg) AS approved_quantity_kg, "
        "f.name AS farmer_name, s.crop_name, s.crop_variety, s.quantity_unit, "
        "slot.procurement_date, c.name AS centre_name, c.verified_address AS centre_address, "
        "EXISTS (SELECT 1 FROM notifications n WHERE n.booking_id=b.id "
        "AND n.recipient_role='farmer') AS notification_created "
        "FROM digital_tokens t "
        "JOIN procurement_bookings b ON b.id=t.booking_id "
        "JOIN farmers f ON f.id=b.farmer_id "
        "JOIN submissions s ON s.id=b.submission_id "
        "JOIN procurement_slot_schedules slot ON slot.id=b.schedule_id "
        "JOIN procurement_centres c ON c.id=slot.centre_id "
        "WHERE slot.centre_id=? AND b.booking_request_status IN ('Approved', 'Approved Legacy') "
        "ORDER BY t.created_at DESC, t.id DESC",
        (context["centre_id"],),
    ).fetchall()
    return jsonify([dict(row) for row in rows])


def _queue_entry_payload(row, average_minutes: int = 15) -> dict:
    item = dict(row)
    status_map = {
        "Waiting": "waiting",
        "Called": "in-progress",
        "In Service": "in-progress",
        "Completed": "completed",
        "Skipped": "missed",
        "Cancelled": "cancelled",
    }
    item["id"] = str(item["id"])
    item["tokenId"] = item.pop("token_number")
    queue_date = item.pop("procurement_date")
    item["queueDate"] = queue_date.isoformat() if hasattr(queue_date, "isoformat") else str(queue_date)
    item["farmerId"] = f"FL-{int(item.pop('farmer_id')):03d}"
    item["farmerName"] = item.pop("farmer_name")
    item["bookingId"] = item.pop("public_ref")
    item["crop"] = item.pop("crop_name")
    item["variety"] = item.pop("crop_variety")
    item["approvedQuantity"] = float(item.pop("approved_quantity_kg") or 0) / (
        100 if str(item.pop("quantity_unit") or "Quintal").lower().startswith("quintal") else 1
    )
    item["actualReceived"] = float(item.pop("received_quantity_kg") or 0) / 100
    item["centreName"] = item.pop("centre_name")
    item["position"] = item.pop("current_position")
    item["arrivalTimestamp"] = item.pop("created_at")
    item["updatedAt"] = item.pop("updated_at")
    item["status"] = status_map.get(item.pop("queue_status"), "unknown")
    if item["status"] in {"waiting", "in-progress"} and item["position"] is not None:
        item["waitingMinutes"] = (
            max(0, int(item["position"]) - 1) * average_minutes
            if item["status"] == "waiting" else 0
        )
    else:
        item["waitingMinutes"] = None
    item["arrivalStatus"] = item.pop("arrival_status")
    item["stableSequence"] = item.pop("stable_sequence")
    return item


@admin_bp.get("/api/queue")
@admin_login_required
def list_queue_entries():
    context = current_admin_context()
    queue_date = request.args.get("date", application_today().isoformat())
    try:
        date.fromisoformat(queue_date)
        average_minutes = max(1, min(240, int(request.args.get("average_minutes", "15"))))
    except (TypeError, ValueError):
        return jsonify(error="Queue date or average duration is invalid."), 400
    rows = get_db().execute(
        "SELECT q.id, q.booking_id, q.centre_id, q.schedule_id, q.stable_sequence, "
        "q.queue_status, q.arrival_status, q.current_position, q.created_at, q.updated_at, "
        "t.token_number, b.public_ref, b.farmer_id, f.name AS farmer_name, "
        "COALESCE(b.approved_quantity_kg,b.quantity_kg) AS approved_quantity_kg, "
        "s.crop_name, s.crop_variety, s.quantity_unit, b.received_quantity_kg, "
        "slot.procurement_date, c.name AS centre_name "
        "FROM queue_entries q "
        "JOIN digital_tokens t ON t.booking_id=q.booking_id "
        "JOIN procurement_bookings b ON b.id=q.booking_id "
        "JOIN farmers f ON f.id=b.farmer_id "
        "JOIN submissions s ON s.id=b.submission_id "
        "JOIN procurement_slot_schedules slot ON slot.id=q.schedule_id "
        "JOIN procurement_centres c ON c.id=q.centre_id "
        "WHERE q.centre_id=? AND slot.procurement_date=? "
        "ORDER BY CASE WHEN q.queue_status IN ('Called','In Service') THEN 0 ELSE 1 END, "
        "q.current_position NULLS LAST, q.stable_sequence",
        (context["centre_id"], queue_date),
    ).fetchall()
    response = jsonify([_queue_entry_payload(row, average_minutes) for row in rows])
    response.headers["Cache-Control"] = "no-store"
    return response


@admin_bp.get("/api/queue-realtime-token")
@admin_login_required
def admin_queue_realtime_token():
    context = current_admin_context()
    if context is None:
        return jsonify(error="Authentication required."), 401
    token = realtime_access_token(
        "admin", admin_id=context["admin_id"], centre_id=context["centre_id"]
    )
    if token is None:
        return jsonify(error="Realtime is not configured."), 503
    response = jsonify(token=token)
    response.headers["Cache-Control"] = "no-store"
    return response


@admin_bp.post("/api/queue/scan")
@admin_login_required
def scan_farmer_token():
    """Verify an arriving token and atomically create its one queue entry."""
    context = current_admin_context()
    payload = request.get_json(silent=True) or {}
    queue_date = str(payload.get("queue_date", ""))
    token_number = str(payload.get("token_id", "")).strip()
    booking_ref = str(payload.get("booking_id", "")).strip()
    farmer_identity = str(payload.get("farmer_id", "")).strip()
    supplied_identifiers = sum(bool(value) for value in (token_number, booking_ref, farmer_identity))
    try:
        date.fromisoformat(queue_date)
    except ValueError:
        return jsonify(error="Select a valid queue date."), 400
    if supplied_identifiers != 1:
        return jsonify(error="Enter or scan exactly one token, booking, or farmer identifier."), 400

    if token_number:
        lookup_sql = "t.token_number=?"
        lookup_value = token_number
    elif booking_ref:
        lookup_sql = "b.public_ref=?"
        lookup_value = booking_ref
    else:
        normalized_farmer_id = farmer_identity.upper().removeprefix("FL-")
        if not normalized_farmer_id.isdigit():
            return jsonify(error="Farmer ID is invalid."), 400
        lookup_sql = "b.farmer_id=?"
        lookup_value = int(normalized_farmer_id)

    db = get_db()
    try:
        # Lock the matching token, booking and schedule. The schedule lock serializes
        # queue-sequence allocation for simultaneous arrivals in the same slot.
        matching_tokens = db.execute(
            "SELECT t.id AS token_id, t.token_number, t.token_status, t.verified_at, "
            "b.id AS booking_id, b.public_ref, b.farmer_id, b.booking_request_status, "
            "COALESCE(b.approved_quantity_kg,b.quantity_kg) AS approved_quantity_kg, "
            "s.crop_name, s.quantity_unit, slot.id AS schedule_id, slot.centre_id, "
            "slot.procurement_date, f.name AS farmer_name, c.name AS centre_name "
            "FROM digital_tokens t "
            "JOIN procurement_bookings b ON b.id=t.booking_id "
            "JOIN submissions s ON s.id=b.submission_id "
            "JOIN procurement_slot_schedules slot ON slot.id=b.schedule_id "
            "JOIN farmers f ON f.id=b.farmer_id "
            "JOIN procurement_centres c ON c.id=slot.centre_id "
            f"WHERE {lookup_sql} AND slot.centre_id=? "
            "FOR UPDATE OF t,b,slot",
            (lookup_value, context["centre_id"]),
        ).fetchall()
        if not matching_tokens:
            db.rollback()
            return jsonify(error="Token or booking not found for this procurement centre."), 404
        if len(matching_tokens) != 1:
            db.rollback()
            return jsonify(error="More than one eligible booking matches. Scan or enter the unique token ID."), 409
        token = matching_tokens[0]
        if token["booking_request_status"] not in {"Approved", "Approved Legacy"}:
            db.rollback()
            return jsonify(error="Token is not linked to an approved booking."), 409
        if token["token_status"] != "Active" or token["verified_at"] is not None:
            db.rollback()
            return jsonify(error="This token is invalid, cancelled, already used, or already verified."), 409
        if not procurement_date_is_today(token["procurement_date"], queue_date):
            db.rollback()
            return jsonify(error="This token is not valid for today's scheduled procurement."), 409

        existing = db.execute(
            "SELECT id FROM queue_entries WHERE booking_id=?",
            (token["booking_id"],),
        ).fetchone()
        if existing is not None:
            db.rollback()
            return jsonify(error="This booking has already been checked in to the queue."), 409

        next_position = db.execute(
            "SELECT COALESCE(MAX(current_position),0)+1 FROM queue_entries WHERE schedule_id=? "
            "AND queue_status IN ('Waiting','Called','In Service')",
            (token["schedule_id"],),
        ).fetchone()[0]
        stable_sequence = db.execute(
            "SELECT COALESCE(MAX(stable_sequence),0)+1 FROM queue_entries WHERE schedule_id=?",
            (token["schedule_id"],),
        ).fetchone()[0]
        token_update = db.execute(
            "UPDATE digital_tokens SET token_status='Verified', verified_at=CAST(CURRENT_TIMESTAMP AS TEXT), "
            "verified_by_admin_id=? WHERE id=? AND token_status='Active' AND verified_at IS NULL",
            (context["admin_id"], token["token_id"]),
        )
        if token_update.rowcount != 1:
            db.rollback()
            return jsonify(error="This token has already been verified."), 409

        inserted = db.execute(
            "INSERT INTO queue_entries (booking_id, centre_id, schedule_id, stable_sequence, "
            "queue_status, arrival_status, current_position) "
            "VALUES (?, ?, ?, ?, 'Waiting', 'Checked In', ?) "
            "ON CONFLICT (booking_id) DO NOTHING RETURNING id",
            (token["booking_id"], token["centre_id"], token["schedule_id"], stable_sequence, int(next_position)),
        ).fetchone()
        if inserted is None:
            db.rollback()
            return jsonify(error="This booking already has a queue entry."), 409
        db.execute(
            "INSERT INTO queue_action_history "
            "(queue_entry_id, old_status, new_status, old_position, new_position, action, admin_id, note) "
            "VALUES (?, NULL, 'Waiting', NULL, ?, 'checked_in', ?, 'Token verified; farmer added to queue.')",
            (inserted["id"], int(next_position), context["admin_id"]),
        )
        db.commit()
    except Exception:
        db.rollback()
        current_app.logger.exception("Could not check in farmer token")
        return jsonify(error="Token could not be verified and queued. Please retry."), 500

    result = db.execute(
        "SELECT q.id,q.booking_id,q.centre_id,q.schedule_id,q.stable_sequence,q.queue_status, "
        "q.arrival_status,q.current_position,q.created_at,q.updated_at,t.token_number, "
        "b.public_ref,b.farmer_id,f.name AS farmer_name, "
        "COALESCE(b.approved_quantity_kg,b.quantity_kg) AS approved_quantity_kg, "
        "s.crop_name,s.crop_variety,s.quantity_unit,b.received_quantity_kg,slot.procurement_date,c.name AS centre_name "
        "FROM queue_entries q JOIN digital_tokens t ON t.booking_id=q.booking_id "
        "JOIN procurement_bookings b ON b.id=q.booking_id JOIN farmers f ON f.id=b.farmer_id "
        "JOIN submissions s ON s.id=b.submission_id JOIN procurement_slot_schedules slot ON slot.id=q.schedule_id "
        "JOIN procurement_centres c ON c.id=q.centre_id WHERE q.id=? AND q.centre_id=?",
        (inserted["id"], context["centre_id"]),
    ).fetchone()
    return jsonify(entry=_queue_entry_payload(result), message="Token verified; farmer added to the queue."), 201


@admin_bp.post("/api/queue/<int:entry_id>/action")
@admin_login_required
def update_queue_entry(entry_id: int):
    context = current_admin_context()
    payload = request.get_json(silent=True) or {}
    action = str(payload.get("action", "")).lower()
    db = get_db()
    try:
        entry = db.execute(
            "SELECT q.*,slot.procurement_date FROM queue_entries q "
            "JOIN procurement_slot_schedules slot ON slot.id=q.schedule_id "
            "WHERE q.id=? AND q.centre_id=? FOR UPDATE OF q,slot",
            (entry_id, context["centre_id"]),
        ).fetchone()
        if entry is None:
            db.rollback()
            return jsonify(error="Queue entry not found."), 404
        current_status = entry["queue_status"]
        if action == "call":
            if current_status != "Waiting":
                db.rollback()
                return jsonify(error="Only waiting farmers can be called."), 409
            in_service = db.execute(
                "SELECT id FROM queue_entries WHERE schedule_id=? AND queue_status IN ('Called','In Service') AND id<>? LIMIT 1",
                (entry["schedule_id"], entry_id),
            ).fetchone()
            if in_service:
                db.rollback()
                return jsonify(error="A farmer is already being served."), 409
            db.execute("UPDATE queue_entries SET queue_status='Called' WHERE id=?", (entry_id,))
        elif action == "complete":
            if current_status not in {"Called", "In Service"}:
                db.rollback()
                return jsonify(error="Only a called farmer can be completed."), 409
            booking_progress = db.execute(
                "SELECT b.booking_request_status, "
                "COALESCE(b.approved_quantity_kg,b.quantity_kg) AS approved_kg, "
                "COALESCE((SELECT SUM(r.received_quantity_kg) FROM procurement_receipts r "
                "WHERE r.booking_id=b.id),0) AS received_kg "
                "FROM procurement_bookings b JOIN procurement_slot_schedules slot ON slot.id=b.schedule_id "
                "WHERE b.id=? AND slot.centre_id=? FOR UPDATE OF b",
                (entry["booking_id"], context["centre_id"]),
            ).fetchone()
            if (booking_progress is None
                    or booking_progress["booking_request_status"] not in {"Approved", "Approved Legacy"}
                    or int(booking_progress["received_kg"] or 0) < int(booking_progress["approved_kg"] or 0)):
                db.rollback()
                return jsonify(error="Record receipts for the full approved quantity before completing this queue entry."), 409
            db.execute("UPDATE queue_entries SET queue_status='Completed',current_position=NULL WHERE id=?", (entry_id,))
            db.execute(
                "UPDATE digital_tokens SET token_status='Used' WHERE booking_id=? AND token_status='Verified'",
                (entry["booking_id"],),
            )
        elif action == "missed":
            if current_status != "Waiting":
                db.rollback()
                return jsonify(error="Only waiting farmers can be marked missed."), 409
            db.execute("UPDATE queue_entries SET queue_status='Skipped',current_position=NULL WHERE id=?", (entry_id,))
        elif action == "return":
            if current_status != "Skipped":
                db.rollback()
                return jsonify(error="Only skipped farmers can return to waiting."), 409
            db.execute("UPDATE queue_entries SET queue_status='Waiting' WHERE id=?", (entry_id,))
        elif action == "position":
            if current_status != "Waiting":
                db.rollback()
                return jsonify(error="Only waiting farmers can be repositioned."), 409
            try:
                target_position = int(payload.get("position"))
            except (TypeError, ValueError):
                db.rollback()
                return jsonify(error="Queue position must be a positive integer."), 400
            waiting = db.execute(
                "SELECT id,current_position,stable_sequence FROM queue_entries "
                "WHERE schedule_id=? AND queue_status='Waiting' ORDER BY current_position NULLS LAST,stable_sequence",
                (entry["schedule_id"],),
            ).fetchall()
            if not 1 <= target_position <= len(waiting):
                db.rollback()
                return jsonify(error="Queue position is outside the waiting list."), 400
            old_position = entry["current_position"]
            ordered_ids = [row["id"] for row in waiting]
            ordered_ids.insert(target_position - 1, ordered_ids.pop(ordered_ids.index(entry_id)))
            for position, queued_id in enumerate(ordered_ids, start=1):
                db.execute(
                    "UPDATE queue_entries SET current_position=?, updated_at=CAST(CURRENT_TIMESTAMP AS TEXT) WHERE id=?",
                    (position, queued_id),
                )
            db.execute(
                "INSERT INTO queue_action_history "
                "(queue_entry_id, old_status, new_status, old_position, new_position, action, admin_id, note) "
                "VALUES (?, ?, ?, ?, ?, 'position', ?, 'Queue position changed by centre Admin.')",
                (entry_id, current_status, current_status, old_position, target_position, context["admin_id"]),
            )
            db.commit()
            return jsonify(id=entry_id, status="Waiting", position=target_position)
        else:
            db.rollback()
            return jsonify(error="Unsupported queue action."), 400

        new_status = {
            "call": "Called",
            "complete": "Completed",
            "missed": "Skipped",
            "return": "Waiting",
        }[action]
        db.execute(
            "INSERT INTO queue_action_history "
            "(queue_entry_id, old_status, new_status, old_position, new_position, action, admin_id, note) "
            "VALUES (?, ?, ?, ?, NULL, ?, ?, '')",
            (entry_id, current_status, new_status, entry["current_position"], action, context["admin_id"]),
        )

        # Persist compact positions: the serving farmer is first, then waiting farmers in order.
        active_rows = db.execute(
            "SELECT id,queue_status,current_position,stable_sequence FROM queue_entries "
            "WHERE schedule_id=? AND queue_status IN ('Waiting','Called','In Service') "
            "ORDER BY CASE WHEN queue_status IN ('Called','In Service') THEN 0 ELSE 1 END, "
            "current_position NULLS LAST,stable_sequence",
            (entry["schedule_id"],),
        ).fetchall()
        for position, row in enumerate(active_rows, start=1):
            db.execute(
                "UPDATE queue_entries SET current_position=?, updated_at=CAST(CURRENT_TIMESTAMP AS TEXT) WHERE id=?",
                (position, row["id"]),
            )
        db.commit()
        return jsonify(id=entry_id, status=action)
    except Exception:
        db.rollback()
        current_app.logger.exception("Could not update queue entry")
        return jsonify(error="Queue update could not be saved."), 500


@admin_bp.post("/api/bookings/<int:booking_id>/decision")
@admin_login_required
def decide_booking(booking_id: int):
    context = current_admin_context()
    payload = request.get_json(silent=True) or {}
    decision = str(payload.get("decision", "")).lower()
    db = get_db()
    booking = db.execute(
        "SELECT b.*, slot.centre_id, slot.capacity_kg, slot.booked_quantity_kg, slot.crop_name "
        "FROM procurement_bookings b JOIN procurement_slot_schedules slot ON slot.id=b.schedule_id "
        "WHERE b.id=? AND slot.centre_id=? FOR UPDATE OF b",
        (booking_id, context["centre_id"]),
    ).fetchone()
    if booking is None:
        return jsonify(error="Booking request not found."), 404
    if booking["booking_request_status"] != "Pending":
        return jsonify(error="This booking request has already been processed."), 409
    if decision == "approve":
        try:
            requested_kg = int(payload.get("approved_quantity_kg", booking["quantity_kg"]))
        except (TypeError, ValueError):
            return jsonify(error="Enter a valid approved quantity."), 400
        if requested_kg <= 0 or requested_kg > booking["quantity_kg"]:
            return jsonify(error="Approved quantity must be positive and no greater than requested."), 400
        procurement_date = db.execute(
            "SELECT procurement_date FROM procurement_slot_schedules WHERE id=?",
            (booking["schedule_id"],),
        ).fetchone()["procurement_date"]
        db.execute(
            "SELECT id FROM procurement_slot_schedules WHERE centre_id=? AND crop_name=? "
            "AND procurement_date=? ORDER BY id FOR UPDATE",
            (context["centre_id"], booking["crop_name"], procurement_date),
        ).fetchall()
        daily_capacity = db.execute(
            "SELECT COALESCE(SUM(capacity_kg),0) AS capacity_kg FROM procurement_slot_schedules "
            "WHERE centre_id=? AND crop_name=? AND procurement_date=? AND status <> 'Cancelled'",
            (context["centre_id"], booking["crop_name"], procurement_date),
        ).fetchone()["capacity_kg"]
        reserved = db.execute(
            "SELECT COALESCE(SUM(COALESCE(b.approved_quantity_kg,b.quantity_kg)),0) AS total FROM procurement_bookings b "
            "JOIN procurement_slot_schedules s ON s.id=b.schedule_id "
            "WHERE s.centre_id=? AND s.crop_name=? AND s.procurement_date=? "
            "AND b.booking_request_status IN ('Approved','Approved Legacy')",
            (context["centre_id"], booking["crop_name"], procurement_date),
        ).fetchone()["total"]
        if reserved + requested_kg > daily_capacity:
            db.rollback()
            return jsonify(error="Approval exceeds remaining daily crop capacity."), 409
        new_status = "Approved"
        reason = ""
    elif decision == "reject":
        requested_kg = 0
        reason = str(payload.get("reason", "")).strip()
        if not reason:
            return jsonify(error="A rejection reason is required."), 400
        new_status = "Rejected"
    else:
        return jsonify(error="Decision must be approve or reject."), 400

    try:
        db.execute(
            "UPDATE procurement_bookings SET booking_request_status=?, status=?, approved_quantity_kg=?, "
            "procurement_status=?, approved_at=CASE WHEN ?='Approved' THEN CAST(CURRENT_TIMESTAMP AS TEXT) ELSE approved_at END, "
            "approved_by_admin_id=?, rejection_reason=?, updated_at=CAST(CURRENT_TIMESTAMP AS TEXT) WHERE id=?",
            (new_status, "Confirmed" if decision == "approve" else "Cancelled",
             requested_kg if decision == "approve" else None,
             "Waiting in Queue" if decision == "approve" else "Rejected", new_status,
             context["admin_id"], reason, booking_id),
        )
        if decision == "approve":
            slot_approved_total = db.execute(
                "SELECT COALESCE(SUM(COALESCE(approved_quantity_kg,quantity_kg)),0) AS total "
                "FROM procurement_bookings WHERE schedule_id=? "
                "AND booking_request_status IN ('Approved','Approved Legacy')",
                (booking["schedule_id"],),
            ).fetchone()["total"]
            reserved_update = db.execute(
                "UPDATE procurement_slot_schedules SET booked_quantity_kg = "
                "?, updated_at=CAST(CURRENT_TIMESTAMP AS TEXT) WHERE id=? AND capacity_kg >= ?",
                (slot_approved_total, booking["schedule_id"], slot_approved_total),
            )
            if reserved_update.rowcount != 1:
                db.rollback()
                return jsonify(error="Approval exceeds remaining schedule capacity."), 409
            db.execute(
                "INSERT INTO digital_tokens (booking_id, token_number, token_status) "
                "VALUES (?, ?, 'Active') ON CONFLICT (booking_id) DO NOTHING",
                (booking_id, f"HL-{booking['public_ref']}"),
            )
            db.execute(
                "UPDATE submissions SET booked_quantity_kg = booked_quantity_kg + ?, "
                "submission_status='Booked' WHERE id=?",
                (requested_kg, booking["submission_id"]),
            )
        db.execute(
            "INSERT INTO booking_status_history (booking_id, old_status, new_status, changed_by_admin_id, note) "
            "VALUES (?, ?, ?, ?, ?)",
            (booking_id, booking["booking_request_status"], new_status, context["admin_id"], reason),
        )
        db.execute(
            "INSERT INTO notifications (farmer_id, submission_id, booking_id, title, message, recipient_role) "
            "VALUES (?, ?, ?, ?, ?, 'farmer')",
            (booking["farmer_id"], booking["submission_id"], booking_id,
             "Booking approved" if decision == "approve" else "Booking rejected",
             f"Booking {booking['public_ref']} was {new_status.lower()}." + (f" Reason: {reason}" if reason else "")),
        )
        db.commit()
    except Exception:
        db.rollback()
        current_app.logger.exception("Could not apply booking decision")
        return jsonify(error="The booking decision could not be saved."), 500
    return jsonify(id=booking_id, status=new_status, approved_quantity_kg=requested_kg)


@admin_bp.delete("/api/schedules/<schedule_group_ref>")
@admin_login_required
def archive_schedule(schedule_group_ref: str):
    context = current_admin_context()
    db = get_db()
    rows = db.execute(
        "SELECT id, procurement_date, status, publish_status, booked_quantity_kg, received_quantity_kg "
        "FROM procurement_slot_schedules WHERE schedule_group_ref=? AND centre_id=?",
        (schedule_group_ref, context["centre_id"]),
    ).fetchall()
    if not rows:
        return jsonify(error="Schedule not found."), 404

    schedule_ids = [row["id"] for row in rows]
    placeholders = ",".join("?" for _ in schedule_ids)
    operational_history = db.execute(
        "SELECT 1 FROM procurement_bookings b WHERE b.schedule_id IN (" + placeholders + ") "
        "UNION ALL SELECT 1 FROM procurement_receipts r JOIN procurement_bookings b ON b.id=r.booking_id "
        "WHERE b.schedule_id IN (" + placeholders + ") "
        "UNION ALL SELECT 1 FROM digital_tokens t JOIN procurement_bookings b ON b.id=t.booking_id "
        "WHERE b.schedule_id IN (" + placeholders + ") LIMIT 1",
        tuple(schedule_ids) * 3,
    ).fetchone()

    try:
        if operational_history:
            today = application_today().isoformat()
            db.execute(
                "UPDATE procurement_slot_schedules SET status='Cancelled', updated_at=CAST(CURRENT_TIMESTAMP AS TEXT) "
                "WHERE schedule_group_ref=? AND centre_id=? AND status<>'Completed' "
                "AND procurement_date>=? AND COALESCE(booked_quantity_kg,0)=0 "
                "AND COALESCE(received_quantity_kg,0)=0 "
                "AND NOT EXISTS (SELECT 1 FROM procurement_bookings b WHERE b.schedule_id=procurement_slot_schedules.id)",
                (schedule_group_ref, context["centre_id"], today),
            )
            db.commit()
            return jsonify(message="Schedules with operational history were preserved. Only unused future dates were cancelled.", archived=True), 200

        db.execute(
            "UPDATE procurement_slot_schedules SET status='Cancelled', updated_at=CAST(CURRENT_TIMESTAMP AS TEXT) "
            "WHERE schedule_group_ref=? AND centre_id=? AND status<>'Completed'",
            (schedule_group_ref, context["centre_id"]),
        )
        db.commit()
    except Exception:
        db.rollback()
        current_app.logger.exception("Could not archive procurement schedule")
        return jsonify(error="The schedule could not be archived. Please try again."), 500
    return jsonify(message="Schedule removed from the active list.", archived=True), 200


@admin_bp.get("/api/schedule-list")
@admin_login_required
def schedule_list_data():
    context = current_admin_context()
    db = get_db()
    progress_by_ref = {
        group["schedule_group_ref"]: group
        for group in _schedule_group_totals(context["centre_id"])
    }
    groups = db.execute(
        "SELECT schedule_group_ref, MAX(schedule_title) AS title, MAX(crop_name) AS crop_name, "
        "MAX(crop_variety) AS crop_variety, MAX(required_quantity_kg) AS required_quantity_kg, "
        "MAX(procurement_start_date) AS date_from, MAX(procurement_end_date) AS date_to, "
        "MAX(publish_status) AS publish_status "
        "FROM procurement_slot_schedules WHERE centre_id=? "
        "GROUP BY schedule_group_ref ORDER BY MAX(procurement_start_date) DESC, schedule_group_ref",
        (context["centre_id"],),
    ).fetchall()
    active = []
    completed = []
    for row in groups:
        item = dict(row)
        days = db.execute(
            "SELECT id, procurement_date, capacity_kg, status FROM procurement_slot_schedules "
            "WHERE centre_id=? AND schedule_group_ref=? AND status<>'Cancelled' ORDER BY procurement_date",
            (context["centre_id"], item["schedule_group_ref"]),
        ).fetchall()
        if not days:
            continue
        required = int(item["required_quantity_kg"] or 0)
        progress = progress_by_ref.get(item["schedule_group_ref"])
        item["actual_kg"] = int(progress["actual_kg"] if progress else 0)
        item["is_completed"] = bool(progress and progress["is_completed"])
        item["day_count"] = len(days)
        if item["is_completed"]:
            completed.append(item)
        else:
            active.append(item)
    return jsonify(active=active, completed=completed)
