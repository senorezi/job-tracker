"""The `pipeline` command.

  pipeline migrate --database jobs      apply the database's missing migrations
  pipeline worker jobs extract          run one stage's worker until stopped (SIGTERM, Ctrl+C)
"""

import argparse
import signal
import sys

import psycopg

from etl.infrastructure.migrate import MigrationError, migrate
from pipeline_app.bootstrap import UnknownPipeline, build_worker
from pipeline_app.settings import DATABASES, MIGRATIONS, SettingsError, database_url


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
    return p


def main(argv: list[str] | None = None) -> int:
    args = parser().parse_args(argv)
    try:
        return args.run(args)
    except (SettingsError, MigrationError) as error:
        print(f"pipeline: {error}", file=sys.stderr)
        return 1
    except UnknownPipeline as error:
        print(f"pipeline: {error}", file=sys.stderr)
        return 2

if __name__ == "__main__":
    sys.exit(main())
