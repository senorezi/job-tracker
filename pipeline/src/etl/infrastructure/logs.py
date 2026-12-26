"""Structured logs: one JSON object per line on stdout, which journald keeps on the server
(journalctl -u 'job-tracker-worker@*' -o cat | jq)."""

import json
import sys
from datetime import datetime, timezone


class JsonLog:
    def __init__(self, stream=None, **context):
        self.stream = stream or sys.stdout
        self.context = context  # added to every line, such as the worker's id

    def event(self, **fields) -> None:
        line = {"ts": datetime.now(timezone.utc).isoformat(timespec="milliseconds"), **self.context, **fields}
        self.stream.write(json.dumps(line, default=str) + "\n")
        self.stream.flush()
