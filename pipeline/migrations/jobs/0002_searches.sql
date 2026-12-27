-- What people ask for: the searches they save, and the companies they'd like followed.
-- Private to each person. The limits (3 of each) are the website's.

CREATE TABLE jobs.saved_searches (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id      BIGINT NOT NULL REFERENCES accounts.users (id) ON DELETE CASCADE,
    query        TEXT NOT NULL CHECK (length(query) BETWEEN 2 AND 100),
    company_ids  BIGINT[] NOT NULL DEFAULT '{}'      -- empty: every company, also ones followed later
                 CHECK (cardinality(company_ids) <= 100 AND array_position(company_ids, NULL) IS NULL),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX saved_searches_by_user ON jobs.saved_searches (user_id, id);

-- A name and a link for the owner to read. The workers never fetch anything from here.
-- Deleting an account keeps its requests, without the person or their note.
CREATE TABLE jobs.company_requests (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id      BIGINT REFERENCES accounts.users (id) ON DELETE SET NULL,
    name         TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    careers_url  TEXT NOT NULL CHECK (careers_url LIKE 'https://%' AND length(careers_url) <= 500),
    note         TEXT CHECK (length(note) BETWEEN 1 AND 500),
    status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
    company_id   BIGINT REFERENCES jobs.companies (id),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_at   TIMESTAMPTZ,
    CHECK ((status = 'pending') = (decided_at IS NULL)),
    CHECK (status <> 'accepted' OR company_id IS NOT NULL)
);

CREATE INDEX company_requests_by_user ON jobs.company_requests (user_id, id);
