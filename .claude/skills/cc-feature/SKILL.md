---
name: cc-feature
description: Plan and build a feature in the Job Tracker: the ETL engine, the job tracker's stages and source kinds, the database, the website, or the server. Reads docs/job-tracker.md for context, writes a plan to docs/updates/, then after approval builds it test-first, runs every check and updates every affected markdown file.
argument-hint: <describe the feature>
disable-model-invocation: true
---

# Feature for the Job Tracker

The feature to plan: **$ARGUMENTS**

If that's empty, ask what the feature is and stop.

The repository has these parts, and a feature can touch any of them. Say in the plan which:

- **The engine** (`pipeline/src/etl/`): runs, the queue, retries, workers, migrations, logs. Reusable by other ETL projects, so it must never import `jobtracker`.
- **The Job Tracker's pipeline** (`pipeline/src/jobtracker/`): source kinds (one per careers platform), the extract, transform and load stages, scheduling, retention.
- **The database** (`pipeline/migrations/<schema>/`): schemas `etl`, `jobs`, `accounts`.
- **The website** (`web/`): public pages, accounts and saved searches; the owner's admin from phase 6.
- **The server** (`deploy/`, `scripts/`, from phase 3).

There are two stages. **Stage 1 always ends with a written plan and a stop.** Start Stage 2 only after the user approves the plan in a later message.

## Stage 1: Plan

1. **Read `docs/job-tracker.md` in full**, and the decision records in `docs/adr/` that touch the area. A plan that goes against a decision record says so and proposes a new record.
2. **Read related earlier plans** in `docs/updates/`.
3. **Read the code that would change,** and the tests next to it. For web code, read `web/AGENTS.md` first: this Next.js version differs from what you know.
4. **Check against real data when the feature depends on it:** read-only queries on the local `jobs` database, or one polite request to a careers site (a generic User-Agent, nothing about the user). Give numbers with the date.
5. **If the feature changes the UI,** run Impeccable on the target component (`critique` for a change, `shape` for something new), and put what it finds in the plan's Design section.
6. **Write the plan** to `docs/updates/YYYY-MM-DD-<short-kebab-name>-plan.md`: a Status table of phases, Goal, What the investigation found, Plan (phases, each with its tests written first), Design (UI only), Rollout, Docs to update, Decisions, Open questions, Files to change. Plain language, short sentences, absolute dates, real numbers.
7. **Report and stop.** Link the plan, summarize it in a few lines, list the open questions.

## Stage 2: Build (after approval)

A phase is done when **the code does what the plan says, tests cover it and pass, every check passes, and every markdown file describing the behavior says what's true now.**

1. **One phase at a time,** keeping the architecture rules (`pipeline/tests/test_architecture.py`).
2. **Tests first.** Watch the new ones fail for the right reason, then write the code.
3. **Run every check** and report the results as they are:
   - `cd pipeline; ..\.venv\Scripts\python -m pytest` (the database tests need `PIPELINE_TEST_DATABASE_URL`; they fail, not skip, without it)
   - in `web/` (from a path starting with capital `C:`): `npm test`, `npx tsc --noEmit`, `npm run lint`, and `npm run build` when routes, config or server code changed
4. **UI phases:** Impeccable's `audit` and `polish` on the components touched. No live mode; no dev server (the user runs it).
5. **Update the plan:** the phase's Status row, and a `### Phase N results` section: what was built, tests by file, check results with counts, anything that differed from the plan.
6. **Update the docs** in the same change: `docs/job-tracker.md` (the section the code belongs to), `README.md` when the status or the diagram changes, `CLAUDE.md` when the layout, commands or rules change, a new decision record when a decision is made or reversed.
7. **Report** what changed, the tests and every check's result, every markdown file updated, and rollout steps. Commit only when asked.

## Where tests go

| Code | Tests | How |
|---|---|---|
| `pipeline/src/*/domain/` | `pipeline/tests/*/domain/` | Pure functions, no I/O |
| `pipeline/src/*/application/` | `pipeline/tests/*/application/` | The fakes in `fakes.py`; no Postgres, no HTTP |
| `pipeline/src/*/infrastructure/` | `pipeline/tests/*/infrastructure/` | The throwaway database (`connect`, `migrated_url` fixtures); httpx's mock transport for HTTP |
| Source kinds | `pipeline/tests/jobtracker/domain/` | Saved real responses in `tests/fixtures/<company>/`, dated |
| `web/` | `web/tests/` | Pure functions, fake repositories, a throwaway database built from `pipeline/migrations/` |

## Standing rules

- Don't start, restart or probe the `web/` dev server.
- Fetch politely (one request at a time per host, 2 seconds apart, a generic User-Agent). Users never supply what the workers fetch; only the owner turns a request into a company.
- Users' data is private: `private, no-store` on every response carrying it, every query scoped to the session's user, nothing about users in logs.
- Never print or commit `pipeline/.env`, `web/.env.local` or anything from `/etc/job-tracker/`.
