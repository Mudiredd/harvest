"""Request-scoped database connections for PostgreSQL and isolated SQLite tests."""

import sqlite3
from contextlib import contextmanager
from pathlib import Path

from flask import current_app, g
import psycopg


class CompatibleRow(dict):
    """Mapping row that also supports the positional access used by legacy SQL."""

    def __getitem__(self, key):
        if isinstance(key, int):
            key = tuple(self.keys())[key]
        return super().__getitem__(key)


def _row_factory(cursor):
    if cursor.description is None:
        return lambda values: values
    columns = tuple(column.name for column in cursor.description)
    return lambda values: CompatibleRow(zip(columns, values))


class PostgresConnection:
    """Small compatibility wrapper for existing parameterized Flask queries."""

    def __init__(self, connection: psycopg.Connection):
        self._connection = connection

    def execute(self, query: str, parameters=()):
        # Existing route SQL uses SQLite's positional marker. Queries in this
        # codebase do not contain literal question marks.
        return self._connection.execute(query.replace("?", "%s"), parameters)

    def transaction(self):
        """Return a transaction context after closing any prior read transaction."""
        @contextmanager
        def atomic_transaction():
            self._connection.commit()
            with self._connection.transaction():
                yield self

        return atomic_transaction()

    def commit(self) -> None:
        self._connection.commit()

    def rollback(self) -> None:
        self._connection.rollback()

    def close(self) -> None:
        self._connection.close()


class SQLiteConnection:
    """Transaction helper around the explicitly selected SQLite test DB."""

    def __init__(self, connection: sqlite3.Connection):
        self._connection = connection

    def __getattr__(self, name):
        return getattr(self._connection, name)

    @contextmanager
    def transaction(self):
        """Use a write-reserving transaction for race-safe isolated tests."""
        self._connection.execute("BEGIN IMMEDIATE")
        try:
            yield self
            self._connection.commit()
        except Exception:
            self._connection.rollback()
            raise


def get_db() -> sqlite3.Connection | PostgresConnection:
    """Return the request-scoped configured connection, creating it as needed."""
    if "db" not in g:
        database_url = current_app.config.get("DATABASE_URL")
        if database_url:
            connection = psycopg.connect(
                database_url,
                connect_timeout=10,
                row_factory=_row_factory,
            )
            g.db = PostgresConnection(connection)
            return g.db

        database_path = Path(current_app.config["DATABASE"])
        database_path.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(database_path)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        g.db = SQLiteConnection(connection)
    return g.db


def transaction(connection):
    """Return an atomic transaction context for either supported DB backend."""
    if hasattr(connection, "transaction"):
        return connection.transaction()

    @contextmanager
    def sqlite_transaction():
        connection.execute("BEGIN IMMEDIATE")
        try:
            yield
            connection.commit()
        except Exception:
            connection.rollback()
            raise

    return sqlite_transaction()


def close_db(_error: BaseException | None = None) -> None:
    """Close the request-scoped database connection, if one was opened."""
    connection = g.pop("db", None)
    if connection is not None:
        connection.close()


def init_db() -> None:
    """Initialize only the explicitly selected SQLite test database."""
    if current_app.config.get("DATABASE_URL"):
        return
    schema_path = Path(__file__).with_name("schema.sql")
    get_db().executescript(schema_path.read_text(encoding="utf-8"))


def init_app(app) -> None:
    """Attach connection cleanup to a Flask application."""
    app.teardown_appcontext(close_db)
