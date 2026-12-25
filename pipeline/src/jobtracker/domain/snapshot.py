"""Comparing what a run saw with every job known for the company."""

from dataclasses import dataclass, field

from etl.domain.run import PermanentError
from jobtracker.domain.models import JobPosting

TRACKED_FIELDS = ("title", "team", "workplace", "location", "url")


class LooksBroken(PermanentError):
    """The site answered with no jobs where there were some: more likely a changed site than
    every job closing at once. Nothing is removed; the company is marked broken."""


@dataclass(frozen=True)
class KnownJob:
    posting: JobPosting
    open: bool


@dataclass(frozen=True)
class Change:
    posting: JobPosting
    fields: dict[str, tuple[str | None, str | None]]  # field -> (before, after)


@dataclass
class Diff:
    baseline: bool  # the company's first loaded run: what's open isn't "new"
    added: list[JobPosting] = field(default_factory=list)
    reopened: list[JobPosting] = field(default_factory=list)  # removed before, listed again
    changed: list[Change] = field(default_factory=list)
    unchanged: list[str] = field(default_factory=list)  # external ids
    removed: list[str] = field(default_factory=list)  # external ids


def compare(known: dict[str, KnownJob], postings: list[JobPosting]) -> Diff:
    seen = [p.external_id for p in postings]
    if len(set(seen)) != len(seen):
        raise ValueError("a job id appears twice in one run")
    open_ids = {job_id for job_id, job in known.items() if job.open}
    if not postings and open_ids:
        raise LooksBroken(f"0 jobs listed where {len(open_ids)} were open")

    diff = Diff(baseline=not known)
    for posting in postings:
        before = known.get(posting.external_id)
        if before is None:
            diff.added.append(posting)
        elif not before.open:
            diff.reopened.append(posting)
        else:
            fields = {name: (getattr(before.posting, name), getattr(posting, name))
                      for name in TRACKED_FIELDS if getattr(before.posting, name) != getattr(posting, name)}
            if fields:
                diff.changed.append(Change(posting, fields))
            else:
                diff.unchanged.append(posting.external_id)
    listed = set(seen)
    diff.removed = sorted(job_id for job_id in open_ids if job_id not in listed)
    return diff
