import json
from pathlib import Path

import pytest

from jobtracker.domain.models import Company, CompanyStatus, SourceKind
from jobtracker.domain.sources import facetwp
from jobtracker.domain.sources.errors import ParseError

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "airbnb"


def text(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


AIRBNB = Company(
    id=1, name="Airbnb", careers_url="https://careers.airbnb.com/positions/", kind=SourceKind.FACETWP,
    url="https://careers.airbnb.com/positions/",
    payload=json.loads(text("2026-12-25-all-jobs-payload.json")), status=CompanyStatus.ACTIVE,
)


def test_page_one_of_the_2026_12_24_search():
    page = facetwp.parse(text("2026-12-24-systems-engineer-page-1.json"))
    assert (page.total_rows, page.total_pages) == (13, 2)
    assert len(page.postings) == 10
    first = page.postings[0]
    assert (first.external_id, first.title, first.team, first.workplace, first.location, first.url) == (
        "8262769", "Staff Software Engineer, iOS Platform", "Engineering", "Live and Work Anywhere",
        "United States", "https://careers.airbnb.com/positions/8262769/")


def test_entities_are_decoded():
    titles = [p.title for p in facetwp.parse(text("2026-12-24-systems-engineer-page-1.json")).postings]
    assert "Senior Staff Machine Learning Engineer, Data & Eval" in titles
    assert "Engineering Manager, Guest & Host \u2013 Insights Platform" in titles


def test_page_two_has_the_last_three():
    page = facetwp.parse(text("2026-12-24-systems-engineer-page-2.json"))
    assert [p.external_id for p in page.postings] == ["8438204", "8383877", "8211765"]
    assert page.postings[0].location == "San Francisco, United States"
    assert page.postings[0].team == "Trust"


def test_the_unfiltered_list_reports_194_jobs_on_20_pages():
    page = facetwp.parse(text("2026-12-25-all-jobs-page-1.json"))
    assert (page.total_rows, page.total_pages, len(page.postings)) == (194, 20, 10)
    assert page.postings[0].workplace == "Hybrid - Be close to an office"


def test_requests_post_the_stored_payload_with_the_page_number():
    first, third = facetwp.request(AIRBNB, 1), facetwp.request(AIRBNB, 3)
    assert (first.method, first.url) == ("POST", "https://careers.airbnb.com/positions/")
    assert first.json["data"]["paged"] == 1 and third.json["data"]["paged"] == 3
    assert first.json["data"]["facets"]["search_input"] == ""
    assert AIRBNB.payload["data"]["paged"] == 1, "the stored payload isn't changed"


def test_a_payload_that_isnt_a_facetwp_refresh_is_refused():
    bad = Company(**{**AIRBNB.__dict__, "payload": {"action": "something_else"}})
    with pytest.raises(ParseError):
        facetwp.request(bad, 1)


@pytest.mark.parametrize("body", [
    "not json",
    json.dumps({"template": "<ul></ul>"}),  # no settings.pager
    json.dumps({"template": "FacetWP was unable to auto-detect the post listing", "settings": {}}),
])
def test_a_response_without_a_pager_is_a_parse_error(body):
    with pytest.raises(ParseError):
        facetwp.parse(body)


def test_a_row_without_a_job_link_is_a_parse_error():
    body = json.dumps({"template": '<li class="inner-grid"><span>Team</span></li>',
                       "settings": {"pager": {"total_rows": 1, "total_pages": 1}}})
    with pytest.raises(ParseError):
        facetwp.parse(body)
