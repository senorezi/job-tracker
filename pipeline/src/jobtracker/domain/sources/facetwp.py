"""WordPress sites using FacetWP, such as careers.airbnb.com.

The page loads its job list with a JSON POST to the page's own URL:
{"action": "facetwp_refresh", "data": {..., "paged": N}}. The answer is JSON whose
"template" holds the list as HTML (ten jobs a page, one <li class="inner-grid"> each) and
whose "settings.pager" gives total_rows and total_pages.
"""

import copy
import json
from html.parser import HTMLParser

from jobtracker.domain.models import Company, HttpRequest, JobPosting, ParsedPage
from jobtracker.domain.sources.errors import ParseError

_BULLET = "\u2022"


def request(company: Company, page: int) -> HttpRequest:
    payload = company.payload
    if not isinstance(payload, dict) or payload.get("action") != "facetwp_refresh" \
            or not isinstance(payload.get("data"), dict):
        raise ParseError(f"{company.name}: the payload isn't a facetwp_refresh request")
    body = copy.deepcopy(payload)
    body["data"]["paged"] = page
    return HttpRequest("POST", company.url, body)


def parse(body: str) -> ParsedPage:
    try:
        data = json.loads(body)
    except json.JSONDecodeError as error:
        raise ParseError(f"not JSON: {error}") from error
    if not isinstance(data, dict):
        raise ParseError("not a JSON object")
    pager = (data.get("settings") or {}).get("pager") if isinstance(data.get("settings"), dict) else None
    if not isinstance(pager, dict) or "total_rows" not in pager or "total_pages" not in pager:
        message = str(data.get("template", ""))[:120]
        raise ParseError(f"no settings.pager in the response: {message!r}")
    rows = _Rows()
    rows.feed(str(data.get("template", "")))
    rows.close()
    return ParsedPage([row.posting() for row in rows.rows], int(pager["total_rows"]), int(pager["total_pages"]))


class _Row:
    def __init__(self):
        self.left: list[str] = []  # team, bullet, workplace
        self.right: list[str] = []  # location
        self.href: str | None = None
        self.title = ""

    def posting(self) -> JobPosting:
        if not self.href or not self.title.strip():
            raise ParseError(f"a job row without a link and title: {self.left + self.right}")
        external_id = self.href.rstrip("/").rsplit("/", 1)[-1]
        if not external_id.isdigit():
            raise ParseError(f"a job link without an id: {self.href}")
        meta = [s for s in self.left if s != _BULLET]
        return JobPosting(
            external_id=external_id,
            title=" ".join(self.title.split()),
            team=meta[0] if meta else None,
            workplace=meta[1] if len(meta) > 1 else None,
            location=", ".join(self.right) or None,
            url=self.href,
        )


class _Rows(HTMLParser):
    """Collects each <li class="inner-grid"> row. Inside a row, the spans before the job link
    are its team and workplace, and the spans after it its location."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.rows: list[_Row] = []
        self._row: _Row | None = None
        self._li_depth = 0
        self._in_link = False
        self._span_text: list[str] | None = None
        self._span_depth = 0

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "li":
            if self._row is None and "inner-grid" in (attrs.get("class") or "").split():
                self._row = _Row()
                self.rows.append(self._row)
                self._li_depth = 1
            elif self._row is not None:
                self._li_depth += 1
        elif self._row is None:
            return
        elif tag == "a" and self._row.href is None and "/positions/" in (attrs.get("href") or ""):
            self._row.href = attrs["href"]
            self._in_link = True
        elif tag == "span":
            self._span_depth += 1
            if self._span_depth == 1:
                self._span_text = []

    def handle_endtag(self, tag):
        if self._row is None:
            return
        if tag == "a" and self._in_link:
            self._in_link = False
        elif tag == "span" and self._span_depth:
            self._span_depth -= 1
            if self._span_depth == 0 and self._span_text is not None:
                text = " ".join("".join(self._span_text).split())
                if text and not self._in_link:
                    (self._row.right if self._row.href else self._row.left).append(text)
                self._span_text = None
        elif tag == "li":
            self._li_depth -= 1
            if self._li_depth == 0:
                self._row = None

    def handle_data(self, data):
        if self._row is None:
            return
        if self._in_link:
            self._row.title += data
        elif self._span_text is not None:
            self._span_text.append(data)
