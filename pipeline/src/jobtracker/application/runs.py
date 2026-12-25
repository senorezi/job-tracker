"""Acting on a run after the fact."""

from etl.application.ports import RunQueue
from jobtracker.application.ports import JobsRepository


class RunActionError(Exception):
    pass


def reparse(queue: RunQueue, repo: JobsRepository, run_id: int) -> None:
    """Re-reads a dead run's saved pages, after a parser fix: the run goes back to transform,
    then load, without asking the site again."""
    run = repo.run(run_id)
    if run is None:
        raise RunActionError(f"no jobs run {run_id}")
    if run.state != "dead":
        raise RunActionError(f"run {run_id} is {run.state}; only a dead run can be re-parsed")
    if run.stage == "extract":
        raise RunActionError(f"run {run_id} died while fetching, so there's nothing saved to re-parse")
    if not queue.restart(run_id, "transform"):
        raise RunActionError(f"run {run_id} changed while this ran; look again")
