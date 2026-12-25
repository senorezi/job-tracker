"""A run's lifecycle: which stage comes next, and what a failure turns into.

Pure rules, no I/O. A run moves through a pipeline's stages in order, one stage at a
time, then reaches DONE. A stage that fails is retried with growing delays; after
MAX_RETRIES retries it's dead (the dead letter) and waits for a person.
"""

from dataclasses import dataclass
from datetime import timedelta
from enum import StrEnum

DONE = "done"

MAX_RETRIES = 3
_BACKOFF = (timedelta(minutes=1), timedelta(minutes=5), timedelta(minutes=25))


class State(StrEnum):
    READY = "ready"
    RUNNING = "running"
    RETRY = "retry"
    DEAD = "dead"
    DONE = "done"


class Mode(StrEnum):
    SCHEDULED = "scheduled"
    TEST = "test"  # a dry run: stops before the stage that changes what people see


class PermanentError(Exception):
    """A stage failure that retrying won't fix (a page that parses to garbage)."""


@dataclass(frozen=True)
class Pipeline:
    name: str
    stages: tuple[str, ...]
    test_stops_after: str

    def __post_init__(self):
        if not self.stages:
            raise ValueError("a pipeline needs at least one stage")
        if len(set(self.stages)) != len(self.stages):
            raise ValueError(f"repeated stage in {self.stages}")
        if DONE in self.stages:
            raise ValueError(f"{DONE!r} is reserved for finished runs")
        if self.test_stops_after not in self.stages:
            raise ValueError(f"test_stops_after {self.test_stops_after!r} isn't a stage")

    def first(self) -> str:
        return self.stages[0]

    def next_after(self, stage: str, mode: Mode) -> str:
        if stage not in self.stages:
            raise ValueError(f"{stage!r} isn't a stage of {self.name}")
        if mode == Mode.TEST and stage == self.test_stops_after:
            return DONE
        index = self.stages.index(stage)
        return self.stages[index + 1] if index + 1 < len(self.stages) else DONE


@dataclass(frozen=True)
class Run:
    id: int
    pipeline: str
    subject_id: int
    mode: Mode
    stage: str
    state: State
    attempts: int  # failures so far in the current stage


@dataclass(frozen=True)
class FailureDecision:
    state: State  # RETRY or DEAD
    delay: timedelta  # until the retry may be claimed


def backoff(retry: int) -> timedelta:
    """The wait before retry number `retry` (1-based)."""
    return _BACKOFF[retry - 1]


def on_failure(attempts_so_far: int, retryable: bool) -> FailureDecision:
    failures = attempts_so_far + 1
    if not retryable or failures > MAX_RETRIES:
        return FailureDecision(State.DEAD, timedelta(0))
    return FailureDecision(State.RETRY, backoff(failures))
