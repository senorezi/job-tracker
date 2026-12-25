from datetime import date

import pytest

from etl.domain.run import Mode
from jobtracker.application.companies import (
    CompanyInputError,
    activate,
    check_new_company,
    request_company_test,
    schedule_jobs,
)
from jobtracker.domain.hosts import HostNotAllowed
from jobtracker.domain.models import Company, CompanyStatus, SourceKind

from ...etl.application.fakes import FakeQueue
from .fakes import FakeJobsRepository

FACETWP_PAYLOAD = {"action": "facetwp_refresh", "data": {"paged": 1}}


def company(id_, status=CompanyStatus.ACTIVE):
    return Company(id_, f"C{id_}", "https://careers.example.com/", SourceKind.FACETWP,
                   "https://careers.example.com/positions/", FACETWP_PAYLOAD, status)


def test_a_new_company_is_checked_before_it_is_stored():
    check_new_company(SourceKind.FACETWP, "https://careers.airbnb.com/positions/", FACETWP_PAYLOAD)
    check_new_company(SourceKind.GREENHOUSE, "https://boards-api.greenhouse.io/v1/boards/dropbox/jobs", None)
    with pytest.raises(HostNotAllowed):
        check_new_company(SourceKind.FACETWP, "http://careers.airbnb.com/", FACETWP_PAYLOAD)
    with pytest.raises(CompanyInputError, match="payload"):
        check_new_company(SourceKind.FACETWP, "https://careers.airbnb.com/positions/", None)
    with pytest.raises(CompanyInputError, match="payload"):
        check_new_company(SourceKind.GREENHOUSE, "https://boards-api.greenhouse.io/v1/boards/x/jobs", {"a": 1})


def test_schedule_adds_one_run_per_active_company_per_day():
    repo = FakeJobsRepository([company(1), company(2, CompanyStatus.PAUSED), company(3, CompanyStatus.BROKEN),
                               company(4, CompanyStatus.DRAFT), company(5)])
    queue = FakeQueue()
    assert schedule_jobs(queue, repo, date(2026, 12, 26)) == 2
    assert schedule_jobs(queue, repo, date(2026, 12, 26)) == 0
    assert sorted(s.run.subject_id for s in queue.runs.values()) == [1, 5]


def test_a_test_run_is_a_dry_run_for_any_status():
    repo = FakeJobsRepository([company(4, CompanyStatus.DRAFT)])
    queue = FakeQueue()
    run_id = request_company_test(queue, repo, 4)
    assert queue.runs[run_id].run.mode == Mode.TEST


def test_activating_needs_a_finished_test():
    repo = FakeJobsRepository([company(4, CompanyStatus.DRAFT)])
    with pytest.raises(CompanyInputError, match="test"):
        activate(repo, 4)
    repo.passing_tests.add(4)
    activate(repo, 4)
    assert repo.companies[4].status == CompanyStatus.ACTIVE
