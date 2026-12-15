"""Administrator entry route; management pages are intentionally not built yet."""

from flask import Blueprint, redirect, url_for

admin_bp = Blueprint("admin", __name__)


@admin_bp.get("/")
def dashboard():
	"""Send the unimplemented Procurer area back to account selection."""
	return redirect(url_for("choose_account"))
