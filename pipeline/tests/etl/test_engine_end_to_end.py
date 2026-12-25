"""A toy pipeline run end to end on Postgres: the real queue, the real wake-ups, two workers."""

from datetime import date

from etl.application.schedule import schedule_daily
from etl.application.worker import Worker
from etl.domain.run import Pipeline
from etl.infrastructure.clock import SystemClock
from etl.infrastructure.postgres_queue import PostgresRunQueue, PostgresWakeup

from .application.fakes import FakeLog

TOY = Pipeline("toy", stages=("extract", "load"), test_stops_after="extract")


def test_a_scheduled_run_goes_through_both_stages(connect):
    seen = []
    extract = Worker(TOY, "extract", lambda run: seen.append(("extract", run.subject_id)) or {"pages": 1},
                     PostgresRunQueue(connect()), PostgresWakeup(connect(), "toy", "extract"),
                     SystemClock(), FakeLog(), "w-extract")
    load_wakeup = PostgresWakeup(connect(), "toy", "load")
    load = Worker(TOY, "load", lambda run: seen.append(("load", run.subject_id)) or {"added": 2},
                  PostgresRunQueue(connect()), load_wakeup, SystemClock(), FakeLog(), "w-load")

    assert schedule_daily(PostgresRunQueue(connect()), TOY, [42], date(2026, 12, 26)) == 1
    assert extract.run_once() is True
    assert load_wakeup.wait(5) is True, "finishing extract wakes the load worker"
    assert load.run_once() is True

    stage, state, stats, times = connect().execute(
        "SELECT stage, state, stats, stage_times FROM etl.runs").fetchone()
    assert (stage, state, stats) == ("done", "done", {"pages": 1, "added": 2})
    assert set(times) == {"extract", "load"}
    assert seen == [("extract", 42), ("load", 42)]
