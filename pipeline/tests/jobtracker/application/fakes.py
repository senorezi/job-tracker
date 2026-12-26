"""In-memory stand-ins for the Job Tracker's ports."""

from dataclasses import replace
from datetime import date

from jobtracker.application.ports import FetchedPage, HttpResponse, RunSummary, WatchedCompany
from jobtracker.domain.models import Company, CompanyStatus, HttpRequest, JobPosting
from jobtracker.domain.snapshot import Diff, KnownJob


class FakeHttp:
    """Answers from a dict of (method, url, page) -> HttpResponse; records every request."""

    def __init__(self, answers: dict | None = None, default: HttpResponse | None = None):
        self.answers = answers or {}
        self.default = default
        self.sent: list[HttpRequest] = []

    def send(self, request: HttpRequest) -> HttpResponse:
        self.sent.append(request)
        page = (request.json or {}).get("data", {}).get("paged", 1) if request.json else 1
        answer = self.answers.get(page, self.default)
        if isinstance(answer, Exception):
            raise answer
        if answer is None:
            raise AssertionError(f"no answer for page {page}")
        return answer


class FakeJobsRepository:
    def __init__(self, companies: list[Company]):
        self.companies = {c.id: c for c in companies}
        self.raw: dict[int, list[FetchedPage]] = {}
        self.parsed: dict[int, list[JobPosting]] = {}
        self.jobs: dict[int, dict[str, KnownJob]] = {}
        self.applied: list[tuple[int, int, date, Diff]] = []
        self.passing_tests: set[int] = set()
        self.runs: dict[int, RunSummary] = {}
        self.runs_by_key: dict[str, RunSummary] = {}
        self.watched: list[WatchedCompany] = []

    def company(self, company_id: int) -> Company:
        return self.companies[company_id]

    def active_company_ids(self) -> list[int]:
        return [c.id for c in self.companies.values() if c.status == CompanyStatus.ACTIVE]

    def save_raw_pages(self, run_id: int, pages: list[FetchedPage]) -> None:
        self.raw[run_id] = list(pages)

    def raw_pages(self, run_id: int) -> list[FetchedPage]:
        return self.raw.get(run_id, [])

    def save_run_jobs(self, run_id: int, postings: list[JobPosting]) -> None:
        self.parsed[run_id] = list(postings)

    def run_jobs(self, run_id: int) -> list[JobPosting]:
        return self.parsed.get(run_id, [])

    def known_jobs(self, company_id: int) -> dict[str, KnownJob]:
        return dict(self.jobs.get(company_id, {}))

    def apply(self, company_id: int, run_id: int, day: date, diff: Diff) -> None:
        self.applied.append((company_id, run_id, day, diff))
        jobs = self.jobs.setdefault(company_id, {})
        for p in [*diff.added, *diff.reopened, *(c.posting for c in diff.changed)]:
            jobs[p.external_id] = KnownJob(p, True)
        for job_id in diff.removed:
            jobs[job_id] = KnownJob(jobs[job_id].posting, False)

    def set_status(self, company_id: int, status: CompanyStatus, reason: str | None = None) -> None:
        self.companies[company_id] = replace(self.companies[company_id], status=status)
        self.last_reason = reason

    def run(self, run_id: int) -> RunSummary | None:
        return self.runs.get(run_id)

    def run_for_key(self, dedupe_key: str) -> RunSummary | None:
        return self.runs_by_key.get(dedupe_key)

    def watched_companies(self) -> list[WatchedCompany]:
        return self.watched

    def has_passing_test(self, company_id: int) -> bool:
        return company_id in self.passing_tests

