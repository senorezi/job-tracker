"""The Job Tracker's three stages, as handlers for the engine's workers.

extract   fetch every page of a company's list and save the responses as they came
transform parse the saved pages into jobs, and check the count against the source's own
load      compare with every job known for the company, and record what changed
"""

from etl.application.ports import Clock
from etl.domain.run import PermanentError, Run
from jobtracker.application.ports import FetchedPage, HttpClient, JobsRepository
from jobtracker.domain.days import eastern_day
from jobtracker.domain.hosts import check_url
from jobtracker.domain.models import CompanyStatus, JobPosting
from jobtracker.domain.snapshot import LooksBroken, compare
from jobtracker.domain.sources import SOURCES

MAX_PAGES = 50


class FetchError(Exception):
    """A page answered with something other than 200. Retryable: sites have bad minutes."""


class JobStages:
    def __init__(self, repo: JobsRepository, http: HttpClient, clock: Clock):
        self.repo = repo
        self.http = http
        self.clock = clock

    def extract(self, run: Run) -> dict:
        company = self.repo.company(run.subject_id)
        check_url(company.kind, company.url)
        source = SOURCES[company.kind]
        first = self._fetch(source, company, 1)
        total_pages = source.parse(first.body).total_pages
        if total_pages > MAX_PAGES:
            raise PermanentError(f"{company.name} reports {total_pages} pages; the limit is {MAX_PAGES}")
        pages = [first] + [self._fetch(source, company, n) for n in range(2, total_pages + 1)]
        self.repo.save_raw_pages(run.id, pages)
        return {"pages": len(pages), "bytes": sum(len(p.body.encode()) for p in pages)}

    def _fetch(self, source, company, number: int) -> FetchedPage:
        response = self.http.send(source.request(company, number))
        if response.status != 200:
            raise FetchError(f"page {number} answered HTTP {response.status}")
        return FetchedPage(number, response.status, response.body)

    def transform(self, run: Run) -> dict:
        company = self.repo.company(run.subject_id)
        pages = self.repo.raw_pages(run.id)
        if not pages:
            raise PermanentError(f"run {run.id} has no saved pages to parse")
        source = SOURCES[company.kind]
        parsed = [source.parse(page.body) for page in sorted(pages, key=lambda p: p.number)]
        reported = parsed[0].total_rows
        unique: dict[str, JobPosting] = {}
        for page in parsed:
            for posting in page.postings:
                unique.setdefault(posting.external_id, posting)
        if len(unique) != reported:
            raise PermanentError(
                f"parsed {len(unique)} of {reported} jobs {company.name} reports"
                " (the list may have changed while it was paged; tomorrow's run starts over)")
        self.repo.save_run_jobs(run.id, list(unique.values()))
        return {"parsed": len(unique), "reported": reported}

    def load(self, run: Run) -> dict:
        postings = self.repo.run_jobs(run.id)
        known = self.repo.known_jobs(run.subject_id)
        try:
            diff = compare(known, postings)
        except LooksBroken as error:
            self.repo.set_status(run.subject_id, CompanyStatus.BROKEN, str(error))
            raise
        self.repo.apply(run.subject_id, run.id, eastern_day(self.clock.now()), diff)
        open_count = len(postings)
        return {"added": len(diff.added), "removed": len(diff.removed), "reopened": len(diff.reopened),
                "changed": len(diff.changed), "open": open_count, "baseline": diff.baseline}

    def handlers(self) -> dict:
        return {"extract": self.extract, "transform": self.transform, "load": self.load}
