"""Composition root: the one place that knows which pipelines exist, which database each
uses, and which adapter implements which port. The engine (etl) never imports a
pipeline; this module wires them together.
"""

import os
import socket
from dataclasses import dataclass

import psycopg

from etl.application.ports import StageHandler
from etl.application.worker import Worker
from etl.domain.run import Pipeline
from etl.infrastructure.clock import SystemClock
from etl.infrastructure.logs import JsonLog
from etl.infrastructure.postgres_queue import PostgresRunQueue, PostgresWakeup
from pipeline_app.settings import database_url


@dataclass(frozen=True)
class RegisteredPipeline:
    pipeline: Pipeline
    database: str
    handlers: dict[str, StageHandler]


# Filled in as pipelines are built: the Job Tracker's arrives in its phase 2.
PIPELINES: dict[str, RegisteredPipeline] = {}


class UnknownPipeline(Exception):
    pass


def worker_id() -> str:
    return f"{socket.gethostname()}:{os.getpid()}"


def build_worker(pipeline_name: str, stage: str) -> Worker:
    registered = PIPELINES.get(pipeline_name)
    if registered is None:
        known = ", ".join(PIPELINES) or "none yet"
        raise UnknownPipeline(f"no pipeline named {pipeline_name!r} (known: {known})")
    if stage not in registered.handlers:
        raise UnknownPipeline(f"{pipeline_name} has no stage {stage!r} "
                              f"(stages: {', '.join(registered.pipeline.stages)})")
    url = database_url(registered.database)
    # Two connections: one for the queue's transactions, one that only LISTENs.
    queue_conn = psycopg.connect(url, autocommit=True, application_name=f"worker {pipeline_name} {stage}")
    listen_conn = psycopg.connect(url, autocommit=True, application_name=f"listen {pipeline_name} {stage}")
    me = worker_id()
    return Worker(registered.pipeline, stage, registered.handlers[stage], PostgresRunQueue(queue_conn),
                  PostgresWakeup(listen_conn, pipeline_name, stage), SystemClock(), JsonLog(worker=me), me)
