# Plan: Job Tracker — a daily job-listing tracker with user accounts, built as a reusable ETL pipeline on Postgres, in its own repository

Status (2026-12-25):

| Phase | Status |
|---|---|
| 0 (the repository) | **Built and committed locally 2026-12-25** (`51bdbf6`), not yet on GitHub. See [Phase 0 results](#phase-0-results). |
| 1 (Postgres and the reusable ETL engine) | **Built 2026-12-25.** 49 tests pass. See [Phase 1 results](#phase-1-results). |
| 2 (the job tracker's stages, with Airbnb) | **Built 2026-12-25.** 134 tests pass; a live run read all 194 of Airbnb's jobs. See [Phase 2 results](#phase-2-results). |
| 3 (on the server: Postgres, workers, the daily schedule, backups) | **On the server since 2026-12-26** (`0f715bd`), following Airbnb. See [Phase 3 results](#phase-3-results). |
| 4 (the public website: changes, jobs, companies, pipeline) | **Live since 2026-12-26** (`9c91da9`), at https://jobs.carlcastillo.dev. See [Phase 4 results](#phase-4-results). |
| 5 (accounts: sign in with Google, saved searches, company requests) | **Built 2026-12-26,** not deployed. 236 web and 153 pipeline tests pass. See [Phase 5 results](#phase-5-results). |
| 6 (your admin: reviewing requests, testing and activating companies) | **Not started.** |

**History.** This plan was first written on 2026-12-25 as "Companies I Follow", a project inside this repository's site, for one owner. The same day it changed twice:
1. You decided on four separate repositories and sites ([separate sites plan](https://github.com/senorezi/discount-tracker/blob/main/docs/updates/2026-12-25-separate-sites-plan.md)). It's now **Job Tracker**, its own public repository (`job-tracker`) and site (`jobs.carlcastillo.dev`).
2. You decided **anyone can create an account** (with Google), save searches, and request companies, which you approve.

The pipeline's engine and stages are unchanged. What a run fetches changed: a company's whole job list, not one search. Searches became per-user filters, and accounts and your admin are new phases. The notes and conversation that led here: [2026-12-24-airbnb-request-notes.md](2026-12-24-airbnb-request-notes.md). Both files were written in `discount-tracker` and moved here in phase 0.

## Goal

The Job Tracker follows companies' careers sites. Every morning it records every job each company lists, and notices which jobs appeared and which were taken down. Anyone can sign in with Google and save searches ("Systems Engineer" at Airbnb, "Site Reliability" anywhere). Each person then sees the jobs that match their searches, and what changed in them. Users can ask for a company to be followed; you review, test and activate it.

It's also a showcase. The portfolio exists to show enterprise skills, so it's built the way a production system would be, sized for one server:

| | Before | After |
|---|---|---|
| Watching Airbnb's jobs | Opening the careers page and remembering what was there | A daily run that records all 194 jobs, when each appeared and when it was removed |
| A user's search | n/a | A saved search: words plus a choice of companies, matched against the collected jobs. No request to the company's site; results appear at once and go back as far as the data does |
| Adding a company | n/a | A user requests it (name and careers link). You pick its platform, set it up, **Test** it (a dry run through the real workers), and **Activate** it |
| Accounts | n/a | Sign in with Google: no passwords. A user is a Google id, email and name. Sessions can be revoked, accounts deleted |
| What visitors see | n/a | The companies followed, their changes and open jobs, and the pipeline itself (every run, each stage's status, duration and retries). Each user's searches are private to them |
| Database | n/a | Postgres: one server on the VPS, one database per project |
| Another ETL project later | n/a | Reuses the engine (`etl` package): its own database, its own stages, the same queue, retries and run log |
| The repository | n/a | Public, all rights reserved, with a README and diagram, decision records, CI on every push, and its own deploy |

## What the investigation found

**Airbnb works with one plain request** (tested 2026-12-24 and 2026-12-25). `careers.airbnb.com` runs WordPress with FacetWP.
- **The request:** a JSON `POST` to the page's own URL, body `{"action":"facetwp_refresh","data":{…,"paged":1}}`.
- **Not the REST endpoint:** FacetWP's `/wp-json/facetwp/v1/refresh` answers "unable to auto-detect the post listing".
- **No cookie, nonce or sign-in.**
- **Paging:** 10 jobs per page, with `settings.pager` giving `total_rows` and `total_pages`. Page *n* is the same body with `"paged":n`.
- **With every filter emptied** (`search_input` `""`, no location or workplace facets, no `http_params.get`), the page answered `{"page":1,"per_page":10,"total_rows":194,"total_pages":20}` (2026-12-25). That's **194 jobs on 20 pages**. At one request every 2 seconds, it's about 40 seconds a day.
- **With the 2026-12-24 search** (Systems Engineer, United States, Live and Work Anywhere): 13 jobs on 2 pages. That search was loose: none of the 13 is titled "Systems Engineer".
- **The jobs are HTML inside the JSON** (`template`). Each `<li class="inner-grid …">` has a link `/positions/<ID>/` with the title, and spans for team, work flexibility and location. Titles carry entities (`&#038;`, `&#8211;`).
- **`robots.txt`** (read 2026-12-25) disallows nothing.

**Dropbox is a different platform:** Greenhouse. `GET https://boards-api.greenhouse.io/v1/boards/dropbox/jobs` returns JSON with all 82 jobs at once (2026-12-24), with no paging and no search. Greenhouse publishes this API for job boards.

**What this means for the design:**
- **Parsing must be code, one "source kind" per platform.** The database can hold a company's settings, but not how to read its pages.
- **Fetch each company's whole list, then filter on our side.** Both platforms can return every job cheaply: Airbnb in 20 requests, Greenhouse in 1. Filtering here means:
  - users never cause requests to a company's site;
  - one run per company a day serves every user;
  - a new search has results and history right away;
  - search matching is one rule we own, the same for every platform.

The saved responses of 2026-12-24 and 2026-12-25 become the parser's test fixtures. The 13 jobs of 2026-12-24 are listed in [the first test's notes](2026-12-24-airbnb-request-notes.md#what-came-back-on-2026-12-24-13-jobs).

**Postgres and the server:**

| | PC | Server |
|---|---|---|
| Postgres | **PostgreSQL 18.6**, service `postgresql-x64-18` running, port 5432 (checked 2026-12-25) | **Not installed** |
| Memory | n/a | 3.9 GB total, 3.2 GB available, no swap (`free -m`, 2026-12-25). `discount-web` uses 96 MB, peak 118 MB |
| Disk | n/a | 43 GB free of 48 GB |
| Runtimes | Python 3.14.2, Node 22.14 | Python 3.14.4, Node 22.22.1 |

**What this repository copies from `discount-tracker`** (the separate sites plan's decision is to copy, not share a package):
- clean architecture with architecture tests on both sides;
- the Next.js 16 setup (`cacheComponents`, lint and test configs, `web/AGENTS.md`);
- the design tokens (`globals.css`, `DESIGN.md` "The Price Ledger");
- `respond()` and `respondPrivate()`, and the test that private routes use the second;
- from the Dividend Calculator's sign-in: `GoogleIdentity.ts` (PKCE, nonce, the ID token's checks) and the signed `oauth` cookie for the sign-in round trip;
- the `Origin` check on writes;
- the server conventions: a setup script, a deploy script that tests before it restarts, sandboxed units, a nightly backup that keeps 7.

What doesn't copy: the calculator's sign-in is **one owner, identified by email, with a stateless signed cookie**. With many users, that becomes **users and sessions in Postgres** (phase 5).

## Architecture

### The repository

```
job-tracker/
  pipeline/                      Python: the engine and the job tracker's stages
    migrations/
      etl/0001_runs.sql          the engine's tables (schema etl), in every pipeline's database
      jobs/0001_jobs.sql         companies and the jobs collected (schema jobs)
      accounts/0001_users.sql    users and sessions (schema accounts), phase 5
      jobs/0002_searches.sql     saved searches and company requests, phase 5
    src/etl/                     the reusable engine: knows nothing about jobs
    src/jobtracker/              sources, parsers, stages
    tests/
  web/                           Next.js: the public pages, accounts, your admin
  deploy/                        job-tracker.caddy, systemd units
  scripts/                       server-setup.sh, deploy.sh, backup.sh
  docs/
    job-tracker.md               the manual
    adr/                         decision records
    updates/                     plans, one per change
  .github/workflows/ci.yml
  README.md, CLAUDE.md, PRODUCT.md, DESIGN.md
```

- **`etl` (the engine)** handles:
  - a run's lifecycle;
  - the queue (claiming work safely);
  - retries with backoff, and dead letters;
  - waking the next stage;
  - the worker loop, structured logs and migrations.

  A second ETL project adds its own package and database and reuses all of this. The engine moves to its own repository only when that project exists.
- **`jobtracker`** holds the companies, the source kinds (FacetWP, Greenhouse) and the three stage handlers.
- **Three schemas in one database:** `etl` (the engine), `jobs` (companies, jobs, searches, requests), `accounts` (users, sessions). Accounts are kept apart, so the personal data has one place, one set of grants and one deletion path.
- **One Postgres server, one database per project** (`jobs` now): separate roles and backups, and one project can be dropped without touching another.
- **The website reads and writes the same database.** Its repository tests build their database from `pipeline/migrations/`, so a schema change in Python breaks a web test in the same pull request.

### The pipeline

```
 jobs-schedule.timer        pipeline-worker@extract     pipeline-worker@transform     pipeline-worker@load
 7:30 AM Eastern            (fetcher)                   (parser)                      (loader)
        │                          │                            │                            │
        ▼                          ▼                            ▼                            ▼
 one run per active  ──▶  request every page,  ──NOTIFY──▶  parse into jobs,  ──NOTIFY──▶  compare with the last
 company (stage:             save raw_responses             check the count,             good snapshot: added,
 extract, ready)                                            save run_jobs                removed; update jobs
```

Each worker is its own long-running process (a systemd template unit, `pipeline-worker@<stage>`). Workers never call each other. They read and write the database only, so each deploys, restarts and scales on its own. **Users' searches aren't part of the pipeline:** they're filters the website applies when it reads. A daily email of a user's changes would be a fourth stage, `notify`, and is left for later.

**A run** (`etl.runs`, one row per company per day, or per test) has:
- a `stage`: `extract` → `transform` → `load` → `done`;
- a `state`: `ready`, `running`, `retry` or `dead`.

The Pipeline page shows these as queued, fetched, parsed, loaded and failed.

| Pattern | How |
|---|---|
| **Claiming work** | `UPDATE etl.runs … WHERE id = (SELECT id … WHERE stage = $1 AND state IN ('ready','retry') AND available_at <= now() ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING …`. Two copies of a worker never take the same run. |
| **Waking the next stage** | A stage that finishes sends `NOTIFY etl_<stage>`; the next worker is `LISTEN`ing and claims right away. Workers also check every 60 s, so a lost notification only delays. |
| **Retries** | On failure: `attempts + 1`, state `retry`, `available_at` = now + 1, 5, then 25 minutes. After 3 retries (on the fourth failure) the run is `dead`, the dead letter, with its last error. A worker that dies mid-run counts as a failure too, so a run that crashes its worker can't loop forever. A stage can mark an error as not worth retrying (a page that parses to garbage). |
| **A crashed worker** | A run left `running` for over 15 minutes goes back to `retry`. |
| **Idempotency** | A unique `dedupe_key` (`jobs:company:<id>:<date>`) allows one scheduled run per company per day; scheduling twice does nothing. Each stage replaces its own output for the run, so repeating a stage gives the same result. |
| **Integrity** | A run fails if any page fails (no half snapshots), or if the parsed count differs from what the source reports (FacetWP's `total_rows`, Greenhouse's `meta.total`). |
| **Only good runs count** | Only a run that loaded completely can mark jobs removed. A failed or dead run changes nothing in `jobs`. |
| **Observability** | One JSON log line per stage per run (`run_id`, `stage`, `duration_ms`, `attempt`, `outcome`) in the journal. `etl.runs` keeps each stage's start, finish and error, which the Pipeline page shows. healthchecks.io gets a ping from the scheduler and from a dead-letter check. |

### The tables

```sql
-- schema etl: the engine (every pipeline's database)
etl.runs (
  id, pipeline TEXT,               -- 'jobs'
  subject_id BIGINT,               -- the company
  mode TEXT,                       -- scheduled | test
  dedupe_key TEXT UNIQUE,          -- one scheduled run per company per day
  stage TEXT, state TEXT,          -- extract|transform|load|done ; ready|running|retry|dead
  attempts INT, available_at, locked_by, locked_at,
  last_error TEXT,
  stage_times JSONB,               -- {"extract":{"started":…,"finished":…},…}
  stats JSONB,                     -- {"pages":20,"bytes":980000,"parsed":194,"added":2,"removed":1}
  created_at, finished_at
)
etl.schema_migrations (name, applied_at)

-- schema jobs (phase 2): what the pipeline collects
jobs.companies     (id, name, careers_url,
                    source_kind, url, payload JSONB,   -- how to fetch every job it lists
                    status,                            -- draft | active | paused | broken
                    status_reason, created_at, activated_at)
jobs.raw_responses (run_id, page, http_status, body TEXT, sha256, bytes, fetched_at)   -- kept 90 days
jobs.run_jobs      (run_id, external_id, title, team, location, url)                   -- what one run saw
jobs.jobs          (company_id, external_id, title, team, location, url,
                    first_seen, last_seen, removed_on, baseline BOOLEAN,
                    search_text TEXT GENERATED …)      -- the title, lower-cased, accents removed

-- schema accounts (phase 5): people
accounts.users     (id, google_sub TEXT UNIQUE, email, name, role,  -- user | owner
                    created_at, last_seen_at)
accounts.sessions  (id, token_hash BYTEA UNIQUE, user_id, created_at, expires_at, last_seen_at)

-- schema jobs (phase 5): what people ask for
jobs.saved_searches   (id, user_id, query TEXT, company_ids BIGINT[],  -- empty = every company
                       created_at)
jobs.company_requests (id, user_id, name, careers_url, note,
                       status,                         -- pending | accepted | declined
                       company_id, decided_at, created_at)
```

- **Raw responses are kept,** so a fixed parser can re-read the days it got wrong without asking the site again (`pipeline reparse --run N`). At Airbnb's size, about 1 MB a day, 90 days of a dozen companies stays around 1 GB at most.
- **`baseline`:** the first run of a newly activated company records what's open without calling it "added". Airbnb starts with 194 open jobs, not 194 new ones.
- **`search_text` and the match rule** (your choice, 2026-12-25: titles only): a saved search matches a job when **every word of the query** appears in its **title**, in any order, ignoring case and accents. "systems engineer" matches "Senior Systems Engineer, Infrastructure"; "engineer" matches "Engineering Manager" (a word can be the start of a longer one). Team, workplace and location aren't searched; filters for them can come later. The rule lives in one place, the SQL in the website's repository, and its tests list the cases. A `pg_trgm` index keeps it fast if the table grows.
- **Limits:** **3 saved searches per user** (your choice, 2026-12-25, for now), 3 pending company requests per user, queries 2–100 characters.
- **Deleting an account** deletes the user, their sessions and their saved searches in one transaction. Their company requests stay, with `user_id` set to null, because the company may already be followed.
- **Session tokens:** the cookie holds a random 32-byte token, and the database keeps only its SHA-256. A leaked database can't sign anyone in, and deleting the row signs that browser out.

### Source kinds

| Kind | Request | Pages | Parse | Allowed hosts |
|---|---|---|---|---|
| `facetwp` | `POST` the company's URL with the stored payload (every filter empty), `paged` = 1, 2, … | until `settings.pager.total_pages`, at most 50 | the `<li class="inner-grid">` rows in `template` | the company URL's host, `https` only |
| `greenhouse` | `GET https://boards-api.greenhouse.io/v1/boards/<board>/jobs` | one | `jobs[]` | `boards-api.greenhouse.io` only |

A new platform (Lever, Ashby, Workday) is one new module in `jobtracker/domain/sources/`: build the requests, read the pages, return jobs. Every company on that platform is then a row.

**Fetching politely and safely:**
- one request at a time per host, 2 seconds apart;
- at most 50 pages, a 30-second timeout and a 5 MB response limit;
- no redirects to another host;
- a generic User-Agent (`Mozilla/5.0 (compatible; job-tracker)`) with nothing about you in it.

The workers enforce the host rules whatever the database says, so a bad row can't point the server at an internal address. **Users never supply anything the workers fetch:** a company request is a name and a link for you to read, and only you turn it into a company.

### Who can do what

| | Postgres role | How it connects (server) | May |
|---|---|---|---|
| Workers, scheduler, migrations | `pipeline` (owns every schema) | Unix socket, peer authentication as the OS user `pipeline` | everything in the `jobs` database |
| Website | `jobs_web` | Unix socket, peer authentication as the OS user `jobs-web` (a `pg_ident.conf` map) | read `etl` and `jobs`. Write `accounts.*`, `jobs.saved_searches`, `jobs.company_requests`, and `jobs.companies` (owner actions, checked by the website). Start a test run only through `jobs.request_test_run(company_id)` (`SECURITY DEFINER`), never by writing `etl.runs` |
| You, at the database | `postgres` (superuser) | `sudo -u postgres psql` | maintenance |

**In the website:** a visitor reads the public pages. A **user** manages their own searches, requests and account; every query on them includes `user_id = <session's user>`. **You** are the user whose verified Google email equals `OWNER_EMAIL`, with `role = owner`, and you also see the admin. Every write checks the session (401), the role where needed (403), and `Origin` (403).

## Plan

Each phase works on its own and is tested before the next starts. **Phases 1–3 deploy together** (the pipeline runs daily on the server, with no website yet); **phases 4, 5 and 6 deploy as each is done.** Layers are named as in `discount-tracker`:
- Python: domain, application, infrastructure, entry points;
- web: `core/domain`, `core/application`, `infrastructure`, `app`.

### Phase 0: the repository

1. **You:** create the public repository `job-tracker` on GitHub, empty (no README, license or .gitignore).
2. **Me:**
   - start it at `C:\Users\<you>\Desktop\job-tracker` (`git init`, then the remote once it exists);
   - move this plan and `docs/job-tracker.md` into its `docs/`, leaving a one-line pointer here;
   - add `README.md`: what it does, the Mermaid diagram, how to run it, the decision records, and **"Copyright © 2026 Carl Castillo. All rights reserved."** No license file: the code is visible, not licensed for reuse.
   - add `CLAUDE.md`: the rules from `discount-tracker` that apply (no dev server, commit only when asked, update the manual with the code, Impeccable for UI), with its own `/cc-feature` and `/cc-info` skills, adapted;
   - add `.gitignore`: `.env*`, `.venv/`, `node_modules/`, `.next/`.
3. **CI** (`.github/workflows/ci.yml`): on every push and pull request, a Postgres 18 service container, the pipeline's tests, then the web's tests, type check, lint and build.

### Phase 1: Postgres and the reusable ETL engine

No job-tracker code yet. At the end of the phase, a toy pipeline in the tests runs end to end on the PC's Postgres and in CI.

1. **`pipeline/pyproject.toml`:**
   - distribution `job-tracker-pipeline`, command `pipeline`;
   - dependencies `psycopg[binary]` and `httpx`;
   - dev dependency `pytest`.

   A `.venv` at the repository root.
2. **`src/etl/domain/` (pure):** `Run`, `Stage`, `Pipeline` (an ordered list of stages, and where a test run stops), `next_after(stage)`, `backoff(attempt)`, and `on_failure(run, error, retryable)`, which returns retry or dead.
3. **`src/etl/application/`:**
   - `ports.py`: `RunQueue` (claim, advance, fail, requeue stuck, enqueue), `Clock`, and `Wakeup` (wait and notify);
   - `worker.py`: `Worker(stage, handler, queue, clock)`. It claims a run, handles it, then advances and notifies, or fails. One run at a time; on SIGTERM it stops cleanly after the current run.
   - `schedule.py`: enqueue with a dedupe key.
4. **`src/etl/infrastructure/`:**
   - `postgres_queue.py`: the claim query, `LISTEN`/`NOTIFY`, requeuing stuck runs;
   - `migrate.py`: applies `migrations/<schema>/*.sql` in order, each inside its own transaction, recorded in `etl.schema_migrations`;
   - `logs.py`: JSON lines on stdout.
5. **`migrations/etl/0001_runs.sql`:** `etl.runs` and `etl.schema_migrations`, with an index for the claim query (`stage, state, available_at`).
6. **Entry points:** `cli.py` gives `pipeline migrate --database jobs` and `pipeline worker <pipeline> <stage>` (`pipeline worker jobs extract`). `bootstrap.py` builds the adapters.
7. **`docs/adr/`:**
   - `0001-postgres-for-pipeline-data.md`
   - `0002-queue-in-postgres-not-a-broker.md`
   - `0003-workers-per-stage.md`
   - `0004-one-database-per-project.md`
   - `0005-parsers-in-code-settings-in-data.md`
   - `0006-own-repository-per-project.md`
   - `0007-fetch-whole-lists-filter-locally.md`

**Tests (written first):**

| File | Cases |
|---|---|
| `pipeline/tests/etl/domain/test_run.py` | Stage order; a test run stops after transform; backoff 1, 5, 25 min; fourth failure is dead; a non-retryable error is dead at once |
| `pipeline/tests/etl/application/test_worker.py` | With a fake queue and clock: success advances and notifies; failure retries with backoff; dead after 3; nothing to claim waits; SIGTERM finishes the current run first |
| `pipeline/tests/etl/infrastructure/test_postgres_queue.py` | On a throwaway database: two workers claiming at once never get the same run (two connections, `SKIP LOCKED`); a `retry` run isn't claimed before `available_at`; a stuck `running` run is requeued after 15 min; the dedupe key refuses a second scheduled run; `NOTIFY` wakes a `LISTEN`ing connection |
| `pipeline/tests/etl/infrastructure/test_migrate.py` | Applies in order; a second run applies nothing; a failing migration leaves no trace |
| `pipeline/tests/test_architecture.py` | Imports point inward; **`etl` never imports `jobtracker`** |

The database tests read `PIPELINE_TEST_DATABASE_URL`, create a fresh database per test session and drop it after. Without the setting they **fail with a message saying how to set it**.

#### Phase 0 results

Built 2026-12-25 at `C:\Users\<you>\Desktop\job-tracker`. `git init` (branch `main`), with no commit yet (commit only when asked) and no remote until the GitHub repository exists.

- `README.md` (what it is, a Mermaid diagram, how to run the tests, "All rights reserved"), `CLAUDE.md`, `.gitignore`, `pipeline/.env.example`.
- `.github/workflows/ci.yml`: Postgres 18 as a service container, Python 3.14, the pipeline's tests. **Not run yet**: it runs on the first push.
- `.claude/skills/cc-feature/SKILL.md`, adapted to this repository.
- This plan and the notes of 2026-12-24 moved here from `discount-tracker` (`docs/updates/`). Their links were fixed; the separate sites plan is linked on GitHub.
- The saved Airbnb responses, kept for phase 2's parser tests: `pipeline/tests/fixtures/airbnb/` holds the two pages of 2026-12-24's search, its payload, and page 1 of the unfiltered list of 2026-12-25 (194 jobs).

**Differed from the plan:**
- `/cc-info` waits for phase 3. It inspects the running app, and nothing runs yet.
- The manual is `docs/job-tracker.md`, started with what phase 1 built.

#### Phase 1 results

Built 2026-12-25, tests first: each test file was run and failed on the missing module before its code was written.

- **Engine:** `pipeline/src/etl/`
  - `domain/run.py`;
  - `application/ports.py`, `worker.py`, `schedule.py`;
  - `infrastructure/postgres_queue.py`, `migrate.py`, `logs.py`, `clock.py`.
- **Migration:** `pipeline/migrations/etl/0001_runs.sql`.
- **The command:** `pipeline/src/pipeline_app/` (`cli.py`, `bootstrap.py`, `settings.py`), with `pipeline migrate --database jobs` and `pipeline worker <pipeline> <stage>`.
- **Decision records:** `docs/adr/0001`–`0007`, and an index.

**Tests:** 49 pass (Python 3.14.2, psycopg 3.3.11, PostgreSQL 18.6):

| File | Tests |
|---|---|
| `tests/etl/domain/test_run.py` | 10 |
| `tests/etl/application/test_worker.py` | 9 |
| `tests/etl/infrastructure/test_postgres_queue.py` | 12 |
| `tests/etl/infrastructure/test_migrate.py` | 4 |
| `tests/etl/infrastructure/test_logs.py` | 1 |
| `tests/etl/test_engine_end_to_end.py` | 1 |
| `tests/test_cli.py` | 5 |
| `tests/test_architecture.py` | 7 |

The queue's tests passed 5 runs in a row, including 6 threads draining 60 runs with no run claimed twice.

**Where the database tests ran:** your `pipeline` role doesn't exist yet (open question 1). So I ran them on a **throwaway PostgreSQL 18.6 cluster I started myself in the session's temporary folder** (`initdb` with trust login for one local user, port 54329), then stopped and deleted it. Your PostgreSQL service and its databases were never touched. `pipeline migrate --database jobs` was also run against it: it applied `etl/0001_runs.sql`, then answered "up to date". `pipeline worker jobs extract` answers "no pipeline named 'jobs' (known: none yet)" until phase 2.

**Found and fixed while testing:** stage times inside `stage_times` (JSONB) came out in the session's time zone (`2026-12-26T05:30:00-07:00`). They're now always UTC with a `Z`, through `etl.utc_iso()` in the migration.

**Differed from the plan:**
- **Retries:** the plan said "after 3 attempts the run is dead", which would never use the 25-minute wait. Corrected: 3 retries (1, 5, 25 minutes), dead on the fourth failure.
- **Stuck runs:** a run whose worker died counts as a failure, so it can go dead too. Otherwise a run that crashes its worker would loop forever.
- **Lost runs:** every update checks that the worker still holds the run (`LostLease`).
- **The worker command** takes the pipeline's name too: `pipeline worker jobs extract`.
- **`etl.schema_migrations`** is created by the migration runner, not by `0001_runs.sql`, since the runner records that file in it.
- **The composition root** is its own package, `pipeline_app`, because it knows both `etl` and `jobtracker` and so can't live in `etl`.

### Phase 2: the job tracker's stages, with Airbnb

At the end of the phase, running `pipeline schedule jobs` and the three workers by hand on the PC fills the local `jobs` database with all of Airbnb's jobs.

1. **`migrations/jobs/0001_jobs.sql`:** `companies`, `raw_responses`, `run_jobs`, `jobs` (with `search_text`).
2. **`src/jobtracker/domain/` (pure):**
   - `models.py`: `Company`, `SourceKind`, `Page`, `JobPosting`.
   - `sources/facetwp.py` and `sources/greenhouse.py`: each builds its requests and turns pages into postings plus the total the source reports; entities decoded, whitespace trimmed.
   - `hosts.py`: whether a URL is allowed for a kind (`https`, the kind's hosts, no IP addresses, no ports, no credentials in the URL).
   - `snapshot.py`: compares a run's postings with the open jobs, giving added, still open (title or location changes recorded) and removed. It handles two special cases:
     - the baseline (a company's first run);
     - "0 jobs where there were some", which marks the company `broken` instead of removing everything.
3. **`src/jobtracker/application/`:**
   - `ports.py`: `JobsRepository`, `HttpClient`;
   - `stages.py`, the three handlers:
     - **extract** fetches every page and saves `raw_responses`;
     - **transform** parses them, checks the count and saves `run_jobs`;
     - **load** applies `snapshot.py` to `jobs` in one transaction;
   - `schedule.py`: a run for each active company;
   - `retention.py`: deletes raw responses older than 90 days.
4. **`src/jobtracker/infrastructure/`:** `postgres_jobs.py`, and `http_client.py` (httpx with the limits above).
5. **Commands:**
   - `pipeline schedule jobs`;
   - `pipeline company add|test|activate|pause`: the review steps from the command line, until phase 6's admin;
   - `pipeline reparse --run N`;
   - `pipeline retention jobs`.
6. **Airbnb, the first company:**
   1. add it with `pipeline company add`: kind `facetwp`, `https://careers.airbnb.com/positions/`, and the payload with every filter emptied, as tested on 2026-12-25;
   2. test it: expect about 194 jobs on 20 pages;
   3. activate it.

**Tests (written first):**

| File | Cases |
|---|---|
| `pipeline/tests/jobtracker/domain/test_facetwp.py` | The saved Airbnb responses (fixtures): postings, ids, titles with `&` and `–` decoded, team, location; the request for page *n*; `total_pages` read; a response without `settings.pager` is an error |
| `pipeline/tests/jobtracker/domain/test_greenhouse.py` | A saved Dropbox response (trimmed): ids, titles, locations, links; total read |
| `pipeline/tests/jobtracker/domain/test_hosts.py` | `https` only; Greenhouse host only for that kind; IPs, `localhost`, ports, `user@host` refused |
| `pipeline/tests/jobtracker/domain/test_snapshot.py` | Baseline; added; removed; reappeared (open again, keeps first seen); changed title; 0 after 194 marks broken and removes nothing |
| `pipeline/tests/jobtracker/application/test_stages.py` | With fakes: a failed page fails extract and saves nothing; a count mismatch fails transform; load is all or nothing; test runs never reach load |
| `pipeline/tests/jobtracker/infrastructure/test_postgres_jobs.py` | On the throwaway database: saving and reading each table; `search_text` folds case and accents; retention deletes only old raw responses |
| `pipeline/tests/jobtracker/test_end_to_end.py` | Scheduler, then the three workers in-process with a mock HTTP transport serving the fixtures: one run ends `done` with baseline rows; a second day without one job marks it removed |

#### Phase 2 results

Built 2026-12-25, tests first. Each test file failed on the missing module before its code was written.

**Built:**
- **Domain** (`jobtracker/domain/`): `models.py`, `pipeline.py`, `sources/facetwp.py`, `sources/greenhouse.py`, `hosts.py`, `snapshot.py`, `days.py`.
- **Application:** `ports.py`, `stages.py`, `companies.py`, `runs.py`.
- **Infrastructure:** `postgres_jobs.py`, `http_client.py`.
- **Migration:** `migrations/jobs/0001_jobs.sql`.
- **Engine additions:** `drain` (every waiting run through every stage in one process) and `RunQueue.restart` (a dead run back to a stage).
- **Commands:** `pipeline drain`, `schedule`, `retention`, `reparse`, and `company add|list|test|activate|pause`.

**Tests:** 134 pass (85 new). New files:
- `tests/jobtracker/domain/`: `test_facetwp.py` 10, `test_greenhouse.py` 7, `test_hosts.py` 14, `test_snapshot.py` 8;
- `tests/jobtracker/application/`: `test_stages.py` 11, `test_companies.py` 4, `test_runs.py` 6;
- `tests/jobtracker/infrastructure/`: `test_postgres_jobs.py` 8, `test_http_client.py` 10;
- `tests/jobtracker/test_end_to_end.py` 1;
- `tests/etl/application/test_drain.py` 2.

Also: `test_postgres_queue.py` +2 (restart), `test_cli.py` +2. As in phase 1, the database tests ran on a throwaway PostgreSQL 18.6 cluster in the session's temporary folder, stopped and deleted after.

**Live, 2026-12-25**, on a scratch database in that cluster (dropped after):

| Step | Result |
|---|---|
| `pipeline company test 1 --here` (Airbnb, every filter emptied) | **194 jobs on 20 pages, matching the 194 Airbnb reports**, in 53 s |
| `pipeline company activate 1`, then `schedule jobs` twice | 1 run added, then 0 (the dedupe key) |
| `pipeline drain jobs` | extract 49,249 ms (20 pages, 2 s apart, 1.29 MB), transform 83 ms, load 96 ms; **194 jobs as the baseline**, 194 `added` events marked baseline |
| Search text | 48 of the 194 titles contain "engineer" (measured when `search_text` still included team, workplace and location; it's titles only since the same day) |
| `pipeline company test 2 --here` (Dropbox, Greenhouse) | **82 jobs on 1 page, matching the 82 Dropbox reports** |

The saved responses are in `pipeline/tests/fixtures/`:
- Airbnb: the 2026-12-24 search's two pages and payload, and page 1 of the unfiltered list (2026-12-25) with its payload;
- Dropbox: the whole list (2026-12-25).

**Differed from the plan:**
- **A new table, `jobs.job_events`:** one row per job added, removed, reopened or changed, per day, with the before and after for changes. It keeps each job's full history. The Changes page and users' "new since" become simple reads, instead of being worked out from `first_seen` and `removed_on`, which lose a job's history once it's reopened.
- **A `workplace` field** ("Live and Work Anywhere", "Hybrid - Be close to an office"). Airbnb shows it on every job. It's stored and shown, but not searched (searches match titles only, your choice the same day).
- **A count mismatch in transform is dead, not retried.** Retrying transform re-reads the same saved pages and would fail the same way. A list that shifted while it was paged gets a fresh start from the next day's run.
- **The HTTP client also refuses a host that *resolves* to a private address,** not only a URL with an IP address in it.
- **`pipeline drain` and `company test --here`** run the stages in one process. Until the server has workers (phase 3), that's how a run is processed on the PC.
- **`reparse`** is limited to dead runs that got past extract. Re-running load on a finished run would count a day twice.
- **Re-activating a broken company doesn't start a new baseline:** its next run is compared with the jobs already known. If the site comes back with the same jobs, nothing is reported as new.
- **Raw responses for Airbnb are 1.3 MB a day,** not about 100 KB: the list is 194 jobs, not 13. 90 days is about 115 MB per company of that size.
- **Dropbox stays a draft.** Phase 6 adds it through the site, as planned.

### Phase 3: on the server

At the end of the phase, the server fetches Airbnb every morning. Needs the shared base (separate sites plan, phase 1).

1. **`scripts/server-setup.sh`** (re-runnable, as root):
   - install `postgresql` from Ubuntu. It listens on the local socket only.
   - create the OS users `pipeline` and `jobs-web`;
   - create the roles and the `jobs` database (peer authentication);
   - create `/etc/job-tracker/pipeline.env` and `/etc/job-tracker/web.env`;
   - install the units and the Caddy file.

   The repository lives at `/srv/job-tracker`.
2. **`deploy/systemd/pipeline-worker@.service`:** `pipeline worker %i` as `pipeline`, with `Restart=always`, `MemoryMax=256M` and the usual sandbox. Enabled for `extract`, `transform` and `load`.
3. **`deploy/systemd/jobs-schedule.service` and `.timer`:** daily at **7:30 AM Eastern** (confirmed 2026-12-25), with `Persistent=true`. It runs `pipeline schedule jobs` and `pipeline retention jobs`, then pings healthchecks.io. A second check reports any `dead` run from the last day.
4. **`scripts/deploy.sh`:** pull, install, run the pipeline's tests, migrate as `pipeline`, then restart the workers. From phase 4 on, it also builds and restarts the website.
5. **`scripts/backup.sh`** and a nightly timer: `pg_dump --format=custom jobs`, keeping the newest 7. The dump holds users' emails from phase 5 on, so the backup folder is `0700` and owned by `pipeline`.
6. **Rollout:** add Airbnb on the server (`pipeline company add`, `test`, `activate`), then start the first run by hand.

**Tests:** checked by running them, with the results recorded here:
- `systemctl status pipeline-worker@*`;
- a run reaching `done`;
- the journal's JSON lines;
- restoring the backup into a scratch database.

#### Phase 3 results

**On the server since 2026-12-26, 2:47 PM Eastern.** How to use it is in the manual, under [Server](../job-tracker.md#server).

Different from the plan above:
- **Units are named `job-tracker-*`** (`job-tracker-worker@extract`, `job-tracker-schedule`), like the server's other projects, not `pipeline-worker@` and `jobs-schedule`.
- **Backups run as their own account, `jobs-backup`,** which can read every table and change none, instead of as `pipeline`. The workers can't touch the backups.
- **The dead-run check is its own command and timer** (`pipeline check jobs`, 9:30 AM). It runs two hours after the schedule, when the retries are over, and also catches a run that never started, a run still waiting and a broken company.
- **The website's account, role, settings and Caddy file wait for phase 4,** since there's nothing to serve yet.
- **`pipeline` may create databases,** because `deploy.sh` runs the tests on the server in a throwaway one.

Checked on the PC:
- 144 tests pass (10 new, for the check);
- on a scratch database made with the server's exact settings: the migrations, search text without accents, a backup that keeps the newest 7, and restoring it into a second database;
- ShellCheck is clean.

Checked on the server:
- `server-setup.sh` twice (the second run changed nothing), then `deploy.sh`: 144 tests in 2.4 s, 2 migrations, three workers running at about 30 MB each. Postgres 18.7 has no network port.
- Airbnb's test read 194 jobs on 20 pages, matching the site. The first scheduled run reached `done`: extract 46 s, transform 62 ms, load 59 ms; 194 jobs, all marked as the baseline. Scheduling again the same day added no run.
- The daily check failed while the run was still going ("Airbnb's run 2 is running at extract") and passed when it was done.
- The backup (504 KB) restored into a scratch database with the same rows and the same checksum over every job.
- `jobs-backup` can read but not delete or create; `pipeline` can't open the backups or the settings file; another account can't connect at all.
- After restarting Postgres, all three workers came back by themselves.
- The other sites answered as before, and nothing else restarted.

Still to see: the first timed backup, schedule and check (2026-12-27).

### Phase 4: the public website — changes, jobs, companies, pipeline

Public and read-only, at `https://jobs.carlcastillo.dev`.

1. **`web/`:** a new Next.js 16 app, with the setup copied from `discount-tracker/web`. A slim top line links back to the portfolio: "A project by Carl Castillo · Portfolio ↗".
2. **`web/lib/routes.ts`:** every path, with a link test that fails on a hand-written one.
3. **`web/core/domain/jobs.ts` (pure):**
   - grouping changes by day;
   - days open;
   - a run's status in words ("Loaded", "Retried 2×, loaded", "Failed: page 7 timed out");
   - stage durations;
   - the status line.
4. **`web/core/application/`:** `getChanges(days, company?)`, `getJobs(filter)`, `getCompanies`, `getRuns(days)`, `getPipelineSummary`.
5. **`web/infrastructure/postgres/PgJobsRepository.ts`:** `pg` (node-postgres), one pool, parameterized queries only. **`config.ts`:** `JOBS_DATABASE_URL`. **`composition.ts`.**
6. **API routes:** `/api/changes`, `/api/jobs`, `/api/companies`, `/api/runs`. Public data, so they answer through `respond()` (`public, max-age=300`).
7. **Pages:** `/` (Changes), `/jobs`, `/companies`, `/pipeline`. See [Design](#design).
8. **Server:**
   - `deploy/systemd/jobs-web.service`: `next start` on 127.0.0.1:3002, as `jobs-web`, `MemoryMax=512M`, sandboxed, with access to `/run/postgresql`;
   - `deploy/job-tracker.caddy`: `jobs.carlcastillo.dev`, the shared snippets, `reverse_proxy 127.0.0.1:3002`.
9. **You, in Cloudflare:** the `/api/` cache rule for `jobs.carlcastillo.dev`.

**Tests (written first):**
- `web/tests/domain/jobs.test.ts`: grouping across midnight Eastern; the baseline isn't "added"; days open; the wording of every run status;
- `web/tests/application/jobsUseCases.test.ts`;
- `web/tests/infrastructure/PgJobsRepository.test.ts`: a throwaway database built from `pipeline/migrations/`;
- `web/tests/api/publicRoutes.test.ts`: parameters, 400s, the cache header;
- `web/tests/architecture.test.ts`, `routes.test.ts`, `links.test.ts`.

Then Impeccable's `critique` on the shell before, and `audit` and `polish` on the new components after.

#### Phase 4 results

**Built, and live at https://jobs.carlcastillo.dev, on 2026-12-26.** How it works is in the manual, under [The website](../job-tracker.md#the-website-web).

Different from the plan above:
- **A search word must start a word of the title.** "engineer" finds "Engineering Manager"; "gine" finds nothing.
- **"Not checked" is its own line.** The plan had only "No changes"; a day the server missed isn't one.
- **Failures are told in fixed words.** The recorded error can hold server addresses and file paths, so it's never published.
- **The company select appears with the second company.** With one there's nothing to choose.
- **Title is the Jobs table's first column,** not Company, because the first column is the one that stays in view on a phone.
- **Removed jobs aren't links:** the posting is gone.
- **`getPipelineSummary` is part of `getRuns`,** since one page shows both.
- **The unit is `job-tracker-web`,** like the others, and the role is `jobs-web`, the same name as its account, so no `pg_ident.conf` map is needed. It reads only the columns the pages show.
- **`scripts/pull-db.ps1`** is new: it copies the server's data to the PC, without the saved pages.

Checked on the PC:
- 131 web tests (the repository's against a throwaway database built from the pipeline's migrations), 144 pipeline tests, type check, lint, build and ShellCheck pass.
- The built site against a copy of the server's data (Airbnb, 194 jobs, one run), and against a throwaway database with 20 made-up days: two companies, a failed run, a retried one, days without a check, 35 changes at once, a broken company.
- In a real browser: searching, sorting, filtering, clearing, losing the connection and trying again, an unknown company, keyboard order, light and dark, and 1280, 390 and 320px wide without sideways scrolling. No console errors.
- Impeccable's detector found nothing.

On the server (2026-12-26, 7:23 PM Eastern, `9c91da9`):
- CI passed on the first push, including the repository's tests with only the website's database rights.
- The first deploy stopped at the website's tests, before the database: vitest saves a token file, and the `pipeline` account has no home to save it in. `deploy.sh` now gives it a temporary folder. The second deploy passed all 144 and 131 tests.
- From outside: the four pages and four API routes answer 200, a one-letter search 400, an unknown page 404, and `http` redirects to `https`. No recorded error or server path is in any answer.
- The role `jobs-web` reads the 194 jobs, and is refused the saved pages and any write.
- In a real browser, at 1280 and 390px: every page loads its data, with no errors and no sideways scrolling.
- The other three sites still answer, and no unit has failed.

Still to do: a Cloudflare cache rule for `/api/` on `jobs.carlcastillo.dev` (answers are `cf-cache-status: DYNAMIC` until then). The site works without it.

### Phase 5: accounts — sign in with Google, saved searches, company requests

Anyone with a Google account can sign in.

1. **Google Cloud (you):** a **new Google Cloud project for the Job Tracker**, apart from the Gmail-reading project, because this sign-in faces the public. It needs:
   - a consent screen, External, **In production**, with the app name "Job Tracker" and home and privacy pages on `jobs.carlcastillo.dev`;
   - scopes `openid email profile` only. These are non-sensitive, so Google doesn't review the app.
   - a web client with `https://jobs.carlcastillo.dev/api/auth/google/callback`, plus `http://localhost:3000/…` for the PC.
2. **`migrations/accounts/0001_users.sql`, `migrations/jobs/0002_searches.sql`:** the tables above, plus the `jobs_web` grants.
3. **Sign-in:**
   - `GoogleIdentity.ts` is copied, with PKCE and nonce checks.
   - Finishing sign-in creates or updates the user by Google's `sub`, not by email, because emails can change. It then creates a session row and sets an opaque `jt_session` cookie: 30 days, `HttpOnly`, `Secure`, `SameSite=Lax`.
   - Signing out deletes the session row.
   - `OWNER_EMAIL` (verified) gets `role = owner`.
   - `core/application/accounts.ts` holds the use cases, and `infrastructure/postgres/PgAccounts.ts` the storage.
4. **My searches** (`/searches`):
   - add a search (query, and every company or some);
   - edit or remove it;
   - each search shows its matching open jobs, and the jobs added or removed in the last 30 days.

   At most 3 searches per user. `web/lib/searchInput.ts` holds the rules for the form and the API.
5. **Request a company** (`/companies`, signed in): name, careers link, an optional note. At most 3 pending. The request's status (Pending, Following since …, Declined) shows on the user's account page.
6. **Account** (`/account`):
   - the user's email;
   - **Sign out everywhere** (deletes all their sessions);
   - **Delete account** (asks once, then deletes as described above).
7. **Privacy page** (`/privacy`):
   - what's stored (Google id, email, name, searches, requests, sessions) and why;
   - the access log (7 days) and journal (14 days), as on pastdiscounts.com;
   - backups (7 days);
   - that nothing is sold or shared;
   - how to delete an account.

   It's needed before anyone signs in, and the Google consent screen links to it.
8. **Routes:**
   - `/api/auth/google`, `/api/auth/google/callback`, `/api/auth/sign-out`;
   - `/api/me`;
   - `/api/me/searches`, `/api/me/requests`;
   - `DELETE /api/me`.

   Each needs a session (401), an `Origin` check on writes (403), and `private, no-store` on every answer. Signed-in users' answers vary by cookie, and Cloudflare caches `/api/`.
9. **Abuse limits:**
   - Cloudflare's free rate-limiting rule on `/api/auth/*` (you, in Cloudflare);
   - the per-user caps above;
   - every input length-checked.

**Tests (written first):**
- `web/tests/application/accounts.test.ts`:
  - a first sign-in creates the user, and the next one updates the same user even if the email changed;
  - only the verified `OWNER_EMAIL` becomes owner;
  - an expired session is refused;
  - signing out everywhere deletes every session;
  - deleting an account removes the user, sessions and searches, and keeps requests anonymized.
- `web/tests/lib/searchInput.test.ts`.
- `web/tests/infrastructure/PgSearchMatch.test.ts`: the match rule (every word, any order, case and accents, titles only; "engineer" matches "Engineering Manager"; a word that's only in the location doesn't match).
- `web/tests/application/searchUseCases.test.ts`: the 4th search is refused; another user's search can't be read, edited or deleted (each query includes the session's user).
- `web/tests/api/privateRoutes.test.ts`: every `/api/me*` and `/api/auth/*` route is `private, no-store`, with 401s and 403s.
- `PgAccounts.test.ts`: the token is stored only as a hash; the `jobs_web` role's grants.

#### Phase 5 results

**Built on 2026-12-26, not deployed yet.** How it works, and how to open sign-in, is in the manual under [Accounts](../job-tracker.md#accounts). The decision is [ADR 0008](../adr/0008-google-sign-in-sessions-in-postgres.md).

Different from the plan above:
- **Sign-in is hidden until the Google settings exist,** so this can be deployed first and opened later.
- **`GET /api/me` answers 200 with nobody in it,** not 401, because every page asks it. The other private routes answer 401.
- **Only the first name is kept.** Sessions have no "last seen" time, because nothing used it.
- **"New since your last visit"** needed two times on the user (`searches_seen_at`, `new_since`). Visits less than an hour apart count as one.
- **Deleting an account also erases the note** on its company requests, since the person wrote it.
- **Each search shows its open jobs in place,** instead of linking to Jobs.
- **My searches is a tab for everyone** once sign-in is open. Signed out, it explains and offers to sign in.
- **There's a sign-in page** (`/sign-in`), which says why a sign-in failed and returns to the page that asked.
- **Files:** the limits are in `lib/search.ts` and the API's checks in `app/api/_lib/params.ts`, not `lib/searchInput.ts`. The match rule is tested in the repositories' tests, not `PgSearchMatch.test.ts`.
- **`SIGN_IN_SECRET` is made by `server-setup.sh`,** so nobody has to invent or copy it.

New tests: `accounts` (9), `searchUseCases` (7), `PgAccounts` (7), `PgSearches` (11), `GoogleIdentity` (9), `HmacSigner` (4), `privateRoutes` and `cookies` for the website; `test_account_tables.py` (9) for the tables.

Checked on the PC:
- 236 web tests, 153 pipeline tests, type check, lint, build and ShellCheck pass.
- The built site in a real browser, with a stand-in for Google and a throwaway database: signing in, cancelling, saving a search from Jobs through sign-in, what's new, editing, removing, the limit of 3, company requests, a session ended elsewhere, a second person who can't see or touch the first one's searches, signing out and deleting an account.
- Light and dark, and 1280, 390 and 320px wide without sideways scrolling. Impeccable's detector found nothing after its two notes on the privacy page's line length were fixed.

Not checked yet: signing in with the real Google, and the website's new database rights, which only CI and the server test.

### Phase 6: your admin — reviewing requests, testing and activating companies

Visible only to you (`role = owner`), at `/admin`.

1. **Requests:** pending requests (name, link, note, who asked, when), each with **Set up** (opens the company form, filled in) and **Decline** (with an optional reason the requester sees).
2. **Company form:**
   - fields: Name, Careers link, Source kind (native select), URL, Payload (JSON, in a monospace field);
   - **Test**: a dry run through the real workers. The panel follows the run ("Fetching page 7 of 20…"), then shows "194 jobs on 20 pages, matches the 194 Airbnb reports" and the parsed jobs;
   - **Activate** appears only after that. It starts the baseline and marks the request accepted.
3. **Companies:** each company's status (Draft, Active, Paused, Broken, with the reason in words) and its last runs, with **Pause** and **Test again**.
4. **Use cases:** `setUpCompany`, `requestTest` (calls `jobs.request_test_run`), `getTestResult`, `activateCompany` (only after a finished test), `pauseCompany`, `declineRequest`.
5. **Dropbox** becomes the first company added this way: you request it as a user, then set it up as owner. That's the review process's first real use.

**Tests (written first):**
- `web/tests/application/adminUseCases.test.ts`:
  - a user (not the owner) gets 403 on every admin use case;
  - activating is refused without a finished test;
  - activating accepts the request;
  - a broken company can be re-tested and re-activated, which starts a new baseline.
- `web/tests/lib/companyInput.test.ts`: the same host rules as `hosts.py`.
- `web/tests/api/adminRoutes.test.ts`: 401, 403 for a user, 400, `private, no-store`.
- In `PgJobsRepository.test.ts`: the `jobs_web` role can't write `etl.runs` directly.

## Design

The original brief came from Impeccable's `shape` pass on 2026-12-25, inside the existing visual system "The Price Ledger", which this repository copies into its own `DESIGN.md`. I **revised it by hand the same day** for the separate site and for accounts. Impeccable's `critique` runs on each surface before its phase is built. Your answers that shaped it:
- users see **what changed**;
- users have **saved searches, checked daily**;
- users **request companies, and you approve them**;
- **the pipeline is public and searches are private**.

**Job and audience.** Three visitors:
- **A hiring manager or engineer** coming from the portfolio (**Read** mode). They want to see a real system doing real work, and how it's built.
- **A job seeker** with an account (**Operate** mode). Every few days they glance at what's new for their searches.
- **You** (**Operate**): the same, plus reviewing requests and setting up companies now and then.

Signed out, everyone lands on Changes; signed in, on My searches.

**Outcome and proof.**
- **A job seeker:** in five seconds, sees "3 new jobs for your searches since Tuesday".
- **A visitor:** in a minute, understands that a scheduled, retried, multi-stage pipeline produced every row.

The proof is real data: real companies, real runs with real durations, a real retry when one happens. No sample data.

**Direction.** The ledger: hairline rules, neutrals, tabular figures. One new idea is the **pipeline row**: the four stages (Schedule → Fetch → Parse → Load) as a ledger row of four columns, each with its last run's duration and count ("Fetch · 20 pages · 41 s"), joined by thin arrows in Axis Gray. No color coding: a failed stage says "Failed" in Ink, weight 500 (Alert Red stays off small text).

**Structure.**

| Tab (address) | Who | What |
|---|---|---|
| **Changes** (`/`) | everyone | The status line ("Checked this morning at 7:31 AM · 2 companies · all runs loaded", or what failed). Then the last 30 days, newest first, as day headings over one-line rows. A row shows an **Added** or **Removed** tag, the title as a link to the posting, the company, the location, and "open 12 days" on removed jobs. A day without changes collapses to "No changes Dec 23–24". A baseline day reads "Started following Airbnb: 194 open jobs". A company select narrows the view. |
| **Jobs** (`/jobs`) | everyone | The sortable table: Company, Title, Team, Location, First seen, Days open. An **Open / Removed** segmented toggle, a company select, and a text filter (the same match rule as saved searches, so signed-out visitors can try it; "Save this search" prompts sign-in). |
| **Companies** (`/companies`) | everyone | Each company followed: open jobs, following since, last run. Signed in: **Request a company**. |
| **Pipeline** (`/pipeline`) | everyone | The pipeline row; the runs table (date, company, outcome in words, attempts, each stage's duration, pages, jobs parsed, +added / −removed); a "How it works" method disclosure linking the decision records and the code. |
| **My searches** (`/searches`) | signed in | Each saved search as a section: its query and companies, "**3 new** since your last visit · 12 open", then its added and removed rows (the same rows as Changes) and a link to its open jobs. **Add search**: Query, Companies (every company, or chosen ones), **Save**. The empty state explains, then shows the form. |
| **Account** (`/account`) | signed in | Email, your requests and their status, **Sign out everywhere**, **Delete account**. |
| **Admin** (`/admin`) | you | Requests, then Companies, then the company form and the test panel (phase 6). Payload is the one monospace field, because it's code. |

The header shows **Sign in** when signed out. When signed in, it shows the user's first name and a **Sign out** link, and **Admin** for you.

**States and ranges.**
- **Ranges:** 1–20 companies; 10–300 open jobs each (Airbnb 194, Dropbox 82); 0–20 changes a day; 0–3 searches a user.
- **States to design:**
  - no runs yet;
  - a baseline day, and a day with no changes;
  - a run retrying, a dead run, a broken company;
  - a search with no matches ("No open jobs match yet. We'll show them here when they appear.");
  - the 3-search limit;
  - a pending, accepted or declined request;
  - a test still running after a minute;
  - a failed test;
  - signed out on a private page (sign-in prompt, then back to that page);
  - loading;
  - an API error (Ink on Wash, not red);
  - long titles (wrap to two lines, never truncate a job title).

**Interaction and layout.**
- Tabs are links, so every view has an address.
- Sign-in returns to the page that started it. The return path is checked against the site's own routes, so it can't redirect elsewhere.
- Tables are the accessible equivalent of the pipeline row.
- Under 640px the pipeline row stacks, and tables scroll sideways with the first column fixed.
- Nothing polls except an open test panel.

**Boundaries and anti-goals.** No stat-card dashboard, no status colors, no live counters, no pipeline animation, no social features (no sharing searches, no profiles).

**For the builder:** copy and reuse the tab pattern, the one-line rows, the sortable table, the segmented toggle, tags, the method disclosure, and the calculator's form fields and status line. `DESIGN.md` gains the pipeline row, the change row, the saved-search section and the test panel as they're built.

## Rollout

1. **Phase 0:** you create the empty public repository `job-tracker` on GitHub. I can start locally before it exists.
2. **On the PC, before phase 1's database tests:** you run the one-line role command (open question 1), then put the connection strings in `pipeline/.env` and `web/.env.local`.
3. **With phase 3's deploy:**
   1. clone to `/srv/job-tracker`;
   2. run `server-setup.sh`;
   3. run `deploy.sh`;
   4. add, test and activate Airbnb;
   5. start the first run by hand and check it reaches `done`.
4. **Phase 4:** you add the `/api/` cache rule in Cloudflare; the portfolio's Job Tracker page drops "Being built".
5. **Phase 5:** you create the Google Cloud project and its web client, and add the rate-limiting rule in Cloudflare. The sign-in settings and `OWNER_EMAIL` go in `/etc/job-tracker/web.env`. Then deploy.
6. **Phase 6:** deploy, then request Dropbox and set it up.

## Docs to update

In the new repository:
- `docs/job-tracker.md` becomes the manual: what it shows, the pipeline, the tables, accounts and privacy, the files, the commands, the server, the timer, troubleshooting, the backups;
- `README.md` and its diagram;
- `CLAUDE.md`, `PRODUCT.md`, `DESIGN.md`;
- `docs/adr/`.

In `discount-tracker`: a pointer from `docs/job-tracker.md` once the notes move.

## Decisions

- **Its own repository and site,** your choice (2026-12-25). The website and the pipeline share a repository because they share a schema.
- **Fetch each company's whole list; users' searches filter on our side** (2026-12-25, after Airbnb's unfiltered list came back as 194 jobs on 20 pages). One run per company a day serves every user. Users never cause requests to another site. A new search has results at once. A search per user per company sent to the source was turned down: it multiplies requests to the companies and lets strangers drive the server's traffic.
- **Sign in with Google only,** your choice. No passwords to hash, reset or leak, and no email-sending service. Users are keyed by Google's `sub`.
- **Sessions in Postgres, not a stateless signed cookie** (the calculator's way). With many users, sessions must be revocable (sign out everywhere, deleting an account), and the database stores only token hashes.
- **Users request companies, you approve,** your choice. Users never supply what the workers fetch.
- **The pipeline is public and searches are private,** your choice. Job postings are public already; who's looking for what isn't.
- **A separate Google Cloud project for this sign-in.** The public consent screen carries this site's name and privacy page, and stays apart from the Gmail-reading app's unverified status.
- **Postgres,** with three schemas (`etl`, `jobs`, `accounts`). It's the enterprise standard, and the design uses what SQLite can't do: `FOR UPDATE SKIP LOCKED`, `LISTEN/NOTIFY`, least-privilege roles, `JSONB`, generated columns.
- **A queue in Postgres, not RabbitMQ or Kafka.** A broker was turned down as résumé-driven at this scale; the decision record says when one would be worth it.
- **A worker per stage, not one script,** sharing one database by design. These aren't microservices with their own databases.
- **One database per project on one Postgres server.**
- **The engine (`etl`) knows nothing about jobs,** enforced by the architecture test.
- **Python for the pipeline,** your choice. The site starts a test by asking the database for a test run, so nothing is parsed twice in two languages.
- **Parsers in code, settings in data.**
- **Raw responses kept 90 days,** so a parser fix can re-read them.
- **Tests that need Postgres fail with instructions when it's missing.** CI provides Postgres.
- **No email digest yet.** It would need an email-sending service and unsubscribe handling. It fits later as a fourth stage, `notify`.
- **All rights reserved, no license file,** your choice (2026-12-25). Visitors can read the code; reusing it needs your permission. GitHub's terms still let anyone view and fork it on GitHub.

## Open questions

1. **Your local Postgres's `postgres` password.** I don't have it and shouldn't. Before phase 1's database tests, run this once in PowerShell (it asks for the password):
   ```powershell
   & "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -c "CREATE ROLE pipeline LOGIN CREATEDB PASSWORD 'choose-one';" -c "CREATE DATABASE jobs OWNER pipeline;"
   ```
   Then put `postgresql://pipeline:<password>@localhost:5432/jobs` in `pipeline/.env` and `web/.env.local` (both gitignored).
Answered 2026-12-25: searches match **titles only**; **3 saved searches** per user for now.
