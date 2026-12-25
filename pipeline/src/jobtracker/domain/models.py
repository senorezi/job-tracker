"""What the Job Tracker works with: companies, their source kind, and the jobs they list."""

from dataclasses import dataclass
from enum import StrEnum
from typing import Any


class SourceKind(StrEnum):
    FACETWP = "facetwp"  # WordPress sites with FacetWP (Airbnb)
    GREENHOUSE = "greenhouse"  # Greenhouse job boards' public API (Dropbox)


class CompanyStatus(StrEnum):
    DRAFT = "draft"  # added, not yet tested and activated
    ACTIVE = "active"  # fetched every morning
    PAUSED = "paused"
    BROKEN = "broken"  # a run found something wrong (0 jobs where there were some)


@dataclass(frozen=True)
class Company:
    id: int
    name: str
    careers_url: str  # the page people see
    kind: SourceKind
    url: str  # what the workers request
    payload: dict[str, Any] | None  # the request body, for kinds that POST
    status: CompanyStatus


@dataclass(frozen=True)
class JobPosting:
    external_id: str  # the company's own id for the job
    title: str
    team: str | None
    workplace: str | None  # "Live and Work Anywhere", "Hybrid - Be close to an office"
    location: str | None
    url: str


@dataclass(frozen=True)
class HttpRequest:
    method: str  # GET or POST
    url: str
    json: dict[str, Any] | None = None


@dataclass(frozen=True)
class ParsedPage:
    postings: list[JobPosting]
    total_rows: int  # how many jobs the source says it has, across every page
    total_pages: int
