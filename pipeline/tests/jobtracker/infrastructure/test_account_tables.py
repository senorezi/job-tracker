"""The tables the website writes (accounts, saved searches, company requests): what the
database itself guarantees, whatever the website's code does."""

import psycopg
import pytest


@pytest.fixture
def db(connect):
    conn = connect()
    conn.execute("TRUNCATE accounts.users RESTART IDENTITY CASCADE")
    return conn


def user(db, sub="g-1"):
    return db.execute("INSERT INTO accounts.users (google_sub, email) VALUES (%s, 'a@example.com') RETURNING id",
                      (sub,)).fetchone()[0]


def test_deleting_a_user_deletes_sessions_and_searches_and_keeps_requests_without_the_person(db):
    person, other = user(db), user(db, "g-2")
    for who, byte in ((person, b"\x01"), (other, b"\x02")):
        db.execute("INSERT INTO accounts.sessions (token_hash, user_id, expires_at) VALUES (%s, %s, now())",
                   (byte * 32, who))
        db.execute("INSERT INTO jobs.saved_searches (user_id, query) VALUES (%s, 'engineer')", (who,))
        db.execute("INSERT INTO jobs.company_requests (user_id, name, careers_url)"
                   " VALUES (%s, 'Dropbox', 'https://jobs.dropbox.com/')", (who,))
    db.execute("DELETE FROM accounts.users WHERE id = %s", (person,))
    assert db.execute("SELECT user_id FROM accounts.sessions").fetchall() == [(other,)]
    assert db.execute("SELECT user_id FROM jobs.saved_searches").fetchall() == [(other,)]
    assert db.execute("SELECT user_id FROM jobs.company_requests ORDER BY id").fetchall() == [(None,), (other,)]


def test_one_account_per_google_id_whatever_the_email(db):
    user(db)
    user(db, "g-2")  # the same email on another Google id is another person
    with pytest.raises(psycopg.errors.UniqueViolation):
        user(db)


@pytest.mark.parametrize("statement", [
    "INSERT INTO accounts.sessions (token_hash, user_id, expires_at) VALUES ('short', 1, now())",
    "INSERT INTO jobs.saved_searches (user_id, query) VALUES (1, 'x')",
    "INSERT INTO jobs.saved_searches (user_id, query, company_ids) VALUES (1, 'engineer', '{1,null}')",
    "INSERT INTO jobs.company_requests (user_id, name, careers_url) VALUES (1, 'X', 'http://x.example.com')",
    "INSERT INTO jobs.company_requests (user_id, name, careers_url) VALUES (1, 'X', 'javascript:alert(1)')",
    # A decision needs its day, and an accepted request the company it became.
    "INSERT INTO jobs.company_requests (user_id, name, careers_url, status) VALUES (1, 'X', 'https://x.io', 'declined')",
    "INSERT INTO jobs.company_requests (user_id, name, careers_url, status, decided_at)"
    " VALUES (1, 'X', 'https://x.io', 'accepted', now())",
])
def test_refuses_what_makes_no_sense(db, statement):
    assert user(db) == 1
    with pytest.raises(psycopg.errors.CheckViolation):
        db.execute(statement)
