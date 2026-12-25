"""Adding, testing and activating companies, and scheduling the day's runs."""

from datetime import date
from typing import Any

from etl.application.ports import RunQueue
from etl.application.schedule import request_test, schedule_daily
from jobtracker.application.ports import JobsRepository
from jobtracker.domain.hosts import check_url
from jobtracker.domain.models import Company, CompanyStatus, SourceKind
from jobtracker.domain.pipeline import JOBS
from jobtracker.domain.sources import SOURCES


class CompanyInputError(Exception):
    pass


def check_new_company(kind: SourceKind, url: str, payload: dict[str, Any] | None) -> None:
    """Refuses a company the workers couldn't or shouldn't fetch, before it's stored."""
    check_url(kind, url)
    if kind == SourceKind.FACETWP:
        if payload is None:
            raise CompanyInputError("a FacetWP company needs the request payload")
        probe = Company(0, "new", url, kind, url, payload, CompanyStatus.DRAFT)
        try:
            SOURCES[kind].request(probe, 1)
        except Exception as error:
            raise CompanyInputError(f"the payload isn't usable: {error}") from error
    elif payload is not None:
        raise CompanyInputError(f"a {kind} company has no payload")


def schedule_jobs(queue: RunQueue, repo: JobsRepository, day: date) -> int:
    return schedule_daily(queue, JOBS, repo.active_company_ids(), day)


def request_company_test(queue: RunQueue, repo: JobsRepository, company_id: int) -> int:
    repo.company(company_id)  # raises if there's no such company
    return request_test(queue, JOBS, company_id)


def activate(repo: JobsRepository, company_id: int) -> None:
    if not repo.has_passing_test(company_id):
        raise CompanyInputError("run a test first: activating needs a test that finished since the last change")
    repo.set_status(company_id, CompanyStatus.ACTIVE)


def pause(repo: JobsRepository, company_id: int) -> None:
    repo.set_status(company_id, CompanyStatus.PAUSED)
