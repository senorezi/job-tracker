import socket

import httpx
import pytest

from jobtracker.domain.hosts import HostNotAllowed
from jobtracker.domain.models import HttpRequest
from jobtracker.infrastructure.http_client import USER_AGENT, HttpxClient, ResponseTooLarge


class FakeTime:
    def __init__(self):
        self.now = 100.0
        self.slept: list[float] = []

    def monotonic(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.slept.append(round(seconds, 3))
        self.now += seconds


def public_resolver(host, port, *args, **kwargs):
    return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", port))]


def client(handler, resolver=public_resolver, time=None, **kwargs):
    time = time or FakeTime()
    return HttpxClient(transport=httpx.MockTransport(handler), resolver=resolver, sleep=time.sleep,
                       monotonic=time.monotonic, **kwargs)


def test_posts_json_with_a_generic_user_agent():
    seen = {}

    def handler(request: httpx.Request):
        seen["ua"] = request.headers["user-agent"]
        seen["body"] = request.content
        return httpx.Response(200, text='{"ok": true}')

    response = client(handler).send(HttpRequest("POST", "https://careers.airbnb.com/positions/", {"a": 1}))
    assert (response.status, response.body) == (200, '{"ok": true}')
    assert seen["ua"] == USER_AGENT == "Mozilla/5.0 (compatible; job-tracker)"
    assert seen["body"] == b'{"a":1}'


def test_waits_two_seconds_between_requests_to_the_same_host():
    time = FakeTime()
    c = client(lambda r: httpx.Response(200, text="x"), time=time)
    c.send(HttpRequest("GET", "https://careers.airbnb.com/a"))
    time.now += 0.5
    c.send(HttpRequest("GET", "https://careers.airbnb.com/b"))
    c.send(HttpRequest("GET", "https://boards-api.greenhouse.io/v1/boards/x/jobs"))
    assert time.slept == [1.5], "only the second Airbnb request waited; another host didn't"


def test_never_follows_a_redirect():
    calls = []

    def handler(request):
        calls.append(str(request.url))
        return httpx.Response(302, headers={"location": "https://elsewhere.example.com/"})

    response = client(handler).send(HttpRequest("GET", "https://careers.airbnb.com/a"))
    assert response.status == 302
    assert calls == ["https://careers.airbnb.com/a"]


def test_a_response_over_the_limit_is_refused():
    c = client(lambda r: httpx.Response(200, content=b"x" * 2000), max_bytes=1000)
    with pytest.raises(ResponseTooLarge):
        c.send(HttpRequest("GET", "https://careers.airbnb.com/a"))


@pytest.mark.parametrize("address", ["127.0.0.1", "10.1.2.3", "192.168.1.5", "169.254.169.254", "::1"])
def test_a_host_that_resolves_to_a_private_address_is_refused(address):
    family = socket.AF_INET6 if ":" in address else socket.AF_INET

    def resolver(host, port, *args, **kwargs):
        return [(family, socket.SOCK_STREAM, 6, "", (address, port))]

    called = []
    c = client(lambda r: called.append(r) or httpx.Response(200), resolver=resolver)
    with pytest.raises(HostNotAllowed, match=address.replace(".", r"\.")):
        c.send(HttpRequest("GET", "https://careers.airbnb.com/a"))
    assert called == []


def test_the_body_is_decoded_as_the_server_says():
    c = client(lambda r: httpx.Response(200, content="Montréal".encode("latin-1"),
                                        headers={"content-type": "text/html; charset=latin-1"}))
    assert c.send(HttpRequest("GET", "https://careers.airbnb.com/a")).body == "Montréal"
