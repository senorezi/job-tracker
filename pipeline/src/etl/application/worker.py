"""The worker loop: one process per stage, one run at a time.

A worker claims a run that's ready for its stage, hands it to the stage's handler, then
moves it on (waking the next stage) or records the failure. When there's nothing to do
it waits for a notification, and checks anyway every poll_seconds in case one was lost.
"""

from collections.abc import Callable
from datetime import timedelta

from etl.application.ports import Clock, Log, RunQueue, StageHandler, Wakeup
from etl.domain.run import Pipeline, PermanentError, on_failure

STUCK_AFTER = timedelta(minutes=15)
WAIT_SLICE_SECONDS = 5.0  # a stop request is noticed within this long
MAX_ERROR_LENGTH = 2000


class Worker:
    def __init__(self, pipeline: Pipeline, stage: str, handler: StageHandler, queue: RunQueue,
                 wakeup: Wakeup, clock: Clock, log: Log, worker_id: str, poll_seconds: float = 60.0):
        if stage not in pipeline.stages:
            raise ValueError(f"{stage!r} isn't a stage of {pipeline.name}")
        self.pipeline = pipeline
        self.stage = stage
        self.handler = handler
        self.queue = queue
        self.wakeup = wakeup
        self.clock = clock
        self.log = log
        self.worker_id = worker_id
        self.poll_seconds = poll_seconds

    def run_once(self) -> bool:
        """Handles one run if one is ready. Returns whether there was one."""
        run = self.queue.claim(self.pipeline.name, self.stage, self.worker_id)
        if run is None:
            return False
        started = self.clock.now()
        base = {"pipeline": run.pipeline, "run_id": run.id, "stage": self.stage, "attempt": run.attempts + 1}
        try:
            stats = self.handler(run) or {}
        except Exception as error:  # noqa: BLE001 - every failure is recorded on the run
            decision = on_failure(run.attempts, retryable=not isinstance(error, PermanentError))
            message = f"{type(error).__name__}: {error}"[:MAX_ERROR_LENGTH]
            self.queue.fail(run.id, self.worker_id, decision.state, decision.delay, message)
            self.log.event(**base, outcome=decision.state.value, duration_ms=self._ms(started),
                           error=message)
            return True
        next_stage = self.pipeline.next_after(self.stage, run.mode)
        finished = self.clock.now()
        self.queue.complete_stage(run.id, self.worker_id, next_stage, stats, started, finished)
        self.log.event(**base, outcome="ok", duration_ms=int((finished - started).total_seconds() * 1000),
                       next_stage=next_stage)
        return True

    def run_forever(self, should_stop: Callable[[], bool]) -> None:
        """Works until should_stop() is true. A stop request (SIGTERM) lets the current run
        finish; no new run is claimed after it."""
        while not should_stop():
            if self.run_once():
                continue
            requeued = self.queue.requeue_stuck(STUCK_AFTER)
            if requeued:
                self.log.event(pipeline=self.pipeline.name, stage=self.stage, outcome="requeued_stuck",
                               runs=requeued)
                continue
            self._wait(should_stop)

    def _wait(self, should_stop: Callable[[], bool]) -> None:
        remaining = self.poll_seconds
        while remaining > 0 and not should_stop():
            if self.wakeup.wait(min(WAIT_SLICE_SECONDS, remaining)):
                return
            remaining -= WAIT_SLICE_SECONDS

    def _ms(self, started) -> int:
        return int((self.clock.now() - started).total_seconds() * 1000)
