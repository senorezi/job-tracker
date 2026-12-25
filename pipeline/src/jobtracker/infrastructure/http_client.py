"""Requests to careers sites, politely and safely.

- One request at a time, at least 2 seconds apart for the same host.
- A generic User-Agent, with nothing about the owner in it.
- A 30-second timeout and a 5 MB limit on each response.
- Never follows a redirect: a 3xx comes back as it is, and the stage fails on it.
- Refuses a host that resolves to a private, loopback or link-local address, so a company
  row can't point the server at itself or its network. (hosts.check_url refuses IP
  addresses and internal names before this; this catches public names that resolve inside.)
"""

import ipaddress
import socket
import time
from collections.abc import Callable
from urllib.parse import urlsplit

import httpx

from etl.domain.run import PermanentError
from jobtracker.application.ports import HttpResponse
from jobtracker.domain.hosts import HostNotAllowed
from jobtracker.domain.models import HttpRequest

USER_AGENT = "Mozilla/5.0 (compatible; job-tracker)"
MIN_GAP_SECONDS = 2.0
TIMEOUT_SECONDS = 30.0
MAX_BYTES = 5 * 1024 * 1024


class ResponseTooLarge(PermanentError):
    pass


class HttpxClient:
    def __init__(self, transport: httpx.BaseTransport | None = None, resolver: Callable = socket.getaddrinfo,
                 sleep: Callable[[float], None] = time.sleep, monotonic: Callable[[], float] = time.monotonic,
                 min_gap: float = MIN_GAP_SECONDS, max_bytes: int = MAX_BYTES, timeout: float = TIMEOUT_SECONDS):
        self.client = httpx.Client(transport=transport, timeout=timeout, follow_redirects=False,
                                   headers={"User-Agent": USER_AGENT, "Accept": "application/json, text/html"})
        self.resolver = resolver
        self.sleep = sleep
        self.monotonic = monotonic
        self.min_gap = min_gap
        self.max_bytes = max_bytes
        self._last_request: dict[str, float] = {}

    def send(self, request: HttpRequest) -> HttpResponse:
        host = (urlsplit(request.url).hostname or "").lower()
        self._check_resolves_publicly(host)
        self._wait_turn(host)
        try:
            with self.client.stream(request.method, request.url, json=request.json) as response:
                body = bytearray()
                for chunk in response.iter_bytes():
                    body += chunk
                    if len(body) > self.max_bytes:
                        raise ResponseTooLarge(f"{host} answered more than {self.max_bytes:,} bytes")
                text = bytes(body).decode(response.encoding or "utf-8", errors="replace")
                return HttpResponse(response.status_code, text)
        finally:
            self._last_request[host] = self.monotonic()

    def _wait_turn(self, host: str) -> None:
        last = self._last_request.get(host)
        if last is not None:
            wait = self.min_gap - (self.monotonic() - last)
            if wait > 0:
                self.sleep(wait)

    def _check_resolves_publicly(self, host: str) -> None:
        try:
            addresses = {info[4][0] for info in self.resolver(host, 443, type=socket.SOCK_STREAM)}
        except socket.gaierror as error:
            raise ConnectionError(f"{host} doesn't resolve: {error}") from error
        for address in addresses:
            ip = ipaddress.ip_address(address.split("%")[0])
            if not ip.is_global:
                raise HostNotAllowed(f"{host} resolves to {address}, which isn't a public address")
