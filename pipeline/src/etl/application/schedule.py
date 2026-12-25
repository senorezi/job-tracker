"""Starting runs: one scheduled run per subject per day, and test runs on request."""

from collections.abc import Iterable
from datetime import date

from etl.application.ports import RunQueue
from etl.domain.run import Mode, Pipeline


def daily_key(pipeline: Pipeline, subject_id: int, day: date) -> str:
    return f"{pipeline.name}:{subject_id}:{day.isoformat()}"


def schedule_daily(queue: RunQueue, pipeline: Pipeline, subject_ids: Iterable[int], day: date) -> int:
    """Enqueues today's run for each subject. Safe to repeat: a subject that already has
    today's run is skipped. Returns how many runs were added."""
    added = 0
    for subject_id in subject_ids:
        if queue.enqueue(pipeline.name, subject_id, Mode.SCHEDULED, pipeline.first(),
                         daily_key(pipeline, subject_id, day)) is not None:
            added += 1
    return added


def request_test(queue: RunQueue, pipeline: Pipeline, subject_id: int) -> int:
    """A dry run through the real workers. Never deduplicated: each test is its own run."""
    run_id = queue.enqueue(pipeline.name, subject_id, Mode.TEST, pipeline.first(), None)
    assert run_id is not None
    return run_id
