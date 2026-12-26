"""The Job Tracker's tables in Postgres (schema jobs)."""

import hashlib
from dataclasses import dataclass
from datetime import date
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

from jobtracker.application.ports import FetchedPage, RunSummary, WatchedCompany
from jobtracker.domain.models import Company, CompanyStatus, JobPosting, SourceKind
from jobtracker.domain.snapshot import Diff, KnownJob

_COMPANY_COLUMNS = "id, name, careers_url, source_kind, url, payload, status"
_RUN_COLUMNS = "id, mode, stage, state, attempts, last_error, stats"
_POSTING_COLUMNS = "external_id, title, team, workplace, location, url"


class NoSuchCompany(LookupError):
    pass


@dataclass(frozen=True)
class CompanyRow:
    company: Company
    status_reason: str | None
    open_jobs: int


def _company(row) -> Company:
    id_, name, careers_url, kind, url, payload, status = row
    return Company(id_, name, careers_url, SourceKind(kind), url, payload, CompanyStatus(status))


def _posting(row) -> JobPosting:
    return JobPosting(*row)


def _posting_params(p: JobPosting) -> tuple:
    return (p.external_id, p.title, p.team, p.workplace, p.location, p.url)


class PostgresJobsRepository:
    def __init__(self, conn: psycopg.Connection):
        if not conn.autocommit:
            raise ValueError("the repository manages its own transactions: use an autocommit connection")
        self.conn = conn

    # Companies

    def add_company(self, name: str, careers_url: str, kind: SourceKind, url: str,
                    payload: dict[str, Any] | None) -> int:
        row = self.conn.execute(
            "INSERT INTO jobs.companies (name, careers_url, source_kind, url, payload)"
            " VALUES (%s, %s, %s, %s, %s) RETURNING id",
            (name, careers_url, kind.value, url, Jsonb(payload) if payload is not None else None),
        ).fetchone()
        return row[0]

    def company(self, company_id: int) -> Company:
        row = self.conn.execute(f"SELECT {_COMPANY_COLUMNS} FROM jobs.companies WHERE id = %s",
                                (company_id,)).fetchone()
        if row is None:
            raise NoSuchCompany(f"no company {company_id}")
        return _company(row)

    def companies(self) -> list[CompanyRow]:
        rows = self.conn.execute(
            f"SELECT {', '.join('c.' + c for c in _COMPANY_COLUMNS.split(', '))}, c.status_reason,"
            " (SELECT count(*) FROM jobs.jobs j WHERE j.company_id = c.id AND j.removed_on IS NULL)"
            " FROM jobs.companies c ORDER BY c.name").fetchall()
        return [CompanyRow(_company(r[:7]), r[7], r[8]) for r in rows]

    def active_company_ids(self) -> list[int]:
        return [r[0] for r in self.conn.execute(
            "SELECT id FROM jobs.companies WHERE status = 'active' ORDER BY id")]

    def watched_companies(self) -> list[WatchedCompany]:
        return [WatchedCompany(r[0], r[1], CompanyStatus(r[2]), r[3], r[4]) for r in self.conn.execute(
            "SELECT id, name, status, status_reason, activated_at FROM jobs.companies"
            " WHERE status IN ('active', 'broken') ORDER BY name")]

    def set_status(self, company_id: int, status: CompanyStatus, reason: str | None = None) -> None:
        cursor = self.conn.execute(
            "UPDATE jobs.companies SET status = %s, status_reason = %s,"
            " activated_at = CASE WHEN %s = 'active' THEN now() ELSE activated_at END WHERE id = %s",
            (status.value, reason, status.value, company_id))
        if cursor.rowcount == 0:
            raise NoSuchCompany(f"no company {company_id}")

    def has_passing_test(self, company_id: int) -> bool:
        return self.conn.execute(
            "SELECT EXISTS (SELECT 1 FROM etl.runs r JOIN jobs.companies c ON c.id = r.subject_id"
            " WHERE r.pipeline = 'jobs' AND r.subject_id = %s AND r.mode = 'test' AND r.state = 'done'"
            " AND r.created_at >= c.updated_at)", (company_id,)).fetchone()[0]

    # A run's pages and jobs

    def save_raw_pages(self, run_id: int, pages: list[FetchedPage]) -> None:
        with self.conn.transaction():
            self.conn.execute("DELETE FROM jobs.raw_responses WHERE run_id = %s", (run_id,))
            with self.conn.cursor() as cur:
                cur.executemany(
                    "INSERT INTO jobs.raw_responses (run_id, page, http_status, body, sha256, bytes)"
                    " VALUES (%s, %s, %s, %s, %s, %s)",
                    [(run_id, p.number, p.http_status, p.body,
                      hashlib.sha256(p.body.encode()).hexdigest(), len(p.body.encode())) for p in pages])

    def raw_pages(self, run_id: int) -> list[FetchedPage]:
        return [FetchedPage(*r) for r in self.conn.execute(
            "SELECT page, http_status, body FROM jobs.raw_responses WHERE run_id = %s ORDER BY page", (run_id,))]

    def save_run_jobs(self, run_id: int, postings: list[JobPosting]) -> None:
        with self.conn.transaction():
            self.conn.execute("DELETE FROM jobs.run_jobs WHERE run_id = %s", (run_id,))
            with self.conn.cursor() as cur:
                cur.executemany(f"INSERT INTO jobs.run_jobs (run_id, {_POSTING_COLUMNS})"
                                " VALUES (%s, %s, %s, %s, %s, %s, %s)",
                                [(run_id, *_posting_params(p)) for p in postings])

    def run_jobs(self, run_id: int) -> list[JobPosting]:
        return [_posting(r) for r in self.conn.execute(
            f"SELECT {_POSTING_COLUMNS} FROM jobs.run_jobs WHERE run_id = %s ORDER BY title, external_id",
            (run_id,))]

    def run(self, run_id: int) -> RunSummary | None:
        row = self.conn.execute(
            f"SELECT {_RUN_COLUMNS} FROM etl.runs WHERE id = %s AND pipeline = 'jobs'", (run_id,)).fetchone()
        return RunSummary(*row) if row else None

    def run_for_key(self, dedupe_key: str) -> RunSummary | None:
        row = self.conn.execute(
            f"SELECT {_RUN_COLUMNS} FROM etl.runs WHERE dedupe_key = %s", (dedupe_key,)).fetchone()
        return RunSummary(*row) if row else None

    # Jobs

    def known_jobs(self, company_id: int) -> dict[str, KnownJob]:
        rows = self.conn.execute(
            f"SELECT {_POSTING_COLUMNS}, removed_on IS NULL FROM jobs.jobs WHERE company_id = %s",
            (company_id,)).fetchall()
        return {r[0]: KnownJob(_posting(r[:6]), r[6]) for r in rows}

    def apply(self, company_id: int, run_id: int, day: date, diff: Diff) -> None:
        with self.conn.transaction(), self.conn.cursor() as cur:
            for p in diff.added:
                job_id = cur.execute(
                    f"INSERT INTO jobs.jobs (company_id, {_POSTING_COLUMNS}, first_seen, last_seen, baseline)"
                    " VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id",
                    (company_id, *_posting_params(p), day, day, diff.baseline)).fetchone()[0]
                self._event(cur, job_id, run_id, day, "added", diff.baseline, None)
            for p in diff.reopened:
                job_id = self._update(cur, company_id, p, day, reopen=True)
                self._event(cur, job_id, run_id, day, "reopened", False, None)
            for change in diff.changed:
                job_id = self._update(cur, company_id, change.posting, day, reopen=False)
                self._event(cur, job_id, run_id, day, "changed", False,
                            {name: list(values) for name, values in change.fields.items()})
            if diff.unchanged:
                cur.execute("UPDATE jobs.jobs SET last_seen = %s"
                            " WHERE company_id = %s AND external_id = ANY(%s)", (day, company_id, diff.unchanged))
            if diff.removed:
                removed = cur.execute(
                    "UPDATE jobs.jobs SET removed_on = %s WHERE company_id = %s AND external_id = ANY(%s)"
                    " AND removed_on IS NULL RETURNING id", (day, company_id, diff.removed)).fetchall()
                for (job_id,) in removed:
                    self._event(cur, job_id, run_id, day, "removed", False, None)

    @staticmethod
    def _update(cur, company_id: int, p: JobPosting, day: date, reopen: bool) -> int:
        return cur.execute(
            "UPDATE jobs.jobs SET title = %s, team = %s, workplace = %s, location = %s, url = %s, last_seen = %s"
            + (", removed_on = NULL" if reopen else "")
            + " WHERE company_id = %s AND external_id = %s RETURNING id",
            (p.title, p.team, p.workplace, p.location, p.url, day, company_id, p.external_id)).fetchone()[0]

    @staticmethod
    def _event(cur, job_id: int, run_id: int, day: date, kind: str, baseline: bool, details) -> None:
        cur.execute("INSERT INTO jobs.job_events (job_id, run_id, day, kind, baseline, details)"
                    " VALUES (%s, %s, %s, %s, %s, %s)",
                    (job_id, run_id, day, kind, baseline, Jsonb(details) if details is not None else None))

    # Housekeeping

    def delete_older_than(self, days: int) -> tuple[int, int]:
        """Deletes raw responses, and what runs parsed, older than `days`. Returns both counts."""
        with self.conn.transaction():
            raw = self.conn.execute("DELETE FROM jobs.raw_responses WHERE fetched_at < now() - make_interval(days => %s)",
                                    (days,)).rowcount
            parsed = self.conn.execute(
                "DELETE FROM jobs.run_jobs WHERE run_id IN (SELECT id FROM etl.runs"
                " WHERE pipeline = 'jobs' AND created_at < now() - make_interval(days => %s))", (days,)).rowcount
        return raw, parsed
