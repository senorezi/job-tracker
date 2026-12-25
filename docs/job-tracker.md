# Job Tracker

Follows companies' careers sites: every morning it records every job each company lists, and notices which appeared and which were taken down. Built as a reusable ETL engine on Postgres with a worker per stage. The plan, with every phase: [updates/2026-12-25-job-tracker-plan.md](updates/2026-12-25-job-tracker-plan.md). The first test of Airbnb's careers site: [updates/2026-12-24-airbnb-request-notes.md](updates/2026-12-24-airbnb-request-notes.md). Why things are the way they are: [adr/](adr/README.md).

**What exists now (2026-12-25):** the engine (phase 1): runs, the queue, retries, workers, migrations, logs, and the `pipeline` command. No company is fetched yet; that's phase 2.

## The engine (`pipeline/src/etl/`)

A **pipeline** is a name and an ordered list of stages (`Pipeline("jobs", ("extract", "transform", "load"), test_stops_after="transform")`). A **run** is one subject (a company) going through those stages. Each stage has a **worker**: a process that claims runs waiting at its stage, hands each to the stage's handler, and moves it on.

| Rule | Where | What |
|---|---|---|
| Stage order | `domain/run.py` `Pipeline.next_after` | The next stage, or `done` after the last. A **test run** (a dry run) finishes after `test_stops_after`, so it never reaches the stage that changes what people see. |
| Retries | `domain/run.py` `on_failure` | A failed stage is retried after **1, 5, then 25 minutes**. The fourth failure makes the run **dead**: it stays, with its last error, until a person looks. A `PermanentError` (retrying won't help) is dead at once. `attempts` counts failures in the current stage and resets when a stage succeeds. |
| A crashed worker | `infrastructure/postgres_queue.py` `requeue_stuck` | A run left `running` for **15 minutes** counts as a failure: retry, or dead when out of retries. So a run that crashes its worker every time can't loop forever. Idle workers check for these. |
| A lost run | `complete_stage`, `fail` | Every update checks that the worker still holds the run (`locked_by`). A worker whose run was requeued gets `LostLease`, and its result is dropped. |
| Scheduling | `application/schedule.py` | `schedule_daily` adds one run per subject per day; its dedupe key (`<pipeline>:<subject>:<YYYY-MM-DD>`) makes repeating it harmless. `request_test` adds a test run, never deduplicated. |
| The worker loop | `application/worker.py` | Claim, handle, then advance (or fail). One run at a time. When idle: requeue stuck runs, then wait for a notification in 5-second slices for up to 60 seconds, then check again. On SIGTERM or Ctrl+C it finishes the current run and claims no new one. |
| Logs | `infrastructure/logs.py` | One JSON line per stage per run on stdout: `ts`, `worker`, `pipeline`, `run_id`, `stage`, `attempt`, `outcome` (`ok`, `retry`, `dead`), `duration_ms`, and `next_stage` or `error`. |

### In Postgres

| Piece | How |
|---|---|
| **Claiming** | `CLAIM_SQL`: `UPDATE etl.runs SET state = 'running' … WHERE id = (SELECT id … WHERE pipeline = $1 AND stage = $2 AND state IN ('ready','retry') AND available_at <= now() ORDER BY available_at, id FOR UPDATE SKIP LOCKED LIMIT 1)`. Two workers never get the same run, and neither waits for the other. |
| **Waking** | Adding a run, or finishing a stage, sends `pg_notify('etl_<pipeline>_<stage>', '')` in the same transaction, so a worker wakes only after the change has committed. Each worker `LISTEN`s on its stage's channel on a second connection. |
| **Times** | Stage start and finish times are stored inside `stage_times` as UTC text with a `Z` (`etl.utc_iso`), whatever the session's time zone. |
| **Migrations** | `infrastructure/migrate.py` applies `pipeline/migrations/<schema>/NNNN_name.sql` files missing from `etl.schema_migrations`, each in its own transaction. Order: by number, then by the schema order the database lists (`pipeline_app/settings.py` `DATABASES`: `jobs` is `etl`, `jobs`, `accounts`), so a file can depend on an earlier number in another schema. A failing file is rolled back entirely; the files before it stay applied. An advisory lock lets only one migrator run at a time. |

### `etl.runs`

| Column | Holds |
|---|---|
| `id`, `pipeline`, `subject_id`, `mode` | The run: which pipeline, about what (a company), `scheduled` or `test` |
| `dedupe_key` | Unique: one scheduled run per subject per day. Null for test runs. |
| `stage`, `state` | Where it is: a stage name or `done`; `ready`, `running`, `retry`, `dead` or `done`. Checks keep them consistent (`done` with `done`, `running` with a lock). |
| `attempts`, `available_at` | Failures in the current stage; when a retry may be claimed |
| `locked_by`, `locked_at` | The worker holding a running run (`host:pid`), and since when |
| `last_error` | The last failure, as `ExceptionType: message` (at most 2,000 characters) |
| `stage_times` | Per finished stage: `started`, `finished`, `attempts` |
| `stats` | Numbers the stages report, merged: `{"pages": 20, "parsed": 194, "added": 2}` |
| `created_at`, `finished_at` | When it was added; when it reached `done` |

## Commands

From the repository root on the PC (on the server, the same with `pipeline/.venv/bin/pipeline` from phase 3):

```powershell
# Apply the missing migrations to the jobs database
.venv\Scripts\pipeline migrate --database jobs

# Run one stage's worker until Ctrl+C (from phase 2, when the jobs pipeline exists)
.venv\Scripts\pipeline worker jobs extract

# The tests (the database tests create and drop a throwaway database)
cd pipeline; ..\.venv\Scripts\python -m pytest
```

The command reads `JOBS_DATABASE_URL` from the environment, or from `pipeline/.env` (gitignored; copy `pipeline/.env.example`). The tests read `PIPELINE_TEST_DATABASE_URL` the same way. Without it, the database tests **fail** with the setup instructions rather than skipping, so a green run always means the queue was tested against Postgres.

**Setting up Postgres on the PC, once** (PostgreSQL 18 is installed; this asks for the `postgres` password):

```powershell
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -c "CREATE ROLE pipeline LOGIN CREATEDB PASSWORD 'choose-one';" -c "CREATE DATABASE jobs OWNER pipeline;"
```

Then put `postgresql://pipeline:<password>@localhost:5432/jobs` in `pipeline/.env` for both settings. `CREATEDB` lets the tests create their throwaway databases.

## Code structure

| Folder | Layer | Holds |
|---|---|---|
| `pipeline/src/etl/domain/` | domain | `run.py`: `Pipeline`, `Run`, `State`, `Mode`, `PermanentError`, `backoff`, `on_failure` |
| `pipeline/src/etl/application/` | application | `ports.py` (`RunQueue`, `Wakeup`, `Clock`, `Log`, `StageHandler`), `worker.py`, `schedule.py` |
| `pipeline/src/etl/infrastructure/` | infrastructure | `postgres_queue.py` (`PostgresRunQueue`, `PostgresWakeup`), `migrate.py`, `logs.py` (`JsonLog`), `clock.py` |
| `pipeline/src/pipeline_app/` | entry points | `cli.py` (the `pipeline` command), `bootstrap.py` (which pipelines exist and their adapters; `PIPELINES` is empty until phase 2), `settings.py` (database URLs, `DATABASES`) |
| `pipeline/migrations/etl/` | schema | `0001_runs.sql`: `etl.runs`, `etl.utc_iso`, the claim and recent-runs indexes |

`pipeline/tests/test_architecture.py` enforces that imports point inward (domain ← application ← infrastructure ← `pipeline_app`), that domain and application import no database or HTTP library, and that **`etl` never imports `jobtracker`**, so the next ETL project reuses the engine unchanged.

| Tests | Cover |
|---|---|
| `tests/etl/domain/test_run.py` | Stage order, test runs, malformed pipelines, backoff, retries then dead |
| `tests/etl/application/test_worker.py` (with `fakes.py`) | Success, the last stage, test runs, retries and dead, permanent errors, idle waiting, stopping, daily scheduling |
| `tests/etl/infrastructure/test_postgres_queue.py` | Claiming, dedupe, `SKIP LOCKED` without waiting, 6 threads draining 60 runs with no run claimed twice, completing, lost leases, retry timing, dead runs, stuck runs, notifications |
| `tests/etl/infrastructure/test_migrate.py` | Order across schemas, misnamed files, applying once, a failing file leaving no trace |
| `tests/etl/infrastructure/test_logs.py` | JSON lines |
| `tests/etl/test_engine_end_to_end.py` | A toy pipeline through two real workers on Postgres |
| `tests/test_cli.py` | `migrate`, missing settings, the `.env` file, unknown pipelines and databases |

## CI

`.github/workflows/ci.yml` runs on every push and pull request: a Postgres 18 service container, then the pipeline's tests. The website's checks join it in phase 4.
