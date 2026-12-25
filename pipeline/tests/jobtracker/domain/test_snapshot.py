import pytest

from jobtracker.domain.models import JobPosting
from jobtracker.domain.snapshot import KnownJob, LooksBroken, compare


def posting(n: int, title: str | None = None, location: str = "United States") -> JobPosting:
    return JobPosting(external_id=str(n), title=title or f"Job {n}", team="Engineering",
                      workplace="Live and Work Anywhere", location=location,
                      url=f"https://careers.example.com/positions/{n}/")


def known(n: int, open_: bool = True, **changes) -> KnownJob:
    p = posting(n)
    fields = {**p.__dict__, **changes}
    return KnownJob(posting=JobPosting(**fields), open=open_)


def test_the_first_run_is_a_baseline():
    diff = compare({}, [posting(1), posting(2)])
    assert diff.baseline is True
    assert [p.external_id for p in diff.added] == ["1", "2"]
    assert diff.removed == [] and diff.reopened == [] and diff.changed == []


def test_added_removed_and_unchanged():
    diff = compare({"1": known(1), "2": known(2)}, [posting(2), posting(3)])
    assert diff.baseline is False
    assert [p.external_id for p in diff.added] == ["3"]
    assert diff.removed == ["1"]
    assert diff.unchanged == ["2"]


def test_a_removed_job_that_comes_back_is_reopened_not_added():
    diff = compare({"1": known(1, open_=False), "2": known(2)}, [posting(1), posting(2)])
    assert diff.added == []
    assert [p.external_id for p in diff.reopened] == ["1"]


def test_a_job_already_removed_isnt_removed_again():
    diff = compare({"1": known(1, open_=False), "2": known(2)}, [posting(2)])
    assert diff.removed == []


def test_changed_fields_are_listed():
    diff = compare({"1": known(1)}, [posting(1, title="Senior Job 1", location="Canada")])
    assert len(diff.changed) == 1
    change = diff.changed[0]
    assert change.posting.title == "Senior Job 1"
    assert change.fields == {"title": ("Job 1", "Senior Job 1"), "location": ("United States", "Canada")}


def test_no_jobs_where_there_were_some_looks_broken_and_removes_nothing():
    with pytest.raises(LooksBroken, match="0 jobs"):
        compare({"1": known(1), "2": known(2)}, [])


def test_no_jobs_when_none_were_open_is_fine():
    diff = compare({"1": known(1, open_=False)}, [])
    assert diff.removed == [] and diff.added == []


def test_duplicate_ids_in_one_run_are_refused():
    with pytest.raises(ValueError, match="twice"):
        compare({}, [posting(1), posting(1)])
