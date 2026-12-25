"""Running every waiting run through every stage in one process, for the command line on a
PC and for tests. On the server, each stage has its own long-running worker instead."""

from etl.application.ports import Clock, Log, RunQueue, StageHandler
from etl.application.worker import Worker
from etl.domain.run import Pipeline


class _NoWakeup:
    def wait(self, timeout: float) -> bool:
        return False


def drain(pipeline: Pipeline, queue: RunQueue, handlers: dict[str, StageHandler], clock: Clock, log: Log,
          worker_id: str) -> int:
    """Handles runs, stage by stage, until no stage has one ready. Returns how many stage runs
    were handled. A failed run waits for its retry; it isn't retried here."""
    workers = [Worker(pipeline, stage, handlers[stage], queue, _NoWakeup(), clock, log, worker_id)
               for stage in pipeline.stages]
    handled = 0
    progress = True
    while progress:
        progress = False
        for worker in workers:
            while worker.run_once():
                handled += 1
                progress = True
    return handled
