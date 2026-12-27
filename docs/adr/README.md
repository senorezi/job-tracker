# Architecture decision records

One short file per decision that shapes the system: the context, the decision, and what follows from it. A decision that changes later gets a new record that supersedes the old one; old records aren't rewritten.

| # | Decision | Status |
|---|---|---|
| [0001](0001-postgres-for-pipeline-data.md) | Postgres for the pipeline's data | Accepted 2026-12-25 |
| [0002](0002-queue-in-postgres-not-a-broker.md) | The work queue lives in Postgres, not a message broker | Accepted 2026-12-25 |
| [0003](0003-workers-per-stage.md) | One worker process per stage | Accepted 2026-12-25 |
| [0004](0004-one-database-per-project.md) | One database per project on one Postgres server | Accepted 2026-12-25 |
| [0005](0005-parsers-in-code-settings-in-data.md) | Parsers in code, settings in data | Accepted 2026-12-25 |
| [0006](0006-own-repository-per-project.md) | Each portfolio project has its own repository | Accepted 2026-12-25 |
| [0007](0007-fetch-whole-lists-filter-locally.md) | Fetch each company's whole job list; filter users' searches locally | Accepted 2026-12-25 |
| [0008](0008-google-sign-in-sessions-in-postgres.md) | Sign in with Google; sessions in Postgres | Accepted 2026-12-26 |
