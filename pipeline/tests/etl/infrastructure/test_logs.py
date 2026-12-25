import io
import json

from etl.infrastructure.logs import JsonLog


def test_one_json_object_per_line_with_the_context():
    out = io.StringIO()
    log = JsonLog(out, worker="host:12")
    log.event(run_id=3, stage="extract", outcome="ok", duration_ms=1400)
    log.event(outcome="dead", error="TimeoutError: slow")
    lines = [json.loads(line) for line in out.getvalue().splitlines()]
    assert len(lines) == 2
    assert lines[0]["worker"] == "host:12" and lines[0]["duration_ms"] == 1400
    assert lines[1]["outcome"] == "dead"
    assert all("ts" in line for line in lines)
