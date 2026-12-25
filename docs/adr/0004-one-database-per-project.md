# 0004. One database per project on one Postgres server

Status: accepted, 2026-12-25

## Context

The engine (`etl`) is meant to be reused by later ETL projects. Each project could share one database, have its own database, or have its own Postgres server.

## Decision

One Postgres server on the VPS, one database per project (`jobs` now). Each database holds the engine's `etl` schema and the project's own schemas.

## Consequences

- Separate roles, grants and backups per project, and a project can be dropped without touching another.
- One server's memory and upkeep, not one per project. A second server only if a project ever needs isolation or scale the first can't give.
- The engine's migrations run in every pipeline database; `pipeline migrate --database <name>` applies them with the project's own.
