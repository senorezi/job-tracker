"""Did this morning's collecting work? The daily check that reports what a person must look at."""

from datetime import date

from etl.application.schedule import daily_key
from jobtracker.application.ports import JobsRepository
from jobtracker.domain.days import eastern_day
from jobtracker.domain.models import CompanyStatus
from jobtracker.domain.pipeline import JOBS


def day_problems(repo: JobsRepository, day: date) -> list[str]:
    """One line per company whose run for `day` didn't finish. Empty: all is well.

    A broken company isn't scheduled any more, so it's reported every day until it's fixed
    or paused. A company activated on `day` may have missed that morning's schedule, so a
    missing run isn't a problem until the next day."""
    problems = []
    for company in repo.watched_companies():
        if company.status == CompanyStatus.BROKEN:
            problems.append(f"{company.name} is broken: {company.status_reason or 'no reason recorded'}")
            continue
        run = repo.run_for_key(daily_key(JOBS, company.id, day))
        if run is None:
            if company.activated_at is None or eastern_day(company.activated_at) < day:
                problems.append(f"{company.name} has no run for {day}: was `pipeline schedule jobs` run?")
        elif run.state != "done":
            error = f": {run.last_error}" if run.last_error else ""
            problems.append(f"{company.name}'s run {run.id} is {run.state} at {run.stage}{error}")
    return problems
