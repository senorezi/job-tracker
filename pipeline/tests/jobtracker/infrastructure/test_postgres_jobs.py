from datetime import date

import pytest

from etl.domain.run import Mode, State
from etl.infrastructure.postgres_queue import PostgresRunQueue
from jobtracker.application.ports import FetchedPage
from jobtracker.domain.models import CompanyStatus, JobPosting, SourceKind
from jobtracker.domain.snapshot import compare
from jobtracker.infrastructure.postgres_jobs import NoSuchCompany, PostgresJobsRepository

PAYLOAD = {"action": "facetwp_refresh", "data": {"paged": 1}}
DEC_24, DEC_25 = date(2026, 12, 24), date(2026, 12, 25)


def posting(n, title=None, location="United States"):
    return JobPosting(str(n), title or f"Job {n}", "Engineering", "Live and Work Anywhere", location,
                      f"https://careers.airbnb.com/positions/{n}/")


@pytest.fixture
def repo(connect):
    return PostgresJobsRepository(connect())


@pytest.fixture
def airbnb(repo):
    return repo.add_company("Airbnb", "https://careers.airbnb.com/positions/", SourceKind.FACETWP,
                            "https://careers.airbnb.com/positions/", PAYLOAD)


def new_run(connect, company_id, mode=Mode.SCHEDULED):
    return PostgresRunQueue(connect()).enqueue("jobs", company_id, mode, "extract", None)


def test_a_company_is_stored_as_a_draft(repo, airbnb):
    company = repo.company(airbnb)
    assert (company.name, company.kind, company.payload, company.status) == (
        "Airbnb", SourceKind.FACETWP, PAYLOAD, CompanyStatus.DRAFT)
    assert repo.active_company_ids() == []
    repo.set_status(airbnb, CompanyStatus.ACTIVE)
    assert repo.active_company_ids() == [airbnb]
    with pytest.raises(NoSuchCompany):
        repo.company(999)


def test_raw_pages_are_replaced_whole(repo, airbnb, connect):
    run_id = new_run(connect, airbnb)
    repo.save_raw_pages(run_id, [FetchedPage(1, 200, "a"), FetchedPage(2, 200, "b")])
    repo.save_raw_pages(run_id, [FetchedPage(1, 200, "c")])
    assert repo.raw_pages(run_id) == [FetchedPage(1, 200, "c")]
    sha, size = connect().execute("SELECT sha256, bytes FROM jobs.raw_responses WHERE run_id = %s",
                                  (run_id,)).fetchone()
    assert size == 1 and len(sha) == 64


def test_run_jobs_are_replaced_whole(repo, airbnb, connect):
    run_id = new_run(connect, airbnb)
    repo.save_run_jobs(run_id, [posting(1), posting(2)])
    repo.save_run_jobs(run_id, [posting(3)])
    assert repo.run_jobs(run_id) == [posting(3)]


def test_applying_two_days_records_jobs_and_events(repo, airbnb, connect):
    run_1, run_2 = new_run(connect, airbnb), new_run(connect, airbnb)
    repo.apply(airbnb, run_1, DEC_24, compare(repo.known_jobs(airbnb), [posting(1), posting(2), posting(3)]))
    day_2 = [posting(2, title="Senior Job 2"), posting(3), posting(4)]
    repo.apply(airbnb, run_2, DEC_25, compare(repo.known_jobs(airbnb), day_2))

    rows = connect().execute(
        "SELECT external_id, title, first_seen, last_seen, removed_on, baseline FROM jobs.jobs ORDER BY external_id"
    ).fetchall()
    assert rows == [
        ("1", "Job 1", DEC_24, DEC_24, DEC_25, True),
        ("2", "Senior Job 2", DEC_24, DEC_25, None, True),
        ("3", "Job 3", DEC_24, DEC_25, None, True),
        ("4", "Job 4", DEC_25, DEC_25, None, False),
    ]
    events = connect().execute(
        "SELECT j.external_id, e.day, e.kind, e.baseline, e.details FROM jobs.job_events e"
        " JOIN jobs.jobs j ON j.id = e.job_id WHERE e.day = %s ORDER BY e.kind, j.external_id", (DEC_25,)
    ).fetchall()
    assert events == [
        ("4", DEC_25, "added", False, None),
        ("2", DEC_25, "changed", False, {"title": ["Job 2", "Senior Job 2"]}),
        ("1", DEC_25, "removed", False, None),
    ]
    assert connect().execute("SELECT count(*) FROM jobs.job_events WHERE baseline").fetchone()[0] == 3


def test_a_job_that_comes_back_is_reopened(repo, airbnb, connect):
    runs = [new_run(connect, airbnb) for _ in range(3)]
    repo.apply(airbnb, runs[0], DEC_24, compare({}, [posting(1), posting(2)]))
    repo.apply(airbnb, runs[1], DEC_25, compare(repo.known_jobs(airbnb), [posting(2)]))
    repo.apply(airbnb, runs[2], date(2026, 12, 26), compare(repo.known_jobs(airbnb), [posting(1), posting(2)]))
    first_seen, removed_on = connect().execute(
        "SELECT first_seen, removed_on FROM jobs.jobs WHERE external_id = '1'").fetchone()
    assert (first_seen, removed_on) == (DEC_24, None)
    kinds = [r[0] for r in connect().execute(
        "SELECT kind FROM jobs.job_events e JOIN jobs.jobs j ON j.id = e.job_id"
        " WHERE j.external_id = '1' ORDER BY e.id")]
    assert kinds == ["added", "removed", "reopened"]


def test_search_text_is_the_title_without_case_or_accents(repo, airbnb, connect):
    run_id = new_run(connect, airbnb)
    job = JobPosting("9", "Ingénieur Systèmes", "Ingeniería", "Hybrid", "Montréal, Canada",
                     "https://careers.airbnb.com/positions/9/")
    repo.apply(airbnb, run_id, DEC_24, compare({}, [job]))
    text = connect().execute("SELECT search_text FROM jobs.jobs").fetchone()[0]
    assert text == "ingenieur systemes", "titles only: team, workplace and location aren't searched"


def test_a_passing_test_must_be_newer_than_the_last_settings_change(repo, airbnb, connect):
    assert repo.has_passing_test(airbnb) is False
    queue = PostgresRunQueue(connect())
    run_id = new_run(connect, airbnb, Mode.TEST)
    queue.claim("jobs", "extract", "w")
    connect().execute("UPDATE etl.runs SET stage = 'done', state = 'done', locked_by = NULL, locked_at = NULL,"
                      " finished_at = now() WHERE id = %s", (run_id,))
    assert repo.has_passing_test(airbnb) is True
    connect().execute("UPDATE jobs.companies SET updated_at = now() + interval '1 minute' WHERE id = %s", (airbnb,))
    assert repo.has_passing_test(airbnb) is False, "settings changed after the test"
    assert repo.run(run_id).state == State.DONE


def test_retention_deletes_only_old_pages_and_parsed_jobs(repo, airbnb, connect):
    old, new = new_run(connect, airbnb), new_run(connect, airbnb)
    for run_id in (old, new):
        repo.save_raw_pages(run_id, [FetchedPage(1, 200, "x")])
        repo.save_run_jobs(run_id, [posting(1)])
    connect().execute("UPDATE jobs.raw_responses SET fetched_at = now() - interval '91 days' WHERE run_id = %s", (old,))
    connect().execute("UPDATE etl.runs SET created_at = now() - interval '91 days' WHERE id = %s", (old,))
    assert repo.delete_older_than(90) == (1, 1)
    assert repo.raw_pages(old) == [] and repo.raw_pages(new) != []
    assert repo.run_jobs(new) == [posting(1)]


def test_the_daily_check_reads_active_and_broken_companies_and_a_run_by_its_key(repo, airbnb, connect):
    assert repo.watched_companies() == []  # a draft isn't watched
    repo.set_status(airbnb, CompanyStatus.ACTIVE)
    [watched] = repo.watched_companies()
    assert (watched.id, watched.name, watched.status) == (airbnb, "Airbnb", CompanyStatus.ACTIVE)
    assert watched.activated_at is not None
    repo.set_status(airbnb, CompanyStatus.BROKEN, "0 jobs")
    assert [(w.status, w.status_reason) for w in repo.watched_companies()] == [(CompanyStatus.BROKEN, "0 jobs")]
    repo.set_status(airbnb, CompanyStatus.PAUSED)
    assert repo.watched_companies() == []

    key = f"jobs:{airbnb}:2026-12-25"
    assert repo.run_for_key(key) is None
    run_id = PostgresRunQueue(connect()).enqueue("jobs", airbnb, Mode.SCHEDULED, "extract", key)
    assert (repo.run_for_key(key).id, repo.run_for_key(key).state) == (run_id, "ready")
