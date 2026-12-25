"""What the engine needs from the outside world. Postgres implements these in
etl.infrastructure; the tests implement them in memory."""

from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Protocol

from etl.domain.run import Mode, Run, State

# A stage's work for one run. Returns numbers worth keeping (pages, jobs parsed), which
# are merged into the run's stats. Raises to fail; PermanentError means don't retry.
StageHandler = Callable[[Run], dict]


class RunQueue(Protocol):
    def enqueue(self, pipeline: str, subject_id: int, mode: Mode, stage: str,
                dedupe_key: str | None) -> int | None:
        """Adds a run at its first stage and wakes that stage's workers. Returns None when
        a run with the same dedupe key already exists."""

    def claim(self, pipeline: str, stage: str, worker_id: str) -> Run | None:
        """Takes the oldest run that's ready for this stage, or None. Two workers never get
        the same run."""

    def complete_stage(self, run_id: int, worker_id: str, next_stage: str, stats: dict,
                       started: datetime, finished: datetime) -> None:
        """Moves the run to next_stage (or DONE) and wakes that stage's workers. Raises if
        the worker no longer holds the run."""

    def fail(self, run_id: int, worker_id: str, state: State, delay: timedelta, error: str) -> None:
        """Marks the run RETRY (claimable after delay) or DEAD. Raises if the worker no longer
        holds the run."""

    def restart(self, run_id: int, stage: str) -> bool:
        """Sends a dead run back to `stage`, ready, with its attempts reset (after a fix).
        Returns False if the run isn't dead."""

    def requeue_stuck(self, older_than: timedelta) -> int:
        """Runs left RUNNING longer than older_than (their worker died) count as a failure:
        RETRY, or DEAD when out of retries. Returns how many."""


class Wakeup(Protocol):
    def wait(self, timeout: float) -> bool:
        """Blocks until work may be waiting for this worker's stage, or the timeout. True if
        woken by a notification."""


class Clock(Protocol):
    def now(self) -> datetime: ...


class Log(Protocol):
    def event(self, **fields) -> None:
        """One structured line, such as a stage's outcome."""
