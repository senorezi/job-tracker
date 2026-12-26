"""The `pipeline` command.

  pipeline migrate --database jobs        apply the database's missing migrations
  pipeline worker jobs extract            run one stage's worker until stopped (SIGTERM, Ctrl+C)
  pipeline drain jobs                     run every waiting run through every stage, here, then stop
  pipeline schedule jobs                  add today's run for every active company (safe to repeat)
  pipeline check jobs                     fail, and say why, if a company's run for today isn't done
  pipeline retention jobs [--days 90]     delete saved pages and parsed jobs older than that
  pipeline reparse RUN                    send a dead run back to transform, after a parser fix
  pipeline company list
  pipeline company add --name N --careers-url U --kind facetwp --url U [--payload FILE]
  pipeline company test ID [--here] [--wait SECONDS]
  pipeline company activate ID
  pipeline company pause ID
"""

import argparse
import json
import signal
import sys
import time
from pathlib import Path

import psycopg

from etl.application.drain import drain
from etl.infrastructure.clock import SystemClock
from etl.infrastructure.logs import JsonLog
from etl.infrastructure.migrate import MigrationError, migrate
from etl.infrastructure.postgres_queue import PostgresRunQueue
from jobtracker.application.companies import (
    CompanyInputError,
    activate,
    check_new_company,
    pause,
    request_company_test,
    schedule_jobs,
)
from jobtracker.application.health import day_problems
from jobtracker.application.runs import RunActionError, reparse
from jobtracker.domain.days import eastern_day
from jobtracker.domain.hosts import HostNotAllowed
from jobtracker.domain.models import SourceKind
from jobtracker.infrastructure.postgres_jobs import NoSuchCompany, PostgresJobsRepository
from pipeline_app.bootstrap import UnknownPipeline, build_worker, connect, registered, worker_id
from pipeline_app.settings import DATABASES, MIGRATIONS, SettingsError, database_url

RETENTION_DAYS = 90


def _migrate(args) -> int:
    with psycopg.connect(database_url(args.database), autocommit=True) as conn:
        applied = migrate(conn, MIGRATIONS, DATABASES[args.database])
    print(f"applied {len(applied)}: {', '.join(applied)}" if applied else "up to date")
    return 0


def _worker(args) -> int:
    worker = build_worker(args.pipeline, args.stage)
    stopping = {"now": False}

    def stop(signum, frame):
        stopping["now"] = True  # finish the current run, claim no new one

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    worker.log.event(pipeline=args.pipeline, stage=args.stage, outcome="started")
    worker.run_forever(should_stop=lambda: stopping["now"])
    worker.log.event(pipeline=args.pipeline, stage=args.stage, outcome="stopped")
    return 0


def _drain(args) -> int:
    found = registered(args.pipeline)
    conn = connect(found.database, f"drain {args.pipeline}")
    handled = drain(found.pipeline, PostgresRunQueue(conn), found.handlers(conn), SystemClock(),
                    JsonLog(worker=worker_id()), worker_id())
    print(f"handled {handled} stage run(s)", file=sys.stderr)
    return 0


def _jobs_conn() -> psycopg.Connection:
    return connect("jobs", "pipeline command")


def _schedule(args) -> int:
    registered(args.pipeline)
    conn = _jobs_conn()
    day = eastern_day(SystemClock().now())
    added = schedule_jobs(PostgresRunQueue(conn), PostgresJobsRepository(conn), day)
    print(f"{day}: added {added} run(s)")
    return 0


def _check(args) -> int:
    registered(args.pipeline)
    day = eastern_day(SystemClock().now())
    problems = day_problems(PostgresJobsRepository(_jobs_conn()), day)
    for problem in problems:
        print(problem, file=sys.stderr)
    if not problems:
        print(f"{day}: nothing to look at")
    return 1 if problems else 0


def _retention(args) -> int:
    registered(args.pipeline)
    raw, parsed = PostgresJobsRepository(_jobs_conn()).delete_older_than(args.days)
    print(f"deleted {raw} saved page(s) and {parsed} parsed job row(s) older than {args.days} days")
    return 0


def _reparse(args) -> int:
    conn = _jobs_conn()
    reparse(PostgresRunQueue(conn), PostgresJobsRepository(conn), args.run)
    print(f"run {args.run} is back at transform; the workers (or `pipeline drain jobs`) take it from there")
    return 0


def _company_list(args) -> int:
    rows = PostgresJobsRepository(_jobs_conn()).companies()
    if not rows:
        print("no companies yet: pipeline company add …")
    for row in rows:
        c = row.company
        reason = f" ({row.status_reason})" if row.status_reason else ""
        print(f"{c.id:>4}  {c.name:<24} {c.kind:<11} {c.status}{reason}  {row.open_jobs} open  {c.url}")
    return 0


def _company_add(args) -> int:
    kind = SourceKind(args.kind)
    payload = json.loads(Path(args.payload).read_text(encoding="utf-8")) if args.payload else None
    check_new_company(kind, args.url, payload)
    company_id = PostgresJobsRepository(_jobs_conn()).add_company(args.name, args.careers_url, kind, args.url, payload)
    print(f"added company {company_id} ({args.name}) as a draft; next: pipeline company test {company_id}")
    return 0


def _company_test(args) -> int:
    conn = _jobs_conn()
    repo = PostgresJobsRepository(conn)
    run_id = request_company_test(PostgresRunQueue(conn), repo, args.id)
    print(f"test run {run_id} queued")
    if args.here:
        found = registered("jobs")
        drain(found.pipeline, PostgresRunQueue(conn), found.handlers(conn), SystemClock(),
              JsonLog(sys.stderr, worker=worker_id()), worker_id())
    deadline = time.monotonic() + args.wait
    run = repo.run(run_id)
    while run.state not in ("done", "dead") and time.monotonic() < deadline:
        time.sleep(1)
        run = repo.run(run_id)
    if run.state == "done":
        postings = repo.run_jobs(run_id)
        print(f"passed: {run.stats.get('parsed')} jobs on {run.stats.get('pages')} page(s), "
              f"matching the {run.stats.get('reported')} the site reports")
        for p in postings[:10]:
            print(f"  {p.external_id:>10}  {p.title} | {p.team or "-"} | {p.location or "-"}")
        if len(postings) > 10:
            print(f"  ... and {len(postings) - 10} more")
        print(f"next: pipeline company activate {args.id}")
        return 0
    if run.state == "dead":
        print(f"failed at {run.stage}: {run.last_error}")
        return 1
    print(f"still {run.state} at {run.stage} after {args.wait}s: are the workers running? (or use --here)")
    return 1


def _company_activate(args) -> int:
    activate(PostgresJobsRepository(_jobs_conn()), args.id)
    print(f"company {args.id} is active: it's fetched every morning from the next scheduled run")
    return 0


def _company_pause(args) -> int:
    pause(PostgresJobsRepository(_jobs_conn()), args.id)
    print(f"company {args.id} is paused")
    return 0


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="pipeline", description="ETL pipelines on Postgres.")
    sub = p.add_subparsers(dest="command", required=True)

    m = sub.add_parser("migrate", help="apply missing migrations to a database")
    m.add_argument("--database", required=True, choices=sorted(DATABASES))
    m.set_defaults(run=_migrate)

    w = sub.add_parser("worker", help="run one stage's worker until stopped")
    w.add_argument("pipeline")
    w.add_argument("stage")
    w.set_defaults(run=_worker)

    for name, handler, text in [("drain", _drain, "run every waiting run through every stage, here"),
                                ("schedule", _schedule, "add today's run for every active company"),
                                ("check", _check, "fail if a company's run for today isn't done")]:
        cmd = sub.add_parser(name, help=text)
        cmd.add_argument("pipeline")
        cmd.set_defaults(run=handler)

    r = sub.add_parser("retention", help="delete saved pages and parsed jobs past their keep time")
    r.add_argument("pipeline")
    r.add_argument("--days", type=int, default=RETENTION_DAYS)
    r.set_defaults(run=_retention)

    rp = sub.add_parser("reparse", help="send a dead run back to transform after a parser fix")
    rp.add_argument("run", type=int)
    rp.set_defaults(run=_reparse)

    company = sub.add_parser("company", help="add, test, activate and pause companies")
    csub = company.add_subparsers(dest="action", required=True)
    csub.add_parser("list").set_defaults(run=_company_list)
    add = csub.add_parser("add")
    add.add_argument("--name", required=True)
    add.add_argument("--careers-url", required=True, help="the page people see")
    add.add_argument("--kind", required=True, choices=[k.value for k in SourceKind])
    add.add_argument("--url", required=True, help="what the workers request")
    add.add_argument("--payload", help="a JSON file with the request body (FacetWP)")
    add.set_defaults(run=_company_add)
    test = csub.add_parser("test")
    test.add_argument("id", type=int)
    test.add_argument("--here", action="store_true", help="run the test's stages in this process")
    test.add_argument("--wait", type=int, default=120, help="seconds to wait for the result")
    test.set_defaults(run=_company_test)
    for name, handler in [("activate", _company_activate), ("pause", _company_pause)]:
        cmd = csub.add_parser(name)
        cmd.add_argument("id", type=int)
        cmd.set_defaults(run=handler)
    return p


def main(argv: list[str] | None = None) -> int:
    args = parser().parse_args(argv)
    try:
        return args.run(args)
    except (SettingsError, MigrationError, CompanyInputError, HostNotAllowed, NoSuchCompany,
            RunActionError) as error:
        print(f"pipeline: {error}", file=sys.stderr)
        return 1
    except UnknownPipeline as error:
        print(f"pipeline: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
