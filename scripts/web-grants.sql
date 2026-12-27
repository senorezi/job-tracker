-- What the website may read. Run by deploy.sh as pipeline, which owns the tables, after
-- each migration; the role itself comes from server-setup.sql. Safe to repeat: it takes
-- everything back first, so a line removed here is a right removed there.
--
-- Left out on purpose: how a company is fetched (url, payload), which worker holds a run
-- (locked_by), the saved pages (raw_responses) and what each run parsed (run_jobs).
-- The website's tests run with exactly these rights in CI (web/tests/support/database.ts).
BEGIN;
REVOKE ALL ON ALL TABLES IN SCHEMA etl, jobs FROM "jobs-web";
GRANT USAGE ON SCHEMA etl, jobs TO "jobs-web";
GRANT SELECT (id, pipeline, subject_id, mode, stage, state, attempts, last_error, stage_times, stats,
              created_at, finished_at) ON etl.runs TO "jobs-web";
GRANT SELECT (id, name, careers_url, status) ON jobs.companies TO "jobs-web";
GRANT SELECT ON jobs.jobs, jobs.job_events TO "jobs-web";
COMMIT;
