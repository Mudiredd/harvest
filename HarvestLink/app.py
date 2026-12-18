"""Application factory for the HarvestLink Flask application."""

import os
import hmac
import secrets
import json
from datetime import date
from pathlib import Path

from flask import Flask, abort, render_template, request, send_from_directory, session, jsonify

from config import Config
from database.database import init_app as init_database_app, init_db, get_db
from routes.farmer_routes import farmer_bp


def create_app(config_class: type[Config] = Config) -> Flask:
    """Create and configure a Flask application instance."""
    app = Flask(
        __name__,
        template_folder="templates",
        static_folder="static",
        instance_relative_config=True,
    )
    app.config.from_object(config_class)
    if not app.config.get("SECRET_KEY"):
        # Local-only fallback permits running the prototype without checked-in secrets.
        # Deployments should always provide a stable high-entropy environment secret.
        app.config["SECRET_KEY"] = secrets.token_urlsafe(48)

    # Keep runtime data in the instance directory, outside the source files.
    os.makedirs(app.instance_path, exist_ok=True)
    if not app.config.get("DATABASE"):
        app.config["DATABASE"] = os.path.join(app.instance_path, "harvestlink.sqlite3")

    init_database_app(app)
    app.register_blueprint(farmer_bp, url_prefix="/farmer")

    @app.before_request
    def protect_state_changes():
        """Require a session-bound CSRF token for every unsafe HTTP method."""
        if app.config.get("TESTING"):
            return None
        if request.method in {"GET", "HEAD", "OPTIONS"}:
            return None
        expected = session.get("csrf_token", "")
        supplied = request.form.get("csrf_token", "") or request.headers.get("X-CSRF-Token", "")
        if not expected or not supplied or not hmac.compare_digest(expected, supplied):
            abort(400, description="The form expired or is invalid. Reload and try again.")
        return None

    @app.context_processor
    def inject_csrf_token():
        """Make a per-session CSRF token available to form templates."""
        token = session.get("csrf_token")
        if token is None:
            token = secrets.token_urlsafe(32)
            session["csrf_token"] = token
        return {"csrf_token": token}

    asset_library_dir = Path(__file__).parent / "reference" / "HarvestLink_Asset_Library"

    @app.get("/assets/library/<path:asset_path>")
    def asset_library(asset_path: str):
        """Serve only files inside the bundled HarvestLink reference asset library."""
        return send_from_directory(asset_library_dir, asset_path)

    @app.get("/")
    def home():
        """Render the mobile-first HarvestLink welcome screen."""
        return render_template("farmer/landing.html")

    @app.get("/choose-account")
    def choose_account():
        """Let visitors choose Farmer or Procurer before continuing."""
        return render_template("farmer/role-selection.html")

    # Safe to run on every startup; schema.sql uses CREATE IF NOT EXISTS.
    with app.app_context():
        init_db()

    @app.after_request
    def set_security_headers(response):
        """Set baseline browser protections for all application responses."""
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        return response

    @app.get("/procurement-center/login")
    def procurement_center_login():
        """Render the static Procurement Centre administrator login preview."""
        return render_template("procurement_center/auth/login.html")

    @app.get("/procurement-center/register")
    def procurement_center_register():
        """Render the static Procurement Centre administrator registration preview."""
        return render_template("procurement_center/auth/register.html")

    @app.get("/procurement-center/dashboard")
    def procurement_center_dashboard():
        """Render the static Procurement Centre administrator dashboard preview."""
        return render_template("procurement_center/dashboard/dashboard.html")

    @app.get("/procurement-center/farmers")
    def procurement_center_manage_farmers():
        """Render the frontend-only Manage Farmers preview."""
        return render_template("procurement_center/farmers/manage_farmers.html")

    @app.get("/procurement-center/schedules")
    def procurement_center_schedules():
        """Render the frontend-only Create Procurement Schedules preview."""
        return render_template("procurement_center/schedules/procurement_schedules.html")

    @app.get("/procurement-center/bookings")
    def procurement_center_bookings():
        """Render the frontend-only Manage Booking Requests preview."""
        return render_template("procurement_center/bookings/booking_requests.html")

    @app.get("/procurement-center/tokens")
    def procurement_center_tokens():
        """Render the frontend-only Digital Token Management preview."""
        return render_template("procurement_center/tokens/token_management.html")

    @app.get("/procurement-center/queue")
    def procurement_center_queue():
        """Render the frontend-only Manage Queue preview."""
        return render_template("procurement_center/queue/queue_management.html")

    @app.get("/procurement-center/rescheduling")
    def procurement_center_rescheduling():
        """Render the frontend-only Manage Rescheduling Requests preview."""
        return render_template("procurement_center/rescheduling/manage_rescheduling.html")

    @app.get("/procurement-center/reports")
    def procurement_center_reports():
        """Render the frontend-only Generate Reports preview."""
        return render_template("procurement_center/reports/generate_reports.html")

    @app.get("/procurement-center/profile")
    def procurement_center_profile():
        """Render the frontend-only Profile and Settings preview."""
        return render_template("procurement_center/settings/profile_settings.html")

    @app.get("/procurement-center/reset-password")
    def procurement_center_reset_password():
        """Render the frontend-only Reset Password preview."""
        return render_template("procurement_center/settings/reset_password.html")

    def _procurement_payload(selected_date: str, centre_id: int = 1):
        db = get_db()
        schedule_rows = db.execute(
            "SELECT s.id, s.public_ref, s.centre_id, s.crop_name, s.crop_variety, "
            "s.procurement_date, s.capacity_kg, s.received_quantity_kg, s.quantity_unit "
            "FROM procurement_slot_schedules AS s "
            "WHERE s.centre_id = ? AND s.procurement_date = ? AND s.publish_status = 'Published' "
            "ORDER BY s.id",
            (centre_id, selected_date),
        ).fetchall()
        schedules = []
        for row in schedule_rows:
            item = dict(row)
            approved_row = db.execute(
                "SELECT COALESCE(SUM(quantity_kg), 0) AS approved_kg "
                "FROM procurement_bookings "
                "WHERE schedule_id = ? AND booking_request_status IN ('Approved', 'Approved Legacy')",
                (item["id"],),
            ).fetchone()
            approved_kg = approved_row["approved_kg"] if approved_row else 0
            item["required_kg"] = item.pop("capacity_kg")
            item["approved_kg"] = approved_kg
            item["actual_kg"] = item.pop("received_quantity_kg")
            schedules.append(item)

        history_rows = db.execute(
            "SELECT s.public_ref, s.crop_name, s.procurement_date, pr.received_quantity_kg, "
            "pr.received_at, pr.note, au.name AS updated_by, pr.booking_id "
            "FROM procurement_receipts AS pr "
            "JOIN procurement_bookings AS b ON b.id = pr.booking_id "
            "JOIN procurement_slot_schedules AS s ON s.id = b.schedule_id "
            "LEFT JOIN admin_users AS au ON au.id = pr.received_by_admin_id "
            "WHERE s.centre_id = ? AND s.procurement_date = ? "
            "ORDER BY pr.received_at ASC, pr.id ASC",
            (centre_id, selected_date),
        ).fetchall()
        history = []
        cumulative = {}
        for row in history_rows:
            item = dict(row)
            schedule_id_row = db.execute(
                "SELECT schedule_id FROM procurement_bookings WHERE id = ?",
                (item["booking_id"],),
            ).fetchone()
            schedule_id = schedule_id_row["schedule_id"] if schedule_id_row else None
            cumulative[schedule_id] = cumulative.get(schedule_id, 0) + item["received_quantity_kg"]
            item["cumulative_kg"] = cumulative[schedule_id]
            history.append(item)
        return {"schedules": schedules, "history": history}

    @app.get("/procurement-center/procurement")
    def procurement_center_procurement():
        selected_date = request.args.get("date") or date.today().isoformat()
        centre_id = 1
        centre = get_db().execute("SELECT name FROM procurement_centres WHERE id = ?", (centre_id,)).fetchone()
        payload = _procurement_payload(selected_date, centre_id)
        return render_template(
            "procurement_center/procurement/update_procurement.html",
            selected_date=selected_date,
            centre_name=centre["name"] if centre else "Greenfield Procurement Centre",
            procurement_data_json=json.dumps(payload),
        )

    @app.post("/procurement-center/procurement/update")
    def procurement_center_procurement_update():
        payload = request.get_json(silent=True) or {}
        try:
            schedule_id = int(payload.get("schedule_id", 0))
            received_qtl = float(payload.get("received_quantity", 0))
        except (TypeError, ValueError):
            return jsonify(error="Enter a valid received quantity."), 400
        if schedule_id <= 0 or received_qtl <= 0:
            return jsonify(error="Quantity must be greater than zero."), 400
        received_kg = int(round(received_qtl * 100))
        status = str(payload.get("procurement_status", "In Progress"))
        notes = str(payload.get("notes", "")).strip()
        db = get_db()
        schedule = db.execute(
            "SELECT s.*, c.name AS centre_name FROM procurement_slot_schedules AS s "
            "JOIN procurement_centres AS c ON c.id = s.centre_id WHERE s.id = ? AND s.centre_id = 1",
            (schedule_id,),
        ).fetchone()
        if schedule is None:
            return jsonify(error="This schedule is not available in the selected procurement centre."), 404
        approved_row = db.execute(
            "SELECT COALESCE(SUM(quantity_kg), 0) AS approved_kg FROM procurement_bookings "
            "WHERE schedule_id = ? AND booking_request_status IN ('Approved', 'Approved Legacy')",
            (schedule_id,),
        ).fetchone()
        approved_kg = approved_row["approved_kg"] if approved_row else 0
        if approved_kg <= 0:
            return jsonify(error="This schedule has no approved quantity to receive."), 400
        previous_kg = schedule["received_quantity_kg"]
        cumulative_kg = previous_kg + received_kg
        remaining_kg = max(0, approved_kg - previous_kg)
        if received_kg > remaining_kg:
            allow_exceed = bool(payload.get("allow_exceed", False))
            if not allow_exceed:
                return jsonify(error="The received quantity exceeds the remaining approved quantity."), 400
        if approved_kg > 0 and cumulative_kg < approved_kg and status == "Completed":
            return jsonify(error="Completed requires the approved quantity to be fully received."), 400

        try:
            db.execute(
                "UPDATE procurement_slot_schedules SET received_quantity_kg = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                (cumulative_kg, schedule_id),
            )
            approved_booking = db.execute(
                "SELECT id FROM procurement_bookings WHERE schedule_id = ? "
                "AND booking_request_status IN ('Approved', 'Approved Legacy') ORDER BY id ASC LIMIT 1",
                (schedule_id,),
            ).fetchone()
            if approved_booking is not None:
                db.execute(
                    "INSERT INTO procurement_receipts (booking_id, received_quantity_kg, received_by_admin_id, note) VALUES (?, ?, ?, ?)",
                    (approved_booking["id"], received_kg, 1, notes),
                )
                db.execute(
                    "UPDATE procurement_bookings SET received_quantity_kg = received_quantity_kg + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                    (received_kg, approved_booking["id"]),
                )
                if approved_kg > 0 and cumulative_kg >= approved_kg:
                    db.execute("UPDATE procurement_bookings SET procurement_status = 'Completed', status = 'Completed' WHERE id = ?", (approved_booking["id"],))
                elif cumulative_kg > 0:
                    db.execute("UPDATE procurement_bookings SET procurement_status = 'Partially Procured', status = 'Partially Procured' WHERE id = ?", (approved_booking["id"],))
            db.commit()
        except Exception:
            db.rollback()
            app.logger.exception("Could not save procurement update")
            return jsonify(error="The procurement update could not be saved."), 500

        result_payload = _procurement_payload(schedule["procurement_date"], 1)
        return jsonify(result_payload)

    return app


app = create_app()


if __name__ == "__main__":
    app.run(debug=app.config["DEBUG"])
