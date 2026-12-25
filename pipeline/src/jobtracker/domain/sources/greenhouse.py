"""Greenhouse job boards' public API, such as Dropbox's:
GET https://boards-api.greenhouse.io/v1/boards/<board>/jobs returns every job at once,
{"jobs": [{"id", "title", "location": {"name"}, "absolute_url"}], "meta": {"total": N}}.
"""

import json

from jobtracker.domain.models import Company, HttpRequest, JobPosting, ParsedPage
from jobtracker.domain.sources.errors import ParseError


def request(company: Company, page: int) -> HttpRequest:
    return HttpRequest("GET", company.url)


def parse(body: str) -> ParsedPage:
    try:
        data = json.loads(body)
    except json.JSONDecodeError as error:
        raise ParseError(f"not JSON: {error}") from error
    if not isinstance(data, dict) or not isinstance(data.get("jobs"), list) \
            or not isinstance((data.get("meta") or {}).get("total"), int):
        raise ParseError("expected {'jobs': [...], 'meta': {'total': N}}")
    postings = []
    for job in data["jobs"]:
        if not isinstance(job, dict) or job.get("id") is None or not str(job.get("title", "")).strip() \
                or not job.get("absolute_url"):
            raise ParseError(f"a job without an id, title or link: {str(job)[:120]}")
        location = (job.get("location") or {}).get("name")
        postings.append(JobPosting(
            external_id=str(job["id"]),
            title=" ".join(str(job["title"]).split()),
            team=None,
            workplace=None,
            location=" ".join(location.split()) if location else None,
            url=job["absolute_url"],
        ))
    return ParsedPage(postings, data["meta"]["total"], 1)
