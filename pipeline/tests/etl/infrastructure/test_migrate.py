import psycopg
import pytest

from etl.infrastructure.migrate import MigrationError, migrate, ordered_migrations


def write(root, path, text):
    file = root / path
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(text, encoding="utf-8")


def test_order_is_by_number_then_by_the_schema_order_given(tmp_path):
    for name in ["jobs/0002_searches.sql", "accounts/0001_users.sql", "jobs/0001_jobs.sql",
                 "etl/0001_runs.sql", "other/0001_x.sql", "jobs/notes.txt"]:
        write(tmp_path, name, "")
    names = [m.name for m in ordered_migrations(tmp_path, ["etl", "jobs", "accounts"])]
    assert names == ["etl/0001_runs.sql", "jobs/0001_jobs.sql", "accounts/0001_users.sql",
                     "jobs/0002_searches.sql"], "other schemas and non-SQL files are left out"


def test_a_file_without_a_number_is_refused(tmp_path):
    write(tmp_path, "jobs/jobs.sql", "")
    with pytest.raises(MigrationError):
        ordered_migrations(tmp_path, ["jobs"])


@pytest.fixture
def fresh(database_url):
    """An empty schema area: drops what earlier migrate tests created."""
    conn = psycopg.connect(database_url, autocommit=True)
    conn.execute("DROP SCHEMA IF EXISTS mtest CASCADE")
    if _has_table(conn):
        conn.execute("DELETE FROM etl.schema_migrations WHERE name LIKE 'mtest/%'")
    yield conn
    conn.execute("DROP SCHEMA IF EXISTS mtest CASCADE")
    conn.close()


def _has_table(conn):
    return conn.execute("SELECT to_regclass('etl.schema_migrations') IS NOT NULL").fetchone()[0]


def test_applies_in_order_and_a_second_run_applies_nothing(tmp_path, fresh):
    write(tmp_path, "mtest/0001_schema.sql", "CREATE SCHEMA mtest; CREATE TABLE mtest.a (id int);")
    write(tmp_path, "mtest/0002_more.sql", "ALTER TABLE mtest.a ADD COLUMN name text;")

    assert migrate(fresh, tmp_path, ["mtest"]) == ["mtest/0001_schema.sql", "mtest/0002_more.sql"]
    assert migrate(fresh, tmp_path, ["mtest"]) == []
    fresh.execute("INSERT INTO mtest.a (id, name) VALUES (1, 'ok')")


def test_a_failing_migration_leaves_no_trace(tmp_path, fresh):
    write(tmp_path, "mtest/0001_schema.sql", "CREATE SCHEMA mtest;")
    write(tmp_path, "mtest/0002_broken.sql", "CREATE TABLE mtest.b (id int); SELECT * FROM no_such_table;")

    with pytest.raises(MigrationError, match="mtest/0002_broken.sql"):
        migrate(fresh, tmp_path, ["mtest"])

    assert fresh.execute("SELECT to_regclass('mtest.b')").fetchone()[0] is None
    applied = [r[0] for r in fresh.execute("SELECT name FROM etl.schema_migrations WHERE name LIKE 'mtest/%'")]
    assert applied == ["mtest/0001_schema.sql"], "the migration before it stays applied"
