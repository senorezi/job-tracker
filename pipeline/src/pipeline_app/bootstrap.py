"""Composition root: the one place that knows which pipelines exist, which database each
uses, and which adapter implements which port. The engine (etl) never imports a
pipeline; this module wires them together.
"""

import os
import socket
from collections.abc import Callable
from dataclasses import dataclass

import psycopg

from etl.application.ports import StageHandler
from etl.application.worker import Worker
from etl.domain.run import Pipeline
from etl.infrastructure.clock import SystemClock
from etl.infrastructure.logs import JsonLog
from etl.infrastructure.postgres_queue import PostgresRunQueue, PostgresWakeup
from jobtracker.application.stages import JobStages
from jobtracker.domain.pipeline import JOBS
from jobtracker.infrastructure.http_client import HttpxClient
from jobtracker.infrastructure.postgres_jobs import PostgresJobsRepository
from pipeline_app.settings import database_url


@dataclass(frozen=True)
class RegisteredPipeline:
    pipeline: Pipeline
    database: str
    handlers: Callable[[psycopg.Connection], dict[str, StageHandler]]  # given a connection to its database


def _job_handlers(conn: psycopg.Connection) -> dict[str, StageHandler]:
    return JobStages(PostgresJobsRepository(conn), HttpxClient(), SystemClock()).handlers()


PIPELINES: dict[str, RegisteredPipeline] = {
    "jobs": RegisteredPipeline(JOBS, "jobs", _job_handlers),
}


class UnknownPipeline(Exception):
    pass


def worker_id() -> str:
    return f"{socket.gethostname()}:{os.getpid()}"


def registered(pipeline_name: str) -> RegisteredPipeline:
    found = PIPELINES.get(pipeline_name)
    if found is None:
        raise UnknownPipeline(f"no pipeline named {pipeline_name!r} (known: {', '.join(PIPELINES)})")
    return found


def connect(database: str, purpose: str) -> psycopg.Connection:
    return psycopg.connect(database_url(database), autocommit=True, application_name=purpose)


def build_worker(pipeline_name: str, stage: str) -> Worker:
    found = registered(pipeline_name)
    if stage not in found.pipeline.stages:
        raise UnknownPipeline(f"{pipeline_name} has no stage {stage!r} (stages: {', '.join(found.pipeline.stages)})")
    # Two connections: one for the queue's and the stage's transactions, one that only LISTENs.
    conn = connect(found.database, f"worker {pipeline_name} {stage}")
    listen = connect(found.database, f"listen {pipeline_name} {stage}")
    me = worker_id()
    return Worker(found.pipeline, stage, found.handlers(conn)[stage], PostgresRunQueue(conn),
                  PostgresWakeup(listen, pipeline_name, stage), SystemClock(), JsonLog(worker=me), me)
