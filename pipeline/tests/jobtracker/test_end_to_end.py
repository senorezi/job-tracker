"""Two days of Airbnb, end to end on Postgres: schedule, then extract, transform and load with
the real stages, the real repository and the real HTTP client, serving the saved responses of
2026-12-24 through httpx's mock transport."""

import json
import re
import socket
from datetime import date, datetime, timezone
from pathlib import Path

import httpx

from etl.application.drain import drain
from etl.infrastructure.postgres_queue import PostgresRunQueue
from jobtracker.application.companies import activate, request_company_test, schedule_jobs
from jobtracker.application.stages import JobStages
from jobtracker.domain.models import CompanyStatus, SourceKind
from jobtracker.domain.pipeline import JOBS
from jobtracker.infrastructure.http_client import HttpxClient
from jobtracker.infrastructure.postgres_jobs import PostgresJobsRepository

from ..etl.application.fakes import FakeClock, FakeLog

AIRBNB = Path(__file__).resolve().parents[1] / "fixtures" / "airbnb"
PAGES = {n: (AIRBNB / f"2026-12-24-systems-engineer-page-{n}.json").read_text(encoding="utf-8") for n in (1, 2)}
PAYLOAD = json.loads((AIRBNB / "2026-12-24-systems-engineer-payload.json").read_text(encoding="utf-8"))
URL = "https://careers.airbnb.com/positions/"


def without_job(page: str, job_id: str, total: int) -> str:
    """The same page with one job taken down, and the total adjusted."""
    data = json.loads(page)
    data["template"] = re.sub(r'<li class="inner-grid(?:(?!</li>).)*?/positions/' + job_id + r'/.*?</li>', "",
                              data["template"], flags=re.S)
    data["settings"]["pager"]["total_rows"] = total
    return json.dumps(data)


def site(pages: dict[int, str]):
    def handler(request: httpx.Request) -> httpx.Response:
        page = json.loads(request.content)["data"]["paged"]
        return httpx.Response(200, text=pages[page])
    return HttpxClient(transport=httpx.MockTransport(handler), sleep=lambda s: None,
                       resolver=lambda h, p, **k: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", p))])


def run_day(connect, pages, moment):
    conn = connect()
    stages = JobStages(PostgresJobsRepository(conn), site(pages), FakeClock(moment))
    return drain(JOBS, PostgresRunQueue(conn), stages.handlers(), FakeClock(moment), FakeLog(), "test")


def test_test_then_activate_then_two_days(connect):
    repo = PostgresJobsRepository(connect())
    queue = PostgresRunQueue(connect())
    airbnb = repo.add_company("Airbnb", URL, SourceKind.FACETWP, URL, PAYLOAD)

    # A test run is a dry run: extract and transform only, nothing in jobs.
    test_run = request_company_test(queue, repo, airbnb)
    assert run_day(connect, PAGES, datetime(2026, 12, 24, 20, tzinfo=timezone.utc)) == 2
    assert repo.run(test_run).state == "done"
    assert repo.run(test_run).stats == {"pages": 2, "bytes": repo.run(test_run).stats["bytes"],
                                        "parsed": 13, "reported": 13}
    assert len(repo.run_jobs(test_run)) == 13
    assert repo.known_jobs(airbnb) == {}

    activate(repo, airbnb)
    assert repo.company(airbnb).status == CompanyStatus.ACTIVE

    # Day 1: the baseline.
    assert schedule_jobs(queue, repo, date(2026, 12, 25)) == 1
    run_day(connect, PAGES, datetime(2026, 12, 25, 12, 30, tzinfo=timezone.utc))
    jobs = repo.known_jobs(airbnb)
    assert len(jobs) == 13 and all(job.open for job in jobs.values())
    day_1 = connect().execute("SELECT stats FROM etl.runs WHERE mode = 'scheduled'").fetchone()[0]
    assert (day_1["added"], day_1["baseline"], day_1["open"]) == (13, True, 13)

    # Day 2: one job taken down.
    day_2_pages = {1: without_job(PAGES[1], "8262769", 12), 2: without_job(PAGES[2], "none", 12)}
    assert schedule_jobs(queue, repo, date(2026, 12, 26)) == 1
    run_day(connect, day_2_pages, datetime(2026, 12, 26, 12, 30, tzinfo=timezone.utc))
    assert repo.known_jobs(airbnb)["8262769"].open is False
    removed = connect().execute(
        "SELECT j.title, e.day FROM jobs.job_events e JOIN jobs.jobs j ON j.id = e.job_id WHERE e.kind = 'removed'"
    ).fetchall()
    assert removed == [("Staff Software Engineer, iOS Platform", date(2026, 12, 26))]
    states = [r[0] for r in connect().execute("SELECT state FROM etl.runs ORDER BY id")]
    assert states == ["done", "done", "done"]
