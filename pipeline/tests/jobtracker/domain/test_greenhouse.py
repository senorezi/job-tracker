import json
from pathlib import Path

import pytest

from jobtracker.domain.models import Company, CompanyStatus, SourceKind
from jobtracker.domain.sources import greenhouse
from jobtracker.domain.sources.errors import ParseError

FIXTURE = Path(__file__).resolve().parents[2] / "fixtures" / "dropbox" / "2026-12-25-jobs.json"

DROPBOX = Company(id=2, name="Dropbox", careers_url="https://jobs.dropbox.com/", kind=SourceKind.GREENHOUSE,
                  url="https://boards-api.greenhouse.io/v1/boards/dropbox/jobs", payload=None,
                  status=CompanyStatus.ACTIVE)


def test_every_job_on_one_page():
    page = greenhouse.parse(FIXTURE.read_text(encoding="utf-8"))
    assert (page.total_rows, page.total_pages, len(page.postings)) == (82, 1, 82)
    first = page.postings[0]
    assert (first.external_id, first.title, first.location, first.url) == (
        "8487913", "Account Executive, Growth", "Remote - US: Select locations",
        "https://jobs.dropbox.com/listing/8487913?gh_jid=8487913")
    assert first.team is None and first.workplace is None, "the list doesn't carry them"


def test_the_request_is_a_get_of_the_board():
    request = greenhouse.request(DROPBOX, 1)
    assert (request.method, request.url, request.json) == (
        "GET", "https://boards-api.greenhouse.io/v1/boards/dropbox/jobs", None)


@pytest.mark.parametrize("body", ["[]", json.dumps({"jobs": []}), json.dumps({"meta": {"total": 0}}), "<html>"])
def test_a_response_without_jobs_and_a_total_is_a_parse_error(body):
    with pytest.raises(ParseError):
        greenhouse.parse(body)


def test_a_job_without_an_id_or_title_is_a_parse_error():
    body = json.dumps({"jobs": [{"title": "x"}], "meta": {"total": 1}})
    with pytest.raises(ParseError):
        greenhouse.parse(body)
