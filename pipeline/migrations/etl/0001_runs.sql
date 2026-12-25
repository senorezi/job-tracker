-- The engine's run log and queue. Every pipeline's database has this schema.
-- etl.schema_migrations is created by the migration runner itself (it records this file).

CREATE SCHEMA IF NOT EXISTS etl;

CREATE TABLE etl.runs (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pipeline      TEXT NOT NULL,                     -- 'jobs'
    subject_id    BIGINT NOT NULL,                   -- what the run is about (a company)
    mode          TEXT NOT NULL CHECK (mode IN ('scheduled', 'test')),
    dedupe_key    TEXT UNIQUE,                       -- one scheduled run per subject per day
    stage         TEXT NOT NULL,                     -- a stage name, or 'done'
    state         TEXT NOT NULL CHECK (state IN ('ready', 'running', 'retry', 'dead', 'done')),
    attempts      INT NOT NULL DEFAULT 0 CHECK (attempts >= 0),   -- failures in the current stage
    available_at  TIMESTAMPTZ NOT NULL DEFAULT now(),             -- a retry waits until then
    locked_by     TEXT,                              -- the worker holding a running run
    locked_at     TIMESTAMPTZ,
    last_error    TEXT,
    stage_times   JSONB NOT NULL DEFAULT '{}',       -- {"extract": {"started", "finished", "attempts"}}
    stats         JSONB NOT NULL DEFAULT '{}',       -- {"pages": 20, "parsed": 194, "added": 2}
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at   TIMESTAMPTZ,
    CHECK ((stage = 'done') = (state = 'done')),
    CHECK ((state = 'done') = (finished_at IS NOT NULL)),
    CHECK ((state = 'running') = (locked_by IS NOT NULL AND locked_at IS NOT NULL))
);

-- Times inside JSONB are text: always UTC with a Z, whatever the session's time zone.
CREATE FUNCTION etl.utc_iso(t TIMESTAMPTZ) RETURNS TEXT
    LANGUAGE sql IMMUTABLE STRICT
    RETURN to_char(t AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');

-- The claim query: the oldest claimable run of one stage.
CREATE INDEX runs_claimable ON etl.runs (pipeline, stage, available_at, id)
    WHERE state IN ('ready', 'retry');

-- Finding runs whose worker died.
CREATE INDEX runs_running ON etl.runs (locked_at) WHERE state = 'running';

-- The Pipeline page: recent runs, newest first.
CREATE INDEX runs_recent ON etl.runs (pipeline, created_at DESC);
