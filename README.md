# Job Tracker

Follows companies' careers sites. Every morning it records every job each company lists, and notices which jobs appeared and which were taken down. People sign in with Google, save searches ("Systems Engineer" at Airbnb), and see what's new for them.

It's a portfolio project, built the way a production data pipeline would be, sized for one server: a reusable ETL engine on Postgres, one worker process per stage, a queue with retries and dead letters, and a run log that the site shows in public.

**Status (2026-12-26):** the pipeline runs on the server every morning, following Airbnb (194 open jobs on the first day). The website is live at https://jobs.carlcastillo.dev. Accounts and saved searches are built, and open once the server has its Google settings; see [the plan](docs/updates/2026-12-25-job-tracker-plan.md).

## How it works

```mermaid
flowchart LR
    T["job-tracker-schedule.timer<br/>7:30 AM Eastern"] -->|one run per company| Q[("etl.runs<br/>Postgres")]
    Q -->|claim| E["extract worker<br/>fetch every page"]
    E -->|NOTIFY| Q
    Q -->|claim| X["transform worker<br/>parse, check the count"]
    X -->|NOTIFY| Q
    Q -->|claim| L["load worker<br/>compare with yesterday"]
    L --> J[("jobs.jobs")]
    J --> W["website<br/>changes, jobs, pipeline,<br/>your saved searches"]
    Q --> W
```

- **A run** is one company on one day. It moves through `extract`, `transform` and `load`, then `done`.
- **Workers** are separate processes, one per stage. They claim work with `FOR UPDATE SKIP LOCKED`, so two never take the same run, and wake each other with `LISTEN`/`NOTIFY`.
- **Failures** retry after 1, 5 and 25 minutes, then the run is dead (the dead letter) and waits for a person. A worker that dies mid-run counts as a failure.
- **Searches** are filters over the collected jobs, so a user's search never sends a request to a company's site.
- **Accounts** use Google, so there are no passwords. Sessions are rows in Postgres that can be ended at any time, and the database holds only a hash of each session's token.

The reasoning behind each choice is in [the decision records](docs/adr/README.md).

## Repository

| Folder | What |
|---|---|
| `pipeline/src/etl/` | The reusable engine: runs, the queue, retries, the worker loop, migrations, logs. It knows nothing about jobs. |
| `pipeline/src/jobtracker/` | The Job Tracker's stages and source kinds (phase 2) |
| `pipeline/src/pipeline_app/` | The `pipeline` command and the composition root |
| `pipeline/migrations/` | SQL migrations, one folder per schema |
| `web/` | The website: the public pages, accounts and saved searches |
| `deploy/`, `scripts/` | The server: systemd units, and the setup, deploy and backup scripts |
| `docs/` | [The manual](docs/job-tracker.md), [decision records](docs/adr/README.md), [plans](docs/updates/) |

## Run the tests

Needs Python 3.12+ and Postgres (16 or later). From the repository root:

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -e "./pipeline[dev]"
copy pipeline\.env.example pipeline\.env    # then fill in the connection settings
cd pipeline; ..\.venv\Scripts\python -m pytest
```

The database tests create a throwaway database for each run and drop it afterwards.

---

Copyright © 2026 Carl Castillo. All rights reserved. The code is public to read; it isn't licensed for reuse.
