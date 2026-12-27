-- What the website may read and write. Run by deploy.sh as pipeline, which owns the tables,
-- after each migration; the role itself comes from server-setup.sql. Safe to repeat: it takes
-- everything back first, so a line removed here is a right removed there.
--
-- Left out on purpose: how a company is fetched (url, payload), which worker holds a run
-- (locked_by), the saved pages (raw_responses) and what each run parsed (run_jobs). And it
-- can't write anything the pipeline collected, or decide a company request.
-- The website's tests run with exactly these rights in CI (web/tests/support/database.ts).
BEGIN;
REVOKE ALL ON ALL TABLES IN SCHEMA etl, jobs, accounts FROM "jobs-web";
GRANT USAGE ON SCHEMA etl, jobs, accounts TO "jobs-web";

-- What the pipeline collected: read only
GRANT SELECT (id, pipeline, subject_id, mode, stage, state, attempts, last_error, stage_times, stats,
              created_at, finished_at) ON etl.runs TO "jobs-web";
GRANT SELECT (id, name, careers_url, status) ON jobs.companies TO "jobs-web";
GRANT SELECT ON jobs.jobs, jobs.job_events TO "jobs-web";

-- Accounts, and what people ask for
GRANT SELECT, DELETE ON accounts.users, accounts.sessions, jobs.saved_searches TO "jobs-web";
GRANT INSERT (google_sub, email, name, role) ON accounts.users TO "jobs-web";
GRANT UPDATE (email, name, role, searches_seen_at, new_since) ON accounts.users TO "jobs-web";
GRANT INSERT (token_hash, user_id, expires_at) ON accounts.sessions TO "jobs-web";
GRANT INSERT (user_id, query, company_ids), UPDATE (query, company_ids) ON jobs.saved_searches TO "jobs-web";
GRANT SELECT, INSERT (user_id, name, careers_url, note), UPDATE (note) ON jobs.company_requests TO "jobs-web";
COMMIT;
