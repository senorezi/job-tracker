# Job Tracker

Follows companies' careers sites: every morning it records every job each company lists, and notices which appeared and which were taken down. Built as a reusable ETL engine on Postgres with a worker per stage. The plan, with every phase: [updates/2026-12-25-job-tracker-plan.md](updates/2026-12-25-job-tracker-plan.md). The first test of Airbnb's careers site: [updates/2026-12-24-airbnb-request-notes.md](updates/2026-12-24-airbnb-request-notes.md). Why things are the way they are: [adr/](adr/README.md).

**What exists now (2026-12-26):**
- **the engine** (phase 1): runs, the queue, retries, workers, migrations and logs;
- **the Job Tracker's pipeline** (phase 2): FacetWP and Greenhouse sources, the three stages, the `jobs` tables, and the `pipeline` commands to add, test, activate and schedule companies.

It runs on the server every morning since 2026-12-26 (phase 3, see [Server](#server)), following Airbnb. 

The **website** (phase 4, see [The website](#the-website-web)) is built and tested on the PC. It isn't on the server yet.

**Checked live on 2026-12-25**, on a scratch database:
- **Airbnb:** **194 jobs on 20 pages**, matching the 194 it reports. The test run took 53 seconds; in the scheduled run, extract took 49 s, transform 83 ms and load 96 ms.
- **Dropbox** (Greenhouse): **82 jobs in one request**.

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

## The Job Tracker's pipeline (`pipeline/src/jobtracker/`)

`JOBS = Pipeline("jobs", ("extract", "transform", "load"), test_stops_after="transform")`. A run is one **company** on one day: it fetches the company's **whole** job list, and users' searches filter what was collected ([ADR 0007](adr/0007-fetch-whole-lists-filter-locally.md)).

| Stage | Does | Fails how |
|---|---|---|
| **extract** | Checks the company's URL (`hosts.check_url`), requests page 1, reads how many pages there are, requests the rest, then saves every response in `jobs.raw_responses` in one transaction. | A page that isn't HTTP 200, or a network error: **retry**. More than 50 pages, a URL that isn't allowed, or a response over 5 MB: **dead**. A failed page saves nothing (no half snapshots). |
| **transform** | Parses the saved pages with the company's source kind, counts each job id once, and checks the count against what the site reports. Saves the jobs in `jobs.run_jobs`. | A page that doesn't parse, or a count that doesn't match ("parsed 193 of 194": the list changed while it was paged): **dead**. Retrying the same bytes wouldn't help; tomorrow's run starts over. |
| **load** | Compares the run's jobs with every job known for the company (`snapshot.compare`), then writes jobs and events in one transaction, dated with the **Eastern** day. | 0 jobs where some were open: the company is marked **broken**, nothing is removed, and the run is **dead**. |

**A test run** (`pipeline company test`) stops after transform, so it never changes `jobs.jobs`. Its result is the run's stats and its `run_jobs`.

**The comparison** (`domain/snapshot.py`):
- a job not seen before is **added**. On the company's first load, it's the **baseline**: it's recorded as open but not as new.
- a removed job that's listed again is **reopened**, and keeps its first-seen day;
- a change of title, team, workplace, location or link is **changed**, with the before and after;
- an open job not listed is **removed**.

### Source kinds

| Kind | Module | Request | Pages | Reads |
|---|---|---|---|---|
| `facetwp` | `domain/sources/facetwp.py` | `POST` the company's URL with its stored payload (an `action: facetwp_refresh` body), `data.paged` = 1, 2, … | `settings.pager.total_pages` | Each `<li class="inner-grid">` in `template`: the spans before the `/positions/<id>/` link are team and workplace, the link is the title, the spans after are the location. Entities are decoded. |
| `greenhouse` | `domain/sources/greenhouse.py` | `GET https://boards-api.greenhouse.io/v1/boards/<board>/jobs` | one | `jobs[]`: `id`, `title`, `location.name`, `absolute_url`. No team or workplace in this list. Total: `meta.total`. |

A new platform is a new module with `request(company, page)` and `parse(body)`, a line in `domain/sources/__init__.py`, a value in `SourceKind` and in the `source_kind` check of `jobs.companies`, and tests against a saved real response.

### Fetching safely (`domain/hosts.py`, `infrastructure/http_client.py`)

- **URLs:** `https` only, no credentials, no port, no IP address, and a public host name (not `localhost`, `*.internal` and the like). Greenhouse companies must use `boards-api.greenhouse.io/v1/boards/<board>/jobs`. Checked when a company is added and again before every fetch.
- **Addresses:** the host must resolve only to public addresses, so a public name pointing inside the network is refused.
- **Politeness:** at least 2 seconds between requests to the same host, a 30-second timeout, at most 5 MB per response, and the User-Agent `Mozilla/5.0 (compatible; job-tracker)`.
- **Redirects:** never followed. A 3xx fails the page.

### The `jobs` tables (`migrations/jobs/0001_jobs.sql`)

| Table | Holds |
|---|---|
| `jobs.companies` | Name, careers page, source kind, URL, payload, status (`draft`, `active`, `paused`, `broken`) with a reason, `updated_at` (when the fetch settings last changed: activating needs a test run newer than this), `activated_at` |
| `jobs.raw_responses` | Each page a run fetched, as it came: status, body, SHA-256, size. Kept 90 days. Airbnb's 20 pages are 1.3 MB a day. |
| `jobs.run_jobs` | What a run parsed. A test's result; the load stage's input. Kept 90 days. |
| `jobs.jobs` | Every job ever seen: the fields, `first_seen`, `last_seen`, `removed_on` (null while open), `baseline`, and `search_text`: the title, lower-cased and without accents (`jobs.fold`, using the `unaccent` extension). Saved searches match titles only. |
| `jobs.job_events` | What happened to each job and when: `added` (with `baseline`), `removed`, `reopened`, `changed` (with the before and after in `details`). The Changes page and each user's "new since" read this. |

Days are **Eastern** days (`domain/days.py`), whatever the server's clock is set to.

## The website (`web/`)

Next.js 16, public and read-only. Every page is a static shell that loads its data from one API route; only API routes reach the database.

| Page | Shows | API |
|---|---|---|
| **Changes** `/` | How the latest check went, then the last 30 days, newest first: jobs added, reopened, changed and removed | `/api/changes?company=` |
| **Jobs** `/jobs` | Open or removed jobs in a sortable table, by title search and company. The address keeps the filters. | `/api/jobs?q=&company=&removed=1` |
| **Companies** `/companies` | Each company's open jobs, first day and latest check | `/api/companies` |
| **Pipeline** `/pipeline` | The latest day stage by stage, the last 14 days' runs, and how it works | `/api/runs` |

Drafts and test runs are never shown.

| Rule | Where | What |
|---|---|---|
| Days | `core/domain/dates.ts` | Eastern, like the pipeline's |
| Grouping changes | `core/domain/jobs.ts` `groupChanges` | Quiet days in a row become one line. A day without a finished run is **Not checked**, not "No changes", and a company whose run failed is named. Today appears once a run has finished or failed. A change of link alone isn't shown. |
| Days open | `core/domain/jobs.ts` `timeOpen` | Days listed, first and last included. A job from a company's first load shows a minimum ("5+"). A reopened job counts from its first day, gap included. |
| Matching a search | `infrastructure/postgres/PgJobsRepository.ts` `jobs` | Every word starts a word of the title, in any order, ignoring case and accents: "engineer" finds "Engineering Manager". 2 to 100 characters, and symbols are plain text. Saved searches will use the same query. |
| Failures in public | `core/domain/runs.ts` `publicReason` | `last_error` can name addresses, files and processes, so only known reasons are told, in fixed words. Anything else is "an unexpected error". A new kind of failure in Python needs a line here to be named. |
| Links from careers sites | `core/domain/jobs.ts` `httpsOnly` | `https` only; anything else is shown as text |
| Caching | `app/api/_lib/respond.ts` | Answers `public, max-age=300`; errors `no-store` |
| The connection | `infrastructure/postgres/pool.ts` | At most 5 connections, read-only transactions, 5 seconds a query. Survives a Postgres restart. |

`tests/architecture.test.ts` enforces that imports point inward, and that only API routes use `composition.ts`. The repository tests build a throwaway database from `pipeline/migrations/`. In CI they run with only the rights in `scripts/web-grants.sql`, so a query that needs more fails there.

**See it on the PC** (copy `web/.env.example` to `web/.env.local` first):

```powershell
scripts\pull-db.ps1     # replaces the PC's jobs database with a copy of the server's
cd web; npm run dev     # http://localhost:3000
```

## Commands

From the repository root on the PC (on the server, `/srv/job-tracker/scripts/pipeline.sh` followed by the same words):

```powershell
# Apply the missing migrations to the jobs database
.venv\Scripts\pipeline migrate --database jobs

# Run one stage's worker until Ctrl+C (the server runs one per stage)
.venv\Scripts\pipeline worker jobs extract

# Or run every waiting run through every stage in this window, then stop
.venv\Scripts\pipeline drain jobs

# Companies: add (as a draft), test (a dry run; --here runs it in this window), activate, pause, list
.venv\Scripts\pipeline company add --name Airbnb --careers-url https://careers.airbnb.com/positions/ --kind facetwp --url https://careers.airbnb.com/positions/ --payload pipeline\tests\fixtures\airbnb\2026-12-25-all-jobs-payload.json
.venv\Scripts\pipeline company test 1 --here
.venv\Scripts\pipeline company activate 1
.venv\Scripts\pipeline company list

# Add today's run for every active company (safe to repeat), and delete what's past 90 days
.venv\Scripts\pipeline schedule jobs
.venv\Scripts\pipeline retention jobs

# Did today's runs finish? Fails, and says why, if not
.venv\Scripts\pipeline check jobs

# After fixing a parser: send a dead run back to transform, to re-read its saved pages
.venv\Scripts\pipeline reparse 12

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
| `pipeline/src/jobtracker/domain/` | domain | `models.py` (`Company`, `SourceKind`, `JobPosting`, `HttpRequest`, `ParsedPage`), `pipeline.py` (`JOBS`), `sources/` (`facetwp.py`, `greenhouse.py`, `errors.py`), `hosts.py`, `snapshot.py`, `days.py` |
| `pipeline/src/jobtracker/application/` | application | `ports.py` (`JobsRepository`, `HttpClient`, `FetchedPage`, `HttpResponse`, `RunSummary`), `stages.py` (`JobStages`), `companies.py` (checking, scheduling, testing, activating, pausing), `health.py` (`day_problems`, the daily check), `runs.py` (`reparse`) |
| `pipeline/src/jobtracker/infrastructure/` | infrastructure | `postgres_jobs.py` (`PostgresJobsRepository`), `http_client.py` (`HttpxClient`) |
| `pipeline/src/pipeline_app/` | entry points | `cli.py` (the `pipeline` command), `bootstrap.py` (`PIPELINES`: which pipelines exist, their database and handlers), `settings.py` (database URLs, `DATABASES`) |
| `pipeline/migrations/etl/` | schema | `0001_runs.sql`: `etl.runs`, `etl.utc_iso`, the claim and recent-runs indexes |
| `pipeline/migrations/jobs/` | schema | `0001_jobs.sql`: the tables above, `jobs.fold`, the `unaccent` extension |

`pipeline/tests/test_architecture.py` enforces that imports point inward (domain ← application ← infrastructure ← `pipeline_app`), that domain and application import no database or HTTP library, and that **`etl` never imports `jobtracker`**, so the next ETL project reuses the engine unchanged.

| Tests | Cover |
|---|---|
| `tests/etl/domain/test_run.py` | Stage order, test runs, malformed pipelines, backoff, retries then dead |
| `tests/etl/application/test_worker.py` (with `fakes.py`) | Success, the last stage, test runs, retries and dead, permanent errors, idle waiting, stopping, daily scheduling |
| `tests/etl/infrastructure/test_postgres_queue.py` | Claiming, dedupe, `SKIP LOCKED` without waiting, 6 threads draining 60 runs with no run claimed twice, completing, lost leases, retry timing, dead runs, stuck runs, notifications |
| `tests/etl/infrastructure/test_migrate.py` | Order across schemas, misnamed files, applying once, a failing file leaving no trace |
| `tests/etl/infrastructure/test_logs.py` | JSON lines |
| `tests/etl/application/test_drain.py` | Every waiting run through every stage; failures left for their retry |
| `tests/etl/test_engine_end_to_end.py` | A toy pipeline through two real workers on Postgres |
| `tests/jobtracker/domain/test_facetwp.py`, `test_greenhouse.py` | The saved responses in `tests/fixtures/` (Airbnb 2026-12-24 and 2026-12-25, Dropbox 2026-12-25): fields, entities, totals, requests, malformed responses |
| `tests/jobtracker/domain/test_hosts.py`, `test_snapshot.py` | Allowed and refused URLs; baseline, added, removed, reopened, changed, broken, duplicates |
| `tests/jobtracker/application/test_stages.py` (with `fakes.py`), `test_companies.py`, `test_health.py`, `test_runs.py` | Each stage's success and failure cases, the Eastern day; checking, scheduling, testing, activating; the daily check; reparse |
| `tests/jobtracker/infrastructure/test_postgres_jobs.py`, `test_http_client.py` | Each table, two days of events, reopening, search text, passing tests, retention; politeness, redirects, the size limit, private addresses, decoding |
| `tests/jobtracker/test_end_to_end.py` | A test run, activating, a baseline day and a day with a job taken down, through the real stages, repository and HTTP client (with a mock transport) on Postgres |
| `tests/test_cli.py` | `migrate`, missing settings, the `.env` file, unknown pipelines and databases, adding and listing companies, refusing an unsafe URL, `check` |

## Server

**Running since 2026-12-26,** following one company, Airbnb.

The pipeline shares one server with the other portfolio projects. The shared base (Caddy's main config, the firewall, swap) is in the `carl-castillo-portfolio` repository's `server/` folder; this repository installs only its own parts. Until the website is installed, nothing here is reachable from outside.

| What | Where |
|---|---|
| Code | `/srv/job-tracker`, owned by `deploy`; Python packages in `/srv/job-tracker/.venv` |
| Database | `jobs`, on Ubuntu's Postgres, which has **no network port** (`listen_addresses = ''`). Each account connects over the local socket as the role of the same name, so there are no database passwords. The database uses Postgres's own `C.UTF-8` locale, so an Ubuntu upgrade can't change how text sorts under its indexes. |
| Workers | `job-tracker-worker@extract`, `@transform`, `@load`: always running, as `pipeline`, at most 256 MB each, with nothing on disk writable |
| Daily schedule | `job-tracker-schedule.timer`, **7:30 AM Eastern**: adds the day's runs, then deletes saved pages past 90 days |
| Daily check | `job-tracker-check.timer`, **9:30 AM Eastern**: `pipeline check jobs` fails, with the reason, if a company's run for the day isn't done or a company is broken |
| Backup | `job-tracker-backup.timer`, **3:50 AM Eastern**, as `jobs-backup`, which can read every table and change none; the newest 7 dumps are kept in `/var/lib/job-tracker/backups/`, which only that account can open |
| Settings | `/etc/job-tracker/`, readable by root only: `pipeline.env` (`JOBS_DATABASE_URL`, `HEALTHCHECK_SCHEDULE_URL`, `HEALTHCHECK_RUNS_URL`), `backup.env` (`HEALTHCHECK_BACKUP_URL`) |

The website's parts are written and wait for their first install:

| What | Where |
|---|---|
| Website | `job-tracker-web.service`: `next start` on `127.0.0.1:3002`, as `jobs-web`, at most 512 MB, with nothing on disk writable |
| Address | `deploy/job-tracker.caddy`, installed to `/etc/caddy/sites/` |
| Database rights | Role `jobs-web`: read-only. `scripts/web-grants.sql`, applied by every deploy, lists the columns and tables it may read. |
| Settings | `/etc/job-tracker/web.env`: `JOBS_DATABASE_URL` |

The three `HEALTHCHECK_…` settings are optional healthchecks.io addresses, which email you when a job fails or doesn't run. Without them, a failure shows only in the journal and in `systemctl --failed`.

| To | Run on the server |
|---|---|
| Set up, or apply a changed unit or setting | `sudo /srv/job-tracker/scripts/server-setup.sh` (safe to re-run; keeps your settings and data) |
| Deploy GitHub's `main` | `/srv/job-tracker/scripts/deploy.sh`: installs, tests in a throwaway database, builds the website, stops the workers, migrates, applies the website's rights, starts the workers, restarts the website and checks that it answers |
| Use the `pipeline` command | `/srv/job-tracker/scripts/pipeline.sh company list` |
| Start today's runs now | `sudo systemctl start job-tracker-schedule` |
| Check today's runs | `sudo systemctl start job-tracker-check`, then `journalctl -u job-tracker-check -n 5` |
| Back up now | `sudo systemctl start job-tracker-backup` |
| Read the workers' logs | `journalctl -u 'job-tracker-worker@*' -o cat` |
| Look in the database | `sudo -u postgres psql jobs` |

**Restore a backup.** The current database is renamed, not deleted, until you've checked the restored one:

```bash
sudo systemctl stop job-tracker-worker@{extract,transform,load}
sudo -u postgres psql -c 'ALTER DATABASE jobs RENAME TO jobs_before_restore'
sudo /srv/job-tracker/scripts/server-setup.sh            # makes an empty jobs database
sudo cat /var/lib/job-tracker/backups/jobs-<stamp>.dump | sudo -u postgres pg_restore --exit-on-error --dbname=jobs
sudo systemctl start job-tracker-worker@{extract,transform,load}
```

### When the check fails

| It says | Do |
|---|---|
| `… is dead at extract: …` | The site didn't answer or refused the request. Tomorrow's run starts over; if it repeats, look at the error. |
| `… is dead at transform: …` | The page didn't parse, or the count didn't match because the list changed while it was read. Once is normal; if it repeats, the site changed: fix the parser, deploy, then `scripts/pipeline.sh reparse <run>`. |
| `… is broken: …` | The site listed 0 jobs where some were open. Look at the careers page, fix the company, then test and activate it again. |
| `… is ready at …` | The workers aren't running: `systemctl status 'job-tracker-worker@*'`. |
| `… has no run for …` | The schedule didn't run: `journalctl -u job-tracker-schedule`. |

## CI

`.github/workflows/ci.yml` runs on every push and pull request: a Postgres 18 service container, then the pipeline's tests; the website's tests, type check, lint and build; and ShellCheck on `scripts/`.
