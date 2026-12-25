import pytest

from jobtracker.domain.hosts import HostNotAllowed, check_url
from jobtracker.domain.models import SourceKind


@pytest.mark.parametrize("url", [
    "https://careers.airbnb.com/positions/",
    "https://careers.airbnb.com/positions/?_search_input=x",
])
def test_facetwp_allows_a_public_https_host(url):
    check_url(SourceKind.FACETWP, url)


@pytest.mark.parametrize("url, why", [
    ("http://careers.airbnb.com/positions/", "https"),
    ("https://user:pw@careers.airbnb.com/", "credentials"),
    ("https://careers.airbnb.com:8443/", "port"),
    ("https://10.0.0.5/positions/", "IP address"),
    ("https://[::1]/", "IP address"),
    ("https://127.0.0.1/", "IP address"),
    ("https://localhost/", "public host"),
    ("https://intranet/", "public host"),
    ("https://metadata.google.internal/", "public host"),
    ("ftp://careers.airbnb.com/", "https"),
    ("https:///nohost", "host"),
])
def test_unsafe_urls_are_refused(url, why):
    with pytest.raises(HostNotAllowed, match=why):
        check_url(SourceKind.FACETWP, url)


def test_greenhouse_allows_only_its_api_host():
    check_url(SourceKind.GREENHOUSE, "https://boards-api.greenhouse.io/v1/boards/dropbox/jobs")
    with pytest.raises(HostNotAllowed, match="boards-api.greenhouse.io"):
        check_url(SourceKind.GREENHOUSE, "https://careers.airbnb.com/positions/")
    with pytest.raises(HostNotAllowed, match="board"):
        check_url(SourceKind.GREENHOUSE, "https://boards-api.greenhouse.io/v1/other")
