# 0002. The work queue lives in Postgres, not a message broker

Status: accepted, 2026-12-25

## Context

Stages hand runs to each other. The usual tools are a broker (RabbitMQ, Kafka, Redis streams, SQS) or a table. The load is a few runs a day per company, a few dozen companies at most.

## Decision

A table, `etl.runs`, is the queue. A run's `stage` and `state` say which worker may take it. Workers claim with `UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED LIMIT 1)`, so two never take the same run and none waits on another. Finishing a stage sends `NOTIFY etl_<pipeline>_<stage>` inside the same transaction, so the next worker wakes only after the change has committed. Workers also check every 60 seconds, so a lost notification only delays.

Retries are columns, not a second queue: `attempts`, `available_at` (1, 5, then 25 minutes), and `dead` after 3 retries. A run whose worker died (left `running` for 15 minutes) counts as a failure, so a run that crashes its worker can't loop forever. A worker that lost its run can't complete it: every update checks `locked_by`.

## Consequences

- The queue and the data commit together: a run never says "loaded" while its jobs aren't there, which a broker plus a database can't promise without an outbox.
- The run log is the queue, so the Pipeline page reads the same rows the workers use.
- Throughput is bounded by Postgres, far above what this needs. A broker would be worth it with many consumers per message, fan-out to other systems, or thousands of runs a second.
