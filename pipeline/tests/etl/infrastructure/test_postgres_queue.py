import threading
from datetime import datetime, timedelta, timezone

import psycopg
import pytest

from etl.domain.run import DONE, Mode, State
from etl.infrastructure.postgres_queue import CLAIM_SQL, LostLease, PostgresRunQueue, PostgresWakeup

T0 = datetime(2026, 12, 26, 12, 30, tzinfo=timezone.utc)


def row(conn, run_id):
    return conn.execute(
        "SELECT stage, state, attempts, available_at > now() AS later, last_error, stats, stage_times,"
        " finished_at IS NOT NULL AS finished, locked_by FROM etl.runs WHERE id = %s", (run_id,)
    ).fetchone()


def test_enqueue_and_claim(connect):
    queue = PostgresRunQueue(connect())
    run_id = queue.enqueue("toy", 7, Mode.SCHEDULED, "extract", "toy:7:2026-12-26")
    run = queue.claim("toy", "extract", "w1")
    assert (run.id, run.subject_id, run.mode, run.stage, run.state, run.attempts) == (
        run_id, 7, Mode.SCHEDULED, "extract", State.RUNNING, 0)
    assert queue.claim("toy", "extract", "w2") is None, "a claimed run isn't claimed again"
    assert queue.claim("toy", "load", "w2") is None, "a worker claims only its own stage"
    assert queue.claim("other", "extract", "w2") is None, "nor another pipeline's runs"


def test_the_dedupe_key_refuses_a_second_scheduled_run(connect):
    queue = PostgresRunQueue(connect())
    assert queue.enqueue("toy", 7, Mode.SCHEDULED, "extract", "toy:7:2026-12-26") is not None
    assert queue.enqueue("toy", 7, Mode.SCHEDULED, "extract", "toy:7:2026-12-26") is None
    assert queue.enqueue("toy", 7, Mode.TEST, "extract", None) is not None, "test runs aren't deduplicated"


def test_a_locked_run_is_skipped_not_waited_for(connect):
    """SKIP LOCKED: while one connection holds a run mid-claim, another takes the next run
    at once instead of blocking."""
    holder, other = connect(), connect()
    queue = PostgresRunQueue(other)
    first = queue.enqueue("toy", 1, Mode.SCHEDULED, "extract", None)
    second = queue.enqueue("toy", 2, Mode.SCHEDULED, "extract", None)
    other.execute("SET statement_timeout = '2s'")  # a blocked claim would fail the test, not hang it

    with holder.transaction():
        held = holder.execute(CLAIM_SQL, {"pipeline": "toy", "stage": "extract", "worker": "holder"}).fetchone()
        assert held[0] == first
        assert queue.claim("toy", "extract", "w2").id == second
        assert queue.claim("toy", "extract", "w2") is None


def test_many_workers_claiming_at_once_never_share_a_run(connect, migrated_url):
    queue = PostgresRunQueue(connect())
    ids = {queue.enqueue("toy", n, Mode.SCHEDULED, "extract", None) for n in range(60)}
    claimed: list[int] = []
    lock = threading.Lock()

    def drain(worker_id):
        conn = psycopg.connect(migrated_url, autocommit=True)  # not info.dsn: it leaves out the password
        try:
            own = PostgresRunQueue(conn)
            while (run := own.claim("toy", "extract", worker_id)) is not None:
                with lock:
                    claimed.append(run.id)
        finally:
            conn.close()

    threads = [threading.Thread(target=drain, args=(f"w{n}",)) for n in range(6)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=30)

    assert sorted(claimed) == sorted(ids), "every run claimed exactly once"


def test_complete_stage_advances_merges_stats_and_finishes(connect):
    conn = connect()
    queue = PostgresRunQueue(conn)
    run_id = queue.enqueue("toy", 7, Mode.SCHEDULED, "extract", None)
    queue.claim("toy", "extract", "w1")
    queue.complete_stage(run_id, "w1", "load", {"pages": 2}, T0, T0 + timedelta(seconds=2))

    stage, state, attempts, _, _, stats, times, finished, locked_by = row(conn, run_id)
    assert (stage, state, attempts, stats, finished, locked_by) == ("load", "ready", 0, {"pages": 2}, False, None)
    assert times["extract"]["attempts"] == 1
    assert times["extract"] == {"started": "2026-12-26T12:30:00.000Z", "finished": "2026-12-26T12:30:02.000Z",
                                "attempts": 1}, "UTC, whatever the session's time zone"

    queue.claim("toy", "load", "w1")
    queue.complete_stage(run_id, "w1", DONE, {"added": 3}, T0, T0)
    stage, state, *_rest = row(conn, run_id)
    assert (stage, state) == (DONE, "done")
    assert row(conn, run_id)[5] == {"pages": 2, "added": 3}
    assert row(conn, run_id)[7] is True


def test_a_worker_that_lost_its_run_cant_complete_it(connect):
    queue = PostgresRunQueue(connect())
    run_id = queue.enqueue("toy", 7, Mode.SCHEDULED, "extract", None)
    queue.claim("toy", "extract", "w1")
    with pytest.raises(LostLease):
        queue.complete_stage(run_id, "someone-else", "load", {}, T0, T0)
    with pytest.raises(LostLease):
        queue.fail(run_id, "someone-else", State.RETRY, timedelta(minutes=1), "x")


def test_a_retry_isnt_claimed_before_its_time(connect):
    conn = connect()
    queue = PostgresRunQueue(conn)
    run_id = queue.enqueue("toy", 7, Mode.SCHEDULED, "extract", None)
    queue.claim("toy", "extract", "w1")
    queue.fail(run_id, "w1", State.RETRY, timedelta(minutes=1), "TimeoutError: slow")

    stage, state, attempts, later, error, *_ = row(conn, run_id)
    assert (stage, state, attempts, later, error) == ("extract", "retry", 1, True, "TimeoutError: slow")
    assert queue.claim("toy", "extract", "w1") is None

    conn.execute("UPDATE etl.runs SET available_at = now() WHERE id = %s", (run_id,))
    assert queue.claim("toy", "extract", "w1").attempts == 1


def test_a_dead_run_is_never_claimed(connect):
    queue = PostgresRunQueue(connect())
    run_id = queue.enqueue("toy", 7, Mode.SCHEDULED, "extract", None)
    queue.claim("toy", "extract", "w1")
    queue.fail(run_id, "w1", State.DEAD, timedelta(0), "PermanentError: no job list")
    assert queue.claim("toy", "extract", "w1") is None


def test_a_run_left_running_by_a_crashed_worker_is_requeued_and_counted(connect):
    conn = connect()
    queue = PostgresRunQueue(conn)
    stuck = queue.enqueue("toy", 1, Mode.SCHEDULED, "extract", None)
    fresh = queue.enqueue("toy", 2, Mode.SCHEDULED, "extract", None)
    queue.claim("toy", "extract", "crashed")
    queue.claim("toy", "extract", "alive")
    conn.execute("UPDATE etl.runs SET locked_at = now() - interval '16 minutes' WHERE id = %s", (stuck,))

    assert queue.requeue_stuck(timedelta(minutes=15)) == 1
    stage, state, attempts, _, error, *_ = row(conn, stuck)
    assert (state, attempts) == ("retry", 1)
    assert "stopped" in error
    assert row(conn, fresh)[1] == "running", "a run still being worked on is left alone"


def test_a_run_that_keeps_crashing_its_worker_goes_dead(connect):
    conn = connect()
    queue = PostgresRunQueue(conn)
    run_id = queue.enqueue("toy", 1, Mode.SCHEDULED, "extract", None)
    queue.claim("toy", "extract", "w1")
    conn.execute("UPDATE etl.runs SET attempts = 3, locked_at = now() - interval '16 minutes' WHERE id = %s",
                 (run_id,))
    queue.requeue_stuck(timedelta(minutes=15))
    assert row(conn, run_id)[1] == "dead"


def test_completing_a_stage_wakes_a_listening_worker(connect):
    queue = PostgresRunQueue(connect())
    wakeup = PostgresWakeup(connect(), "toy", "load")
    run_id = queue.enqueue("toy", 7, Mode.SCHEDULED, "extract", None)
    assert wakeup.wait(0.2) is False, "nothing for load yet"
    queue.claim("toy", "extract", "w1")
    queue.complete_stage(run_id, "w1", "load", {}, T0, T0)
    assert wakeup.wait(5) is True


def test_enqueue_wakes_the_first_stage(connect):
    wakeup = PostgresWakeup(connect(), "toy", "extract")
    PostgresRunQueue(connect()).enqueue("toy", 7, Mode.SCHEDULED, "extract", None)
    assert wakeup.wait(5) is True


def test_a_dead_run_can_be_restarted_at_a_stage(connect):
    conn = connect()
    queue = PostgresRunQueue(conn)
    run_id = queue.enqueue("toy", 7, Mode.SCHEDULED, "extract", None)
    queue.claim("toy", "extract", "w1")
    queue.complete_stage(run_id, "w1", "transform", {}, T0, T0)
    queue.claim("toy", "transform", "w1")
    queue.fail(run_id, "w1", State.DEAD, timedelta(0), "ParseError: changed page")

    assert queue.restart(run_id, "transform") is True
    stage, state, attempts, later, error, *_ = row(conn, run_id)
    assert (stage, state, attempts, later, error) == ("transform", "ready", 0, False, None)
    assert queue.claim("toy", "transform", "w1").id == run_id


def test_only_a_dead_run_can_be_restarted(connect):
    queue = PostgresRunQueue(connect())
    run_id = queue.enqueue("toy", 7, Mode.SCHEDULED, "extract", None)
    assert queue.restart(run_id, "extract") is False
