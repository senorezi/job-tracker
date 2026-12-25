from datetime import timedelta

import pytest

from etl.domain.run import (
    DONE,
    MAX_RETRIES,
    Mode,
    Pipeline,
    State,
    backoff,
    on_failure,
)

TOY = Pipeline("toy", stages=("extract", "transform", "load"), test_stops_after="transform")


def test_stages_run_in_order_then_done():
    assert TOY.first() == "extract"
    assert TOY.next_after("extract", Mode.SCHEDULED) == "transform"
    assert TOY.next_after("transform", Mode.SCHEDULED) == "load"
    assert TOY.next_after("load", Mode.SCHEDULED) == DONE


def test_a_test_run_stops_after_its_last_stage():
    assert TOY.next_after("extract", Mode.TEST) == "transform"
    assert TOY.next_after("transform", Mode.TEST) == DONE


def test_unknown_stage_is_an_error():
    with pytest.raises(ValueError):
        TOY.next_after("publish", Mode.SCHEDULED)


@pytest.mark.parametrize(
    "stages, stops_after",
    [
        ((), "x"),  # no stages
        (("a", "a"), "a"),  # repeated
        (("a", "b"), "c"),  # test stop isn't a stage
        (("a", "done"), "a"),  # "done" is reserved
    ],
)
def test_a_pipeline_must_be_well_formed(stages, stops_after):
    with pytest.raises(ValueError):
        Pipeline("bad", stages=stages, test_stops_after=stops_after)


def test_backoff_is_1_5_then_25_minutes():
    assert [backoff(n) for n in (1, 2, 3)] == [
        timedelta(minutes=1),
        timedelta(minutes=5),
        timedelta(minutes=25),
    ]


def test_three_retries_then_the_fourth_failure_is_dead():
    assert MAX_RETRIES == 3
    first = on_failure(attempts_so_far=0, retryable=True)
    assert (first.state, first.delay) == (State.RETRY, timedelta(minutes=1))
    third = on_failure(attempts_so_far=2, retryable=True)
    assert (third.state, third.delay) == (State.RETRY, timedelta(minutes=25))
    fourth = on_failure(attempts_so_far=3, retryable=True)
    assert fourth.state == State.DEAD
    assert fourth.delay == timedelta(0)


def test_an_error_not_worth_retrying_is_dead_at_once():
    assert on_failure(attempts_so_far=0, retryable=False).state == State.DEAD
