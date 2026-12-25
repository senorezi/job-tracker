"""Which URLs the workers may request. Checked by the workers whatever the database says,
so a bad row can't point the server at itself or an internal address."""

import ipaddress
from urllib.parse import urlsplit

from etl.domain.run import PermanentError
from jobtracker.domain.models import SourceKind

GREENHOUSE_HOST = "boards-api.greenhouse.io"
_INTERNAL_SUFFIXES = (".local", ".localhost", ".internal", ".lan", ".home", ".corp")


class HostNotAllowed(PermanentError):
    pass


def check_url(kind: SourceKind, url: str) -> None:
    parts = urlsplit(url)
    if parts.scheme != "https":
        raise HostNotAllowed(f"{url}: only https is allowed")
    if parts.username or parts.password:
        raise HostNotAllowed(f"{url}: no credentials in the URL")
    try:
        port = parts.port
    except ValueError:
        port = -1
    if port is not None:
        raise HostNotAllowed(f"{url}: no port; only the https default")
    host = (parts.hostname or "").lower()
    if not host:
        raise HostNotAllowed(f"{url}: no host")
    try:
        ipaddress.ip_address(host)
        raise HostNotAllowed(f"{url}: an IP address isn't allowed, only a public host name")
    except ValueError:
        pass
    if "." not in host or host.endswith(_INTERNAL_SUFFIXES):
        raise HostNotAllowed(f"{url}: not a public host name")
    if kind == SourceKind.GREENHOUSE:
        if host != GREENHOUSE_HOST:
            raise HostNotAllowed(f"{url}: Greenhouse companies use {GREENHOUSE_HOST}")
        if not parts.path.startswith("/v1/boards/") or not parts.path.rstrip("/").endswith("/jobs"):
            raise HostNotAllowed(f"{url}: expected /v1/boards/<board>/jobs")
