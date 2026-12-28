# Job Tracker

Follows companies' careers sites daily, records every job, and shows what appeared and what was taken down. People sign in with Google and save searches. One of four portfolio projects (the portfolio, Past Discounts, the Dividend Tracker, this), each in its own public repository, all on one Hostinger server. The site is https://jobs.carlcastillo.dev. Signing in stays hidden until the server has its Google settings.

**Read [docs/job-tracker.md](docs/job-tracker.md) before changing anything non-trivial.** It's the manual. Plans and results for changes are in [docs/updates/](docs/updates/), one file per change; the current plan is [docs/updates/2026-12-25-job-tracker-plan.md](docs/updates/2026-12-25-job-tracker-plan.md). Decisions are in [docs/adr/](docs/adr/README.md): a change that reverses one needs a new record. To plan a feature, the user runs `/cc-feature`.

## Layout

- `pipeline/`: Python. `src/etl/` is the reusable ETL engine (it must never import `jobtracker`); `src/jobtracker/` the Job Tracker's stages and source kinds; `src/pipeline_app/` the `pipeline` command and composition root; `migrations/<schema>/NNNN_name.sql`.
- `web/`: the Next.js 16 site (`core/domain/`, `core/application/`, `infrastructure/`, `app/` with the pages, `composition.ts`). It reads the same Postgres database, and writes only accounts, sessions, saved searches and company requests (`writing()` in `pool.ts`). Links go through `web/lib/routes.ts`. Its repository tests build their database from `pipeline/migrations/`, so a schema change in Python must be matched in `web/`, and a newly read or written column or table added to `scripts/web-grants.sql`. Read [web/AGENTS.md](web/AGENTS.md) before writing web code: this Next.js version differs from what you know.
- `deploy/`, `scripts/`: systemd units, the website's Caddy file, the setup, deploy and backup scripts, and `pull-db.ps1`, which copies the server's database to the PC. The server's shared base (Postgres, Caddy's main config, firewall) is in the `carl-castillo-portfolio` repository.
- `pipeline/.env`, `web/.env.local`: database URLs and sign-in secrets. Private and gitignored; never print or commit them.

## Architecture

Clean architecture: imports point inward (domain ← application ← infrastructure ← entry points), use cases receive their adapters, tests use fakes instead of Postgres or HTTP where they can. `pipeline/tests/test_architecture.py` enforces this. Parsing careers sites is code (one source kind per platform); a company is a row.

## Tests

```powershell
cd pipeline; ..\.venv\Scripts\python -m pytest
cd web; npm test; npx tsc --noEmit; npm run lint; npm run build   # from a path starting with capital C:
```

Both sides' database tests need `PIPELINE_TEST_DATABASE_URL` (environment or `pipeline/.env`); they create and drop a throwaway database and fail, not skip, without it.

## Rules

- What a run recorded about a failure can name the server's insides: the website shows only `publicReason()` (`web/core/domain/runs.ts`).
- Don't start, restart or probe the `web/` dev server. The user runs it.
- Fetch politely: one request at a time per host, 2 seconds apart, a generic User-Agent with nothing about the user in it. The workers enforce each source kind's allowed hosts; users never supply what the workers fetch.
- Users' data (emails, searches) is private: every response carrying it is `private, no-store`, and every query on it is scoped to the session's user. Routes about a person go through `asPerson` (`web/app/api/_lib/person.ts`). Never log emails, tokens or searches. When what's stored or how long it's kept changes, update `web/app/privacy/page.tsx`.
- For UI changes, use the Impeccable skill on the specific component (critique before, audit and polish after), if it's installed. No live mode, no dev server. Read `PRODUCT.md` and `DESIGN.md` first.
- When code changes, update the matching section of `docs/job-tracker.md` in the same change, and the plan's results.
- The repository is public with no license (all rights reserved): don't add a license file.
- Commit only when asked.
