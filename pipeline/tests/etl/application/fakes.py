"""In-memory stand-ins for the engine's ports, so the worker is tested without Postgres."""

from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta, timezone

from etl.domain.run import DONE, Mode, Run, State


class FakeClock:
    def __init__(self, start: datetime | None = None, step: timedelta = timedelta(seconds=1)):
        self.current = start or datetime(2026, 12, 26, 12, 30, tzinfo=timezone.utc)
        self.step = step

    def now(self) -> datetime:
        value = self.current
        self.current += self.step
        return value


@dataclass
class StoredRun:
    run: Run
    available_after: timedelta = timedelta(0)
    locked_by: str | None = None
    last_error: str | None = None
    stats: dict = field(default_factory=dict)
    stage_times: dict = field(default_factory=dict)


class FakeQueue:
    """Keeps runs in a dict. Claims only runs that are ready (or retry with no delay)."""

    def __init__(self):
        self.runs: dict[int, StoredRun] = {}
        self.notified: list[tuple[str, str]] = []
        self.requeue_calls = 0
        self._next_id = 1

    def enqueue(self, pipeline: str, subject_id: int, mode: Mode, stage: str,
                dedupe_key: str | None) -> int | None:
        if dedupe_key and any(getattr(s, "dedupe_key", None) == dedupe_key for s in self.runs.values()):
            return None
        run = Run(self._next_id, pipeline, subject_id, mode, stage, State.READY, 0)
        stored = StoredRun(run)
        stored.dedupe_key = dedupe_key  # type: ignore[attr-defined]
        self.runs[run.id] = stored
        self._next_id += 1
        self.notified.append((pipeline, stage))
        return run.id

    def claim(self, pipeline: str, stage: str, worker_id: str) -> Run | None:
        for stored in self.runs.values():
            run = stored.run
            if (run.pipeline, run.stage) == (pipeline, stage) and run.state in (State.READY, State.RETRY) \
                    and stored.available_after == timedelta(0):
                stored.run = replace(run, state=State.RUNNING)
                stored.locked_by = worker_id
                return stored.run
        return None

    def complete_stage(self, run_id: int, worker_id: str, next_stage: str, stats: dict,
                       started: datetime, finished: datetime) -> None:
        stored = self.runs[run_id]
        assert stored.locked_by == worker_id
        run = stored.run
        stored.stage_times[run.stage] = {"started": started, "finished": finished,
                                         "attempts": run.attempts + 1}
        stored.stats.update(stats)
        state = State.DONE if next_stage == DONE else State.READY
        stored.run = replace(run, stage=next_stage, state=state, attempts=0)
        stored.locked_by = None
        if next_stage != DONE:
            self.notified.append((run.pipeline, next_stage))

    def fail(self, run_id: int, worker_id: str, state: State, delay: timedelta, error: str) -> None:
        stored = self.runs[run_id]
        assert stored.locked_by == worker_id
        stored.run = replace(stored.run, state=state, attempts=stored.run.attempts + 1)
        stored.available_after = delay
        stored.last_error = error
        stored.locked_by = None

    def restart(self, run_id: int, stage: str) -> bool:
        stored = self.runs[run_id]
        if stored.run.state != State.DEAD:
            return False
        stored.run = replace(stored.run, stage=stage, state=State.READY, attempts=0)
        stored.available_after = timedelta(0)
        stored.last_error = None
        return True

    def requeue_stuck(self, older_than: timedelta) -> int:
        self.requeue_calls += 1
        return 0

    # Test helper: let time pass so retries become claimable.
    def make_all_available(self) -> None:
        for stored in self.runs.values():
            stored.available_after = timedelta(0)


class FakeWakeup:
    def __init__(self, stop_after_waits: int | None = None, on_wait=None):
        self.waits: list[float] = []
        self.on_wait = on_wait

    def wait(self, timeout: float) -> bool:
        self.waits.append(timeout)
        if self.on_wait:
            self.on_wait()
        return False


class FakeLog:
    def __init__(self):
        self.events: list[dict] = []

    def event(self, **fields) -> None:
        self.events.append(fields)
