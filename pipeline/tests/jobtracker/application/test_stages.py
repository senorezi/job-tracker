import json
from datetime import date, datetime, timezone
from pathlib import Path

import pytest

from etl.domain.run import Mode, PermanentError, Run, State
from jobtracker.application.ports import FetchedPage, HttpResponse
from jobtracker.application.stages import FetchError, JobStages, MAX_PAGES
from jobtracker.domain.hosts import HostNotAllowed
from jobtracker.domain.models import Company, CompanyStatus, JobPosting, SourceKind
from jobtracker.domain.snapshot import KnownJob

from ...etl.application.fakes import FakeClock
from .fakes import FakeHttp, FakeJobsRepository

AIRBNB_DIR = Path(__file__).resolve().parents[2] / "fixtures" / "airbnb"
PAGE_1 = (AIRBNB_DIR / "2026-12-24-systems-engineer-page-1.json").read_text(encoding="utf-8")
PAGE_2 = (AIRBNB_DIR / "2026-12-24-systems-engineer-page-2.json").read_text(encoding="utf-8")
PAYLOAD = json.loads((AIRBNB_DIR / "2026-12-24-systems-engineer-payload.json").read_text(encoding="utf-8"))

AIRBNB = Company(1, "Airbnb", "https://careers.airbnb.com/positions/", SourceKind.FACETWP,
                 "https://careers.airbnb.com/positions/", PAYLOAD, CompanyStatus.ACTIVE)
# 2026-12-26 03:00 UTC is still 2026-12-25 in Eastern time.
LATE_EVENING = datetime(2026, 12, 26, 3, 0, tzinfo=timezone.utc)


def run(stage: str, mode: Mode = Mode.SCHEDULED, run_id: int = 10) -> Run:
    return Run(run_id, "jobs", AIRBNB.id, mode, stage, State.RUNNING, 0)


def make(http=None, companies=(AIRBNB,)):
    repo = FakeJobsRepository(list(companies))
    stages = JobStages(repo, http or FakeHttp({1: HttpResponse(200, PAGE_1), 2: HttpResponse(200, PAGE_2)}),
                       FakeClock(LATE_EVENING))
    return stages, repo


def test_extract_fetches_every_page_and_saves_them_together():
    http = FakeHttp({1: HttpResponse(200, PAGE_1), 2: HttpResponse(200, PAGE_2)})
    stages, repo = make(http)
    stats = stages.extract(run("extract"))
    assert [r.json["data"]["paged"] for r in http.sent] == [1, 2]
    assert [p.number for p in repo.raw[10]] == [1, 2]
    assert stats == {"pages": 2, "bytes": len(PAGE_1.encode()) + len(PAGE_2.encode())}


def test_a_failed_page_fails_extract_and_saves_nothing():
    stages, repo = make(FakeHttp({1: HttpResponse(200, PAGE_1), 2: HttpResponse(503, "busy")}))
    with pytest.raises(FetchError, match="page 2.*503"):
        stages.extract(run("extract"))
    assert 10 not in repo.raw, "no half snapshot"


def test_a_network_error_is_retryable():
    stages, _ = make(FakeHttp({1: TimeoutError("timed out")}))
    with pytest.raises(TimeoutError):
        stages.extract(run("extract"))


def test_too_many_pages_is_permanent():
    big = json.dumps({"template": "", "settings": {"pager": {"total_rows": 999, "total_pages": MAX_PAGES + 1}}})
    stages, _ = make(FakeHttp(default=HttpResponse(200, big)))
    with pytest.raises(PermanentError, match="pages"):
        stages.extract(run("extract"))


def test_a_url_that_isnt_allowed_is_never_requested():
    bad = Company(**{**AIRBNB.__dict__, "url": "https://10.0.0.1/positions/"})
    http = FakeHttp(default=HttpResponse(200, PAGE_1))
    stages, _ = make(http, companies=(bad,))
    with pytest.raises(HostNotAllowed):
        stages.extract(run("extract"))
    assert http.sent == []


def test_transform_parses_every_page_and_checks_the_count():
    stages, repo = make()
    repo.raw[10] = [FetchedPage(1, 200, PAGE_1), FetchedPage(2, 200, PAGE_2)]
    assert stages.transform(run("transform")) == {"parsed": 13, "reported": 13}
    assert len(repo.parsed[10]) == 13


def test_a_count_mismatch_fails_transform_permanently():
    stages, repo = make()
    repo.raw[10] = [FetchedPage(1, 200, PAGE_1)]  # page 2 missing: 10 parsed, 13 reported
    with pytest.raises(PermanentError, match="10 of 13"):
        stages.transform(run("transform"))
    assert 10 not in repo.parsed


def test_a_job_on_two_pages_is_counted_once():
    """The list can shift while it's paged: a job seen twice is one job, and then the count is short."""
    stages, repo = make()
    repo.raw[10] = [FetchedPage(1, 200, PAGE_1), FetchedPage(2, 200, PAGE_1)]
    with pytest.raises(PermanentError, match="10 of 13"):
        stages.transform(run("transform"))


def test_transform_with_no_saved_pages_is_permanent():
    stages, _ = make()
    with pytest.raises(PermanentError, match="no saved pages"):
        stages.transform(run("transform"))


def test_load_applies_the_comparison_on_the_eastern_day():
    stages, repo = make()
    repo.parsed[10] = [JobPosting("1", "A", None, None, None, "https://careers.airbnb.com/positions/1/")]
    stats = stages.load(run("load"))
    company_id, run_id, day, diff = repo.applied[0]
    assert (company_id, run_id, day) == (1, 10, date(2026, 12, 25))
    assert diff.baseline is True
    assert stats == {"added": 1, "removed": 0, "reopened": 0, "changed": 0, "open": 1, "baseline": True}


def test_load_marks_the_company_broken_when_its_list_is_suddenly_empty():
    stages, repo = make()
    open_job = JobPosting("1", "A", None, None, None, "https://careers.airbnb.com/positions/1/")
    repo.jobs[1] = {"1": KnownJob(open_job, True)}
    repo.parsed[10] = []
    with pytest.raises(PermanentError, match="0 jobs"):
        stages.load(run("load"))
    assert repo.companies[1].status == CompanyStatus.BROKEN
    assert repo.applied == [], "nothing removed"
