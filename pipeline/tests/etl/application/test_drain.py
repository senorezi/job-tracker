from etl.application.drain import drain
from etl.domain.run import DONE, Mode, Pipeline, State

from .fakes import FakeClock, FakeLog, FakeQueue

TOY = Pipeline("toy", stages=("extract", "load"), test_stops_after="extract")


def test_drain_takes_every_waiting_run_through_every_stage():
    queue = FakeQueue()
    a = queue.enqueue("toy", 1, Mode.SCHEDULED, "extract", None)
    b = queue.enqueue("toy", 2, Mode.TEST, "extract", None)
    handled = drain(TOY, queue, {"extract": lambda r: {}, "load": lambda r: {}}, FakeClock(), FakeLog(), "cli")
    assert handled == 3, "two extracts and one load (the test run stops after extract)"
    assert queue.runs[a].run.stage == DONE and queue.runs[b].run.stage == DONE


def test_drain_leaves_failed_runs_waiting_for_their_retry():
    queue = FakeQueue()
    run_id = queue.enqueue("toy", 1, Mode.SCHEDULED, "extract", None)

    def boom(run):
        raise TimeoutError("slow")

    assert drain(TOY, queue, {"extract": boom, "load": lambda r: {}}, FakeClock(), FakeLog(), "cli") == 1
    assert queue.runs[run_id].run.state == State.RETRY
