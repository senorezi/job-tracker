from datetime import date, datetime, timezone

from jobtracker.application.health import day_problems
from jobtracker.application.ports import RunSummary, WatchedCompany
from jobtracker.domain.models import CompanyStatus

from .fakes import FakeJobsRepository

DAY = date(2026, 12, 27)
DAYS_AGO = datetime(2026, 12, 20, 15, tzinfo=timezone.utc)


def repo_with(*watched, runs=None):
    repo = FakeJobsRepository([])
    repo.watched = list(watched)
    repo.runs_by_key = runs or {}
    return repo


def airbnb(status=CompanyStatus.ACTIVE, reason=None, activated_at=DAYS_AGO):
    return WatchedCompany(1, "Airbnb", status, reason, activated_at)


def run(stage, state, error=None):
    return {"jobs:1:2026-12-27": RunSummary(7, "scheduled", stage, state, 1, error, {})}


def test_a_finished_run_is_no_problem():
    assert day_problems(repo_with(airbnb(), runs=run("done", "done")), DAY) == []


def test_no_companies_is_no_problem():
    assert day_problems(repo_with(), DAY) == []


def test_a_dead_run_is_reported_with_its_error():
    [problem] = day_problems(repo_with(airbnb(), runs=run("transform", "dead", "ParseError: x")), DAY)
    assert problem == "Airbnb's run 7 is dead at transform: ParseError: x"


def test_a_run_still_waiting_is_reported():
    [problem] = day_problems(repo_with(airbnb(), runs=run("extract", "ready")), DAY)
    assert problem == "Airbnb's run 7 is ready at extract"


def test_a_company_that_was_never_scheduled_is_reported():
    [problem] = day_problems(repo_with(airbnb()), DAY)
    assert problem.startswith("Airbnb has no run for 2026-12-27")


def test_yesterdays_run_doesnt_count_for_today():
    assert len(day_problems(repo_with(airbnb(), runs=run("done", "done")), date(2026, 12, 28))) == 1


def test_a_company_activated_that_day_may_start_the_next_morning():
    # 02:00 UTC on Dec 28 is still Dec 27 in New York.
    today = airbnb(activated_at=datetime(2026, 12, 28, 2, tzinfo=timezone.utc))
    assert day_problems(repo_with(today), DAY) == []
    assert len(day_problems(repo_with(today), date(2026, 12, 28))) == 1


def test_a_broken_company_is_reported_even_without_a_run():
    [problem] = day_problems(repo_with(airbnb(CompanyStatus.BROKEN, "0 jobs where 194 were open")), DAY)
    assert problem == "Airbnb is broken: 0 jobs where 194 were open"
