"""A throwaway Postgres database for the tests that need one.

The tests read PIPELINE_TEST_DATABASE_URL (from the environment, or pipeline/.env),
create a fresh database next to it for the session, and drop it at the end. Without
the setting, those tests fail with instructions instead of skipping: a green run
must mean the queue was really tested against Postgres.
"""

import os
import uuid
from pathlib import Path

import pytest

ENV_FILE = Path(__file__).resolve().parents[1] / ".env"
MIGRATIONS = Path(__file__).resolve().parents[1] / "migrations"

HOW_TO = """PIPELINE_TEST_DATABASE_URL isn't set.

These tests need Postgres. Create the role once (it asks for the postgres password):
  & "C:\\Program Files\\PostgreSQL\\18\\bin\\psql.exe" -U postgres -c "CREATE ROLE pipeline LOGIN CREATEDB PASSWORD 'choose-one';" -c "CREATE DATABASE jobs OWNER pipeline;"
then copy pipeline/.env.example to pipeline/.env and fill in the password."""


def read_env_file(path: Path) -> dict[str, str]:
    if not path.exists():
        return {}
    values = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip()
    return values


def test_database_url() -> str | None:
    return os.environ.get("PIPELINE_TEST_DATABASE_URL") or read_env_file(ENV_FILE).get(
        "PIPELINE_TEST_DATABASE_URL")


test_database_url.__test__ = False  # not a test, despite its name


@pytest.fixture(scope="session")
def database_url():
    import psycopg
    from psycopg import sql
    from psycopg.conninfo import conninfo_to_dict, make_conninfo

    base = test_database_url()
    if not base:
        pytest.fail(HOW_TO, pytrace=False)
    name = f"pipeline_test_{uuid.uuid4().hex[:12]}"
    with psycopg.connect(base, autocommit=True) as admin:
        admin.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
    params = conninfo_to_dict(base)
    params["dbname"] = name
    try:
        yield make_conninfo(**params)
    finally:
        with psycopg.connect(base, autocommit=True) as admin:
            admin.execute(sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(sql.Identifier(name)))


@pytest.fixture(scope="session")
def migrated_url(database_url):
    """The test database with every migration applied."""
    import psycopg

    from etl.infrastructure.migrate import migrate

    with psycopg.connect(database_url, autocommit=True) as conn:
        migrate(conn, MIGRATIONS, ["etl", "jobs", "accounts"])
    return database_url


@pytest.fixture
def connect(migrated_url):
    """Opens autocommit connections to the migrated database and closes them after the test.
    Each test starts with empty tables."""
    import psycopg

    opened = []

    def _connect():
        conn = psycopg.connect(migrated_url, autocommit=True)
        opened.append(conn)
        return conn

    _connect().execute("TRUNCATE etl.runs, jobs.companies, jobs.jobs RESTART IDENTITY CASCADE")
    yield _connect
    for conn in opened:
        conn.close()
