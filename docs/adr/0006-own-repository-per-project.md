# 0006. Each portfolio project has its own repository

Status: accepted, 2026-12-25

## Context

The Job Tracker was first planned as a third project inside the Past Discounts repository's website. The portfolio exists to show how each project is built.

## Decision

Four projects, four public repositories and four sites on one server: the portfolio (the hub, with diagrams and links), Past Discounts, the Dividend Tracker and the Job Tracker. The Job Tracker's pipeline and website share this repository because they share a schema: one pull request changes both, and CI tests both.

## Consequences

- Each project has its own README, decision records, CI and deploy, and a deploy of one can't break another.
- Shared pieces (Google sign-in, response helpers, design tokens) are copied, not published as a package; a package for four small repositories is more upkeep than the copies.
- The server's shared base (Caddy's site files, the firewall, swap) lives in the portfolio repository.
