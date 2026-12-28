"""Standalone Supabase PostgreSQL connection helpers.

This module is separate from the existing SQLite database implementation.
It does not initialize schemas or change application workflows.
"""

import os
from pathlib import Path

import psycopg
from dotenv import load_dotenv


PROJECT_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(PROJECT_ROOT / ".env")


def get_supabase_database_url() -> str:
    """Read and validate the Supabase PostgreSQL connection string."""
    database_url = os.environ.get("SUPABASE_DATABASE_URL", "").strip()
    if not database_url:
        raise RuntimeError(
            "SUPABASE_DATABASE_URL is not set. Copy .env.example to .env "
            "and configure the Supabase PostgreSQL connection string."
        )
    return database_url


def get_supabase_connection() -> psycopg.Connection:
    """Open a separate connection to the Supabase PostgreSQL database."""
    return psycopg.connect(get_supabase_database_url(), connect_timeout=10)
