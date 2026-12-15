"""Application factory for the HarvestLink Flask application."""

import os
from pathlib import Path

from flask import Flask, render_template, send_from_directory

from config import Config
from database.database import init_app as init_database_app, init_db
from routes.admin_routes import admin_bp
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

    # Keep runtime data in the instance directory, outside the source files.
    os.makedirs(app.instance_path, exist_ok=True)
    if not app.config.get("DATABASE"):
        app.config["DATABASE"] = os.path.join(app.instance_path, "harvestlink.sqlite3")

    init_database_app(app)
    app.register_blueprint(farmer_bp, url_prefix="/farmer")
    app.register_blueprint(admin_bp, url_prefix="/admin")

    asset_library_dir = Path(__file__).parent / "reference" / "HarvestLink_Asset_Library"

    @app.get("/assets/library/<path:asset_path>")
    def asset_library(asset_path: str):
        """Serve only files inside the bundled HarvestLink reference asset library."""
        return send_from_directory(asset_library_dir, asset_path)

    @app.get("/")
    def home():
        """Render the mobile-first HarvestLink welcome screen."""
        return render_template("farmer/pages/landing.html")

    @app.get("/choose-account")
    def choose_account():
        """Let visitors choose Farmer or Procurer before continuing."""
        return render_template("farmer/pages/role-selection.html")

    # Safe to run on every startup; schema.sql uses CREATE IF NOT EXISTS.
    with app.app_context():
        init_db()

    return app


app = create_app()


if __name__ == "__main__":
    app.run(debug=app.config["DEBUG"])
