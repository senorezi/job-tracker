import pytest

from etl.domain.run import Mode, State
from jobtracker.application.ports import RunSummary
from jobtracker.application.runs import RunActionError, reparse

from ...etl.application.fakes import FakeQueue
from .fakes import FakeJobsRepository


def summary(run_id, stage, state):
    return RunSummary(run_id, "scheduled", stage, state, 1, "ParseError: x", {})


def setup(stage, state):
    queue, repo = FakeQueue(), FakeJobsRepository([])
    run_id = queue.enqueue("jobs", 1, Mode.SCHEDULED, "extract", None)
    queue.runs[run_id].run = queue.runs[run_id].run.__class__(
        run_id, "jobs", 1, Mode.SCHEDULED, stage, State(state), 1)
    repo.runs[run_id] = summary(run_id, stage, state)
    return queue, repo, run_id


def test_a_dead_transform_goes_back_to_transform():
    queue, repo, run_id = setup("transform", "dead")
    reparse(queue, repo, run_id)
    assert (queue.runs[run_id].run.stage, queue.runs[run_id].run.state) == ("transform", State.READY)


def test_a_dead_load_is_reparsed_from_transform_too():
    queue, repo, run_id = setup("load", "dead")
    reparse(queue, repo, run_id)
    assert (queue.runs[run_id].run.stage, queue.runs[run_id].run.state) == ("transform", State.READY)


@pytest.mark.parametrize("stage, state, why", [
    ("extract", "dead", "nothing saved"),
    ("done", "done", "only a dead run"),
    ("transform", "retry", "only a dead run"),
])
def test_other_runs_are_refused(stage, state, why):
    queue, repo, run_id = setup(stage, state)
    with pytest.raises(RunActionError, match=why):
        reparse(queue, repo, run_id)


def test_an_unknown_run_is_refused():
    with pytest.raises(RunActionError, match="no jobs run"):
        reparse(FakeQueue(), FakeJobsRepository([]), 99)
