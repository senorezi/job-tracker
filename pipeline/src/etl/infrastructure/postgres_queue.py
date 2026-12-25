"""The run queue in Postgres: claiming with SKIP LOCKED, waking workers with LISTEN/NOTIFY.

Each method runs in its own transaction on a connection opened with autocommit=True.
NOTIFY is transactional, so a worker is woken only once the change it's woken for has
committed.
"""

from datetime import datetime, timedelta

import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb

from etl.domain.run import DONE, MAX_RETRIES, Mode, Run, State

CLAIM_SQL = """
UPDATE etl.runs SET state = 'running', locked_by = %(worker)s, locked_at = now()
WHERE id = (
    SELECT id FROM etl.runs
    WHERE pipeline = %(pipeline)s AND stage = %(stage)s
      AND state IN ('ready', 'retry') AND available_at <= now()
    ORDER BY available_at, id
    FOR UPDATE SKIP LOCKED
    LIMIT 1
)
RETURNING id, pipeline, subject_id, mode, stage, state, attempts
"""

_COMPLETE_SQL = """
UPDATE etl.runs SET
    stage = %(next)s,
    state = CASE WHEN %(next)s = 'done' THEN 'done' ELSE 'ready' END,
    attempts = 0,
    available_at = now(),
    locked_by = NULL, locked_at = NULL, last_error = NULL,
    stage_times = stage_times || jsonb_build_object(stage, jsonb_build_object(
        'started', etl.utc_iso(%(started)s), 'finished', etl.utc_iso(%(finished)s),
        'attempts', attempts + 1)),
    stats = stats || %(stats)s,
    finished_at = CASE WHEN %(next)s = 'done' THEN now() END
WHERE id = %(id)s AND state = 'running' AND locked_by = %(worker)s
RETURNING pipeline
"""

_FAIL_SQL = """
UPDATE etl.runs SET
    state = %(state)s, attempts = attempts + 1, available_at = now() + %(delay)s,
    locked_by = NULL, locked_at = NULL, last_error = %(error)s
WHERE id = %(id)s AND state = 'running' AND locked_by = %(worker)s
"""

_REQUEUE_STUCK_SQL = """
UPDATE etl.runs SET
    state = CASE WHEN attempts + 1 > %(max_retries)s THEN 'dead' ELSE 'retry' END,
    attempts = attempts + 1, available_at = now(),
    locked_by = NULL, locked_at = NULL,
    last_error = 'The worker stopped responding (held since ' || locked_at || ' by ' || locked_by || ')'
WHERE state = 'running' AND locked_at < now() - %(older_than)s
"""


class LostLease(Exception):
    """The worker no longer holds the run (it was requeued as stuck), so its result is dropped."""


def channel(pipeline: str, stage: str) -> str:
    return f"etl_{pipeline}_{stage}"


class PostgresRunQueue:
    def __init__(self, conn: psycopg.Connection):
        self.conn = conn

    def enqueue(self, pipeline: str, subject_id: int, mode: Mode, stage: str,
                dedupe_key: str | None) -> int | None:
        with self.conn.transaction():
            row = self.conn.execute(
                "INSERT INTO etl.runs (pipeline, subject_id, mode, stage, state, dedupe_key)"
                " VALUES (%s, %s, %s, %s, 'ready', %s) ON CONFLICT (dedupe_key) DO NOTHING RETURNING id",
                (pipeline, subject_id, mode.value, stage, dedupe_key),
            ).fetchone()
            if row is None:
                return None
            self._notify(pipeline, stage)
            return row[0]

    def claim(self, pipeline: str, stage: str, worker_id: str) -> Run | None:
        with self.conn.transaction():
            row = self.conn.execute(CLAIM_SQL, {"pipeline": pipeline, "stage": stage,
                                                "worker": worker_id}).fetchone()
        if row is None:
            return None
        run_id, pipeline, subject_id, mode, stage, state, attempts = row
        return Run(run_id, pipeline, subject_id, Mode(mode), stage, State(state), attempts)

    def complete_stage(self, run_id: int, worker_id: str, next_stage: str, stats: dict,
                       started: datetime, finished: datetime) -> None:
        with self.conn.transaction():
            row = self.conn.execute(_COMPLETE_SQL, {
                "id": run_id, "worker": worker_id, "next": next_stage, "stats": Jsonb(stats),
                "started": started, "finished": finished,
            }).fetchone()
            if row is None:
                raise LostLease(f"run {run_id} is no longer held by {worker_id}")
            if next_stage != DONE:
                self._notify(row[0], next_stage)

    def fail(self, run_id: int, worker_id: str, state: State, delay: timedelta, error: str) -> None:
        if state not in (State.RETRY, State.DEAD):
            raise ValueError(f"a failed run is retry or dead, not {state}")
        with self.conn.transaction():
            cursor = self.conn.execute(_FAIL_SQL, {"id": run_id, "worker": worker_id,
                                                   "state": state.value, "delay": delay, "error": error})
            if cursor.rowcount == 0:
                raise LostLease(f"run {run_id} is no longer held by {worker_id}")

    def restart(self, run_id: int, stage: str) -> bool:
        with self.conn.transaction():
            row = self.conn.execute(
                "UPDATE etl.runs SET stage = %s, state = 'ready', attempts = 0, available_at = now(),"
                " last_error = NULL WHERE id = %s AND state = 'dead' RETURNING pipeline", (stage, run_id)).fetchone()
            if row is None:
                return False
            self._notify(row[0], stage)
            return True

    def requeue_stuck(self, older_than: timedelta) -> int:
        with self.conn.transaction():
            cursor = self.conn.execute(_REQUEUE_STUCK_SQL, {"older_than": older_than,
                                                            "max_retries": MAX_RETRIES})
            return cursor.rowcount

    def _notify(self, pipeline: str, stage: str) -> None:
        self.conn.execute("SELECT pg_notify(%s, '')", (channel(pipeline, stage),))


class PostgresWakeup:
    """LISTENs for one stage's channel on its own connection."""

    def __init__(self, conn: psycopg.Connection, pipeline: str, stage: str):
        if not conn.autocommit:
            raise ValueError("LISTEN needs an autocommit connection")
        self.conn = conn
        conn.execute(sql.SQL("LISTEN {}").format(sql.Identifier(channel(pipeline, stage))))

    def wait(self, timeout: float) -> bool:
        woken = False
        for _ in self.conn.notifies(timeout=timeout, stop_after=1):
            woken = True
        return woken
