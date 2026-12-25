# 0003. One worker process per stage

Status: accepted, 2026-12-25

## Context

The work is extract (fetch every page), transform (parse and check the count) and load (compare with the last snapshot). It could be one script run by a timer.

## Decision

Each stage is its own long-running process, a systemd template unit `pipeline-worker@<stage>`, all built from the same code. They never call each other; they share only the database. A timer only schedules runs.

## Consequences

- A slow site holds up only the fetcher; parsing and loading keep going for other companies.
- A parser fix can re-run transform and load from stored responses without fetching again.
- Each stage restarts, deploys and scales on its own (two fetchers is one more unit instance).
- These are not microservices: they share one database and one codebase by design, which keeps a run's stages in one transaction model and one deploy.
