"""Application factory for the HarvestLink Flask application."""

import os
import hmac
import secrets
import json
from datetime import date
from pathlib import Path

from flask import Flask, abort, redirect, render_template, request, send_from_directory, session, jsonify, url_for as flask_url_for

from config import Config
from database.database import init_app as init_database_app, init_db, get_db
from routes.farmer_routes import farmer_bp
from routes.admin_routes import admin_bp, admin_login_required, current_admin_context
from services.realtime_auth_service import realtime_client_config
from services.date_service import application_today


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

    def template_url_for(endpoint: str, **values):
        if endpoint in {"static", "asset_library"} and "v" not in values:
            if endpoint == "static":
                asset_path = Path(app.static_folder or "static") / str(values.get("filename", ""))
            else:
                asset_path = Path(__file__).parent / "reference" / "HarvestLink_Asset_Library" / str(values.get("asset_path", ""))
            try:
                stat = asset_path.stat()
                values["v"] = f"{stat.st_mtime_ns:x}-{stat.st_size:x}"
            except OSError:
                pass
        return flask_url_for(endpoint, **values)

    app.jinja_env.globals["url_for"] = template_url_for

    # Keep runtime data in the instance directory, outside the source files.
    os.makedirs(app.instance_path, exist_ok=True)
    if not app.config.get("DATABASE_URL") and not app.config.get("DATABASE"):
        raise RuntimeError(
            "SUPABASE_DATABASE_URL is required. Set HARVESTLINK_SQLITE_PATH only "
            "for explicit isolated tests or recovery; the application will not silently use SQLite."
        )

    init_database_app(app)
    app.register_blueprint(farmer_bp, url_prefix="/farmer")
    app.register_blueprint(admin_bp)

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
        return {
            "csrf_token": token,
            "admin_cache_scope": f"{session.get('admin_id', '')}:{session.get('admin_centre_id', '')}",
            "farmer_cache_scope": str(session.get("farmer_id", "")),
        }

    asset_library_dir = Path(__file__).parent / "reference" / "HarvestLink_Asset_Library"

    @app.get("/assets/library/<path:asset_path>")
    def asset_library(asset_path: str):
        """Serve only files inside the bundled HarvestLink reference asset library."""
        return send_from_directory(asset_library_dir, asset_path)

    @app.get("/google4f46a9ef06dd5454.html")
    def google_search_console_verification():
        """Serve the Google Search Console verification file from the project root."""
        return send_from_directory(Path(__file__).parent, "google4f46a9ef06dd5454.html")

    @app.get("/robots.txt")
    def robots_txt():
        """Serve crawler rules from the project root."""
        return send_from_directory(Path(__file__).parent, "robots.txt", mimetype="text/plain")

    @app.get("/sitemap.xml")
    def sitemap_xml():
        """Serve the public-page sitemap from the project root."""
        return send_from_directory(Path(__file__).parent, "sitemap.xml", mimetype="application/xml")

    @app.get("/")
    def home():
        """Render the mobile-first HarvestLink welcome screen."""
        return render_template("farmer/landing.html")

    @app.get("/choose-account")
    def choose_account():
        """Let visitors choose Farmer or Procurer before continuing."""
        return render_template("farmer/role-selection.html")

    @app.get("/service-worker.js")
    def pwa_service_worker():
        """Serve the root-scoped worker; it caches only safe static assets."""
        response = send_from_directory(
            app.static_folder,
            "assets/pwa/service-worker.js",
            mimetype="application/javascript",
        )
        response.headers["Service-Worker-Allowed"] = "/"
        response.headers["Cache-Control"] = "no-cache"
        return response

    # PostgreSQL schema/data are provisioned by the one-time migration runner.
    # schema.sql is only for isolated SQLite tests and fresh local fallback DBs.
    with app.app_context():
        init_db()

    @app.after_request
    def set_security_headers(response):
        """Set baseline browser protections for all application responses."""
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        if request.path.startswith(("/farmer/", "/procurement-center/")):
            response.headers["X-Robots-Tag"] = "noindex, nofollow"
        if request.path.startswith("/farmer/"):
            response.headers["Cache-Control"] = "no-store"
        elif request.path.startswith("/procurement-center/"):
            response.headers["Cache-Control"] = "no-store, private"
        elif request.path.startswith("/static/") or request.path.startswith("/assets/library/"):
            versioned = bool(request.args.get("v"))
            response.headers["Cache-Control"] = (
                "public, max-age=31536000, immutable" if versioned
                else "public, max-age=3600, stale-while-revalidate=86400"
            )
        return response

    @app.get("/procurement-center/farmers")
    @admin_login_required
    def procurement_center_manage_farmers():
        """Render the authenticated, procurement-history-based Admin farmer directory."""
        return render_template("procurement_center/farmers/manage_farmers.html", admin=current_admin_context())

    @app.get("/procurement-center/schedules")
    @admin_login_required
    def procurement_center_schedules():
        """Render the existing Create Procurement Schedules screen."""
        return render_template("procurement_center/schedules/procurement_schedules.html", admin=current_admin_context())

    @app.get("/procurement-center/bookings")
    @admin_login_required
    def procurement_center_bookings():
        """Render the existing Manage Booking Requests screen."""
        admin = current_admin_context()
        return render_template(
            "procurement_center/bookings/booking_requests.html",
            admin=admin,
            realtime_config=(
                realtime_client_config(
                    "admin", admin_id=admin["admin_id"], centre_id=admin["centre_id"]
                )
                if admin else None
            ),
        )

    @app.get("/procurement-center/tokens")
    @admin_login_required
    def procurement_center_tokens():
        """Render the authenticated Digital Token Management page."""
        return render_template(
            "procurement_center/tokens/token_management.html",
            admin=current_admin_context(),
        )

    @app.get("/procurement-center/queue")
    @admin_login_required
    def procurement_center_queue():
        """Render the authenticated, Supabase-backed Manage Queue screen."""
        admin = current_admin_context()
        return render_template(
            "procurement_center/queue/queue_management.html",
            admin=admin,
            queue_today=application_today().isoformat(),
            realtime_config=realtime_client_config(
                "admin", admin_id=admin["admin_id"], centre_id=admin["centre_id"]
            ),
        )

    @app.get("/procurement-center/rescheduling")
    @admin_login_required
    def procurement_center_rescheduling():
        """Render the frontend-only Manage Rescheduling Requests preview."""
        return render_template("procurement_center/rescheduling/manage_rescheduling.html", admin=current_admin_context())

    @app.get("/procurement-center/reports")
    @admin_login_required
    def procurement_center_reports():
        """Render the frontend-only Generate Reports preview."""
        return render_template("procurement_center/reports/generate_reports.html", admin=current_admin_context())

    return app


app = create_app()


if __name__ == "__main__":
    app.run(debug=app.config["DEBUG"])
