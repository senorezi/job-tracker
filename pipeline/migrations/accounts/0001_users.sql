-- The people who sign in (schema accounts). Everything personal starts here, so there's one
-- set of rights and one way to delete it. The website writes these tables; the pipeline
-- only creates them.

CREATE SCHEMA accounts;

CREATE TABLE accounts.users (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    google_sub        TEXT NOT NULL UNIQUE CHECK (length(google_sub) BETWEEN 1 AND 255),  -- who it is: an email can change
    email             TEXT NOT NULL CHECK (length(email) <= 320),
    name              TEXT CHECK (length(name) BETWEEN 1 AND 100),                        -- the first name
    role              TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'owner')),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    searches_seen_at  TIMESTAMPTZ,   -- when My searches was last opened
    new_since         TIMESTAMPTZ    -- the end of the visit before this one: what's later is "new"
);

-- One row per signed-in browser. The cookie holds a random token and this its SHA-256, so
-- a copy of the database can't sign anyone in. Deleting the row signs that browser out.
CREATE TABLE accounts.sessions (
    token_hash  BYTEA PRIMARY KEY CHECK (octet_length(token_hash) = 32),
    user_id     BIGINT NOT NULL REFERENCES accounts.users (id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ NOT NULL
);

CREATE INDEX sessions_by_user ON accounts.sessions (user_id);
CREATE INDEX sessions_by_expiry ON accounts.sessions (expires_at);
