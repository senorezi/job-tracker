# 0001. Postgres for the pipeline's data

Status: accepted, 2026-12-25

## Context

The pipeline needs a run log that several processes update at once, a queue they claim work from without stepping on each other, a way to wake each other, and, from phase 5 on, user accounts that the website writes while the workers write jobs. The author's other projects use SQLite, which allows one writer at a time and has no row locks, notifications or roles.

## Decision

Postgres 18, from Ubuntu's packages, on the same server as the sites. The design relies on what it has and SQLite doesn't: `SELECT … FOR UPDATE SKIP LOCKED` to claim work, `LISTEN`/`NOTIFY` to wake workers, roles with least privilege (the website can't write the run log), `JSONB` for per-stage times and stats, generated columns and trigram indexes for search.

## Consequences

- One more service to run, back up (`pg_dump`, nightly) and upgrade.
- Tests that touch the database need a real Postgres. They create a throwaway database per test session; CI runs a Postgres service container.
- Past Discounts and the Dividend Tracker stay on SQLite. They have one writer each, and moving them would be churn, not skill. (2026-12-28: Past Discounts has since moved to Postgres, on the same server, so the shared base now installs it. The Dividend Tracker is still on SQLite.)
