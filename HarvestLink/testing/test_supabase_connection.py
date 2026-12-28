"""Standalone Supabase PostgreSQL connectivity test."""

import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from database.supabase_database import get_supabase_connection


def main() -> int:
    try:
        with get_supabase_connection() as connection:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                result = cursor.fetchone()

        if result == (1,):
            print("SUCCESS: Supabase PostgreSQL connection verified (SELECT 1 returned 1).")
            return 0

        print("FAILURE: Supabase PostgreSQL connected, but SELECT 1 returned an unexpected result.")
        return 1
    except Exception as error:
        print(f"FAILURE: Could not connect to Supabase PostgreSQL: {error}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
