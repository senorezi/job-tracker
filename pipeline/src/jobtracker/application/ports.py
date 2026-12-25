"""What the Job Tracker's stages need from the outside world."""

from dataclasses import dataclass
from datetime import date
from typing import Any, Protocol

from jobtracker.domain.models import Company, CompanyStatus, HttpRequest, JobPosting
from jobtracker.domain.snapshot import Diff, KnownJob


@dataclass(frozen=True)
class HttpResponse:
    status: int
    body: str


@dataclass(frozen=True)
class FetchedPage:
    number: int
    http_status: int
    body: str


@dataclass(frozen=True)
class RunSummary:
    id: int
    mode: str
    stage: str
    state: str
    attempts: int
    last_error: str | None
    stats: dict[str, Any]


class HttpClient(Protocol):
    def send(self, request: HttpRequest) -> HttpResponse:
        """Raises on network errors and timeouts (retryable). Never follows a redirect."""


class JobsRepository(Protocol):
    def company(self, company_id: int) -> Company: ...

    def active_company_ids(self) -> list[int]: ...

    def save_raw_pages(self, run_id: int, pages: list[FetchedPage]) -> None:
        """Replaces the run's saved pages, all in one transaction."""

    def raw_pages(self, run_id: int) -> list[FetchedPage]: ...

    def save_run_jobs(self, run_id: int, postings: list[JobPosting]) -> None:
        """Replaces what the run parsed."""

    def run_jobs(self, run_id: int) -> list[JobPosting]: ...

    def known_jobs(self, company_id: int) -> dict[str, KnownJob]:
        """Every job ever seen for the company, open or removed, by external id."""

    def apply(self, company_id: int, run_id: int, day: date, diff: Diff) -> None:
        """Writes a run's comparison to the jobs and their events, in one transaction."""

    def set_status(self, company_id: int, status: CompanyStatus, reason: str | None = None) -> None: ...

    def run(self, run_id: int) -> RunSummary | None: ...

    def has_passing_test(self, company_id: int) -> bool:
        """Whether a test run of the company finished since it was last changed."""
