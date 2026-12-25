from datetime import timedelta

from etl.application.schedule import schedule_daily
from etl.application.worker import Worker
from etl.domain.run import DONE, Mode, PermanentError, Pipeline, State

from .fakes import FakeClock, FakeLog, FakeQueue, FakeWakeup

TOY = Pipeline("toy", stages=("extract", "load"), test_stops_after="extract")


def make_worker(queue, stage, handler, wakeup=None, log=None):
    return Worker(TOY, stage, handler, queue, wakeup or FakeWakeup(), FakeClock(), log or FakeLog(),
                  worker_id="test:1")


def test_success_advances_records_stats_and_wakes_the_next_stage():
    queue, log = FakeQueue(), FakeLog()
    run_id = queue.enqueue("toy", 7, Mode.SCHEDULED, "extract", None)
    worker = make_worker(queue, "extract", lambda run: {"pages": 2}, log=log)

    assert worker.run_once() is True

    stored = queue.runs[run_id]
    assert (stored.run.stage, stored.run.state) == ("load", State.READY)
    assert stored.stats == {"pages": 2}
    assert stored.stage_times["extract"]["attempts"] == 1
    assert ("toy", "load") in queue.notified
    assert log.events[-1] == {  # the fake clock steps 1 s per reading
        "pipeline": "toy", "run_id": run_id, "stage": "extract", "attempt": 1,
        "outcome": "ok", "duration_ms": 1000, "next_stage": "load",
    }


def test_the_last_stage_finishes_the_run():
    queue = FakeQueue()
    run_id = queue.enqueue("toy", 7, Mode.SCHEDULED, "extract", None)
    make_worker(queue, "extract", lambda run: {}).run_once()
    make_worker(queue, "load", lambda run: {"added": 1}).run_once()
    assert (queue.runs[run_id].run.stage, queue.runs[run_id].run.state) == (DONE, State.DONE)


def test_a_test_run_finishes_after_its_last_test_stage():
    queue = FakeQueue()
    run_id = queue.enqueue("toy", 7, Mode.TEST, "extract", None)
    make_worker(queue, "extract", lambda run: {}).run_once()
    assert queue.runs[run_id].run.stage == DONE
    assert ("toy", "load") not in queue.notified


def test_a_failure_is_retried_with_backoff_then_dead_after_three_retries():
    queue, log = FakeQueue(), FakeLog()
    run_id = queue.enqueue("toy", 7, Mode.SCHEDULED, "extract", None)

    def boom(run):
        raise TimeoutError("page 2 timed out")

    worker = make_worker(queue, "extract", boom, log=log)
    delays = []
    for _ in range(4):
        queue.make_all_available()
        assert worker.run_once() is True
        delays.append(queue.runs[run_id].available_after)

    stored = queue.runs[run_id]
    assert delays[:3] == [timedelta(minutes=1), timedelta(minutes=5), timedelta(minutes=25)]
    assert stored.run.state == State.DEAD
    assert stored.run.attempts == 4
    assert stored.last_error == "TimeoutError: page 2 timed out"
    assert [e["outcome"] for e in log.events] == ["retry", "retry", "retry", "dead"]


def test_a_permanent_error_is_dead_at_once():
    queue = FakeQueue()
    run_id = queue.enqueue("toy", 7, Mode.SCHEDULED, "extract", None)

    def garbage(run):
        raise PermanentError("the page has no job list")

    make_worker(queue, "extract", garbage).run_once()
    assert queue.runs[run_id].run.state == State.DEAD


def test_nothing_to_claim_returns_false():
    assert make_worker(FakeQueue(), "extract", lambda run: {}).run_once() is False


def test_run_forever_waits_when_idle_and_stops_when_asked():
    queue = FakeQueue()
    stop = {"now": False}
    wakeup = FakeWakeup(on_wait=lambda: stop.update(now=True))
    worker = make_worker(queue, "extract", lambda run: {}, wakeup=wakeup)

    worker.run_forever(should_stop=lambda: stop["now"])

    assert wakeup.waits, "an idle worker waits for a notification"
    assert all(t <= 5 for t in wakeup.waits), "waits in short slices so a stop is noticed quickly"
    assert queue.requeue_calls >= 1, "an idle worker also looks for runs left by a crashed worker"


def test_a_stop_request_lets_the_current_run_finish():
    queue = FakeQueue()
    first = queue.enqueue("toy", 1, Mode.SCHEDULED, "extract", None)
    second = queue.enqueue("toy", 2, Mode.SCHEDULED, "extract", None)
    stop = {"now": False}

    def handler(run):
        stop["now"] = True  # SIGTERM arrives while this run is being handled
        return {}

    make_worker(queue, "extract", handler).run_forever(should_stop=lambda: stop["now"])

    assert queue.runs[first].run.stage == "load"
    assert queue.runs[second].run.stage == "extract", "no new run is claimed after the stop"


def test_schedule_daily_enqueues_one_run_per_subject_per_day():
    from datetime import date

    queue = FakeQueue()
    day = date(2026, 12, 26)
    assert schedule_daily(queue, TOY, [1, 2], day) == 2
    assert schedule_daily(queue, TOY, [1, 2], day) == 0, "scheduling twice the same day does nothing"
    assert {s.dedupe_key for s in queue.runs.values()} == {"toy:1:2026-12-26", "toy:2:2026-12-26"}
