-- Run by server-setup.sh as postgres. Safe to repeat: each part is made only if missing.
-- No passwords: every role connects over the local socket as the system account of the
-- same name (Ubuntu's default pg_hba.conf: "local all all peer").

-- The pipeline owns the database and every schema in it. CREATEDB is for the tests, which
-- deploy.sh runs in a throwaway database next to it.
SELECT 'CREATE ROLE pipeline LOGIN CREATEDB'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'pipeline') \gexec

-- The nightly backup reads every table and changes none.
SELECT 'CREATE ROLE "jobs-backup" LOGIN'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'jobs-backup') \gexec
GRANT pg_read_all_data TO "jobs-backup";

-- The website. What it may read and write is in web-grants.sql, once the tables exist. Its
-- transactions are read-only unless they say otherwise, and a query over 5 seconds is cancelled.
SELECT 'CREATE ROLE "jobs-web" LOGIN CONNECTION LIMIT 10'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'jobs-web') \gexec
ALTER ROLE "jobs-web" SET default_transaction_read_only = on;
ALTER ROLE "jobs-web" SET statement_timeout = '5s';

-- Postgres's own C.UTF-8, not the operating system's: an Ubuntu upgrade can change how the
-- system sorts text, which would corrupt the indexes on text columns.
SELECT $$CREATE DATABASE jobs OWNER pipeline TEMPLATE template0 ENCODING 'UTF8'
         LOCALE_PROVIDER builtin BUILTIN_LOCALE 'C.UTF-8' LC_COLLATE 'C' LC_CTYPE 'C'$$
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'jobs') \gexec

-- Only the accounts named here may connect.
REVOKE ALL ON DATABASE jobs FROM PUBLIC;
GRANT CONNECT ON DATABASE jobs TO "jobs-backup", "jobs-web";
