# HarvestLink

HarvestLink is a modular Flask starter for a farmer procurement scheduling and status-tracking system. This first scaffold includes application setup, SQLite initialization, role-specific blueprint modules, a shared landing page, and responsive design foundations. Farmer/admin UI workflows have intentionally not been added yet.

## Requirements

- Python 3.10 or newer
- pip

## Create and activate a virtual environment

From the `HarvestLink` project directory:

```bash
python3 -m venv .venv
source .venv/bin/activate
```

On Windows PowerShell, activate with `.venv\\Scripts\\Activate.ps1`.

## Install dependencies

```bash
python -m pip install --upgrade pip
pip install -r requirements.txt
```

## Run the application

```bash
python app.py
```

Open <http://127.0.0.1:5000/>. The application creates its SQLite database at `instance/harvestlink.sqlite3` on startup. The database is local runtime data and is excluded from version control.

### Local test login

The farmer login screen accepts this development-only demo account:

- Mobile: `9876543210`
- Password: `TestFarmer123!`

This account is configured locally and is not stored in SQLite. Disable it outside local development by setting `HARVESTLINK_DEMO_AUTH=0`. You can override the credentials with `HARVESTLINK_DEMO_MOBILE` and `HARVESTLINK_DEMO_PASSWORD` environment variables. Do not use the demo account or development secret for a deployed application.

For Flask CLI use, set `FLASK_APP=app.py` and run `flask run`. Set `FLASK_DEBUG=1` only for local development.

## Initialize the database explicitly

The database is initialized automatically by `create_app()`. To initialize it from Python:

```bash
python -c "from app import app; print(app.config['DATABASE'])"
```

Calling `database.database.init_db()` within an application context is safe to repeat.

## Run tests

```bash
python -m unittest discover -s tests -v
```

## Project layout

- `routes/`: farmer/admin Flask blueprints.
- `services/`: business-logic module boundaries, kept separate from request handling.
- `database/`: SQLite connection lifecycle and schema.
- `templates/`: shared, farmer, and admin Jinja template areas.
- `static/`: design tokens, shared/role-specific CSS and JavaScript, and assets.
- `tests/`: standard-library unittest coverage for app startup and database setup.
