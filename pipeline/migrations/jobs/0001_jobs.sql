-- The Job Tracker's companies and the jobs the pipeline collects (schema jobs).

CREATE SCHEMA jobs;

-- Search ignores case and accents. unaccent() isn't IMMUTABLE (its dictionary could change),
-- so a generated column can't call it directly; this wrapper pins the dictionary.
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE FUNCTION jobs.fold(t TEXT) RETURNS TEXT
    LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
    RETURN lower(public.unaccent('public.unaccent'::regdictionary, t));

CREATE TABLE jobs.companies (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name           TEXT NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 100),
    careers_url    TEXT NOT NULL,                    -- the page people see
    source_kind    TEXT NOT NULL CHECK (source_kind IN ('facetwp', 'greenhouse')),
    url            TEXT NOT NULL,                    -- what the workers request
    payload        JSONB,                            -- the request body, for kinds that POST
    status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'broken')),
    status_reason  TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),  -- the fetch settings' last change: a test must be newer
    activated_at   TIMESTAMPTZ
);

-- Every response as it came, so a fixed parser can re-read a day without asking the site
-- again. Kept 90 days (pipeline retention jobs).
CREATE TABLE jobs.raw_responses (
    run_id       BIGINT NOT NULL REFERENCES etl.runs (id) ON DELETE CASCADE,
    page         INT NOT NULL CHECK (page >= 1),
    http_status  INT NOT NULL,
    body         TEXT NOT NULL,
    sha256       TEXT NOT NULL,
    bytes        INT NOT NULL,
    fetched_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (run_id, page)
);

-- What one run parsed: the transform stage's output and the load stage's input. A test
-- run's result is read from here.
CREATE TABLE jobs.run_jobs (
    run_id       BIGINT NOT NULL REFERENCES etl.runs (id) ON DELETE CASCADE,
    external_id  TEXT NOT NULL,
    title        TEXT NOT NULL,
    team         TEXT,
    workplace    TEXT,
    location     TEXT,
    url          TEXT NOT NULL,
    PRIMARY KEY (run_id, external_id)
);

-- Every job ever seen, open (removed_on is null) or removed.
CREATE TABLE jobs.jobs (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id   BIGINT NOT NULL REFERENCES jobs.companies (id),
    external_id  TEXT NOT NULL,                      -- the company's own id
    title        TEXT NOT NULL,
    team         TEXT,
    workplace    TEXT,
    location     TEXT,
    url          TEXT NOT NULL,
    first_seen   DATE NOT NULL,                      -- Eastern days
    last_seen    DATE NOT NULL,
    removed_on   DATE,
    baseline     BOOLEAN NOT NULL DEFAULT false,     -- open when the company was first loaded
    search_text  TEXT GENERATED ALWAYS AS (jobs.fold(title)) STORED,  -- saved searches match titles
    UNIQUE (company_id, external_id),
    CHECK (last_seen >= first_seen),
    CHECK (removed_on IS NULL OR removed_on >= first_seen)
);

CREATE INDEX jobs_open ON jobs.jobs (company_id) WHERE removed_on IS NULL;

-- What happened to each job, and when: the Changes page and each user's "new since" read this.
CREATE TABLE jobs.job_events (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    job_id      BIGINT NOT NULL REFERENCES jobs.jobs (id) ON DELETE CASCADE,
    run_id      BIGINT REFERENCES etl.runs (id) ON DELETE SET NULL,
    day         DATE NOT NULL,
    kind        TEXT NOT NULL CHECK (kind IN ('added', 'removed', 'reopened', 'changed')),
    baseline    BOOLEAN NOT NULL DEFAULT false,      -- an "added" from the company's first load
    details     JSONB,                               -- changed: {"title": ["before", "after"]}
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX job_events_by_day ON jobs.job_events (day DESC, id);
CREATE INDEX job_events_by_job ON jobs.job_events (job_id);
