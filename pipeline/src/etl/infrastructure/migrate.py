"""Applies migrations/<schema>/NNNN_name.sql files in order, each in its own transaction,
and records them in etl.schema_migrations so each is applied once.

Order: by number first, then by the order the database's schemas are listed in. So
etl/0001 and jobs/0001 both come before jobs/0002, and a later file in one schema can
depend on an earlier file in another (jobs/0002 on accounts/0001).
"""

import re
from dataclasses import dataclass
from pathlib import Path

import psycopg

_NUMBERED = re.compile(r"^(\d{4})_[a-z0-9_]+\.sql$")
_LOCK_KEY = 7_315_002  # pg_advisory_lock: one migrator at a time per database


class MigrationError(Exception):
    pass


@dataclass(frozen=True)
class Migration:
    name: str  # "jobs/0001_jobs.sql"
    path: Path
    number: int
    schema_rank: int


def ordered_migrations(root: Path, schemas: list[str]) -> list[Migration]:
    found = []
    for rank, schema in enumerate(schemas):
        folder = root / schema
        if not folder.is_dir():
            continue
        for path in folder.glob("*.sql"):
            match = _NUMBERED.match(path.name)
            if not match:
                raise MigrationError(f"{schema}/{path.name}: migrations are named NNNN_name.sql")
            found.append(Migration(f"{schema}/{path.name}", path, int(match.group(1)), rank))
    return sorted(found, key=lambda m: (m.number, m.schema_rank, m.name))


def migrate(conn: psycopg.Connection, root: Path, schemas: list[str]) -> list[str]:
    """Applies what's missing. Returns the names applied. A failing file is rolled back
    entirely and stops the run; the files before it stay applied."""
    if not conn.autocommit:
        raise ValueError("migrate needs an autocommit connection (it manages its own transactions)")
    migrations = ordered_migrations(root, schemas)
    conn.execute("SELECT pg_advisory_lock(%s)", (_LOCK_KEY,))
    try:
        conn.execute("CREATE SCHEMA IF NOT EXISTS etl")
        conn.execute("CREATE TABLE IF NOT EXISTS etl.schema_migrations ("
                     " name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())")
        done = {row[0] for row in conn.execute("SELECT name FROM etl.schema_migrations")}
        applied = []
        for migration in migrations:
            if migration.name in done:
                continue
            try:
                with conn.transaction():
                    conn.execute(migration.path.read_text(encoding="utf-8"))
                    conn.execute("INSERT INTO etl.schema_migrations (name) VALUES (%s)", (migration.name,))
            except psycopg.Error as error:
                raise MigrationError(f"{migration.name} failed: {error}") from error
            applied.append(migration.name)
        return applied
    finally:
        conn.execute("SELECT pg_advisory_unlock(%s)", (_LOCK_KEY,))
