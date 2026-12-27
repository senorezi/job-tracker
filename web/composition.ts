// Composition root: the one place that knows which adapter implements which port.
// Server only: it opens the database, which must never reach the browser bundle.
import "server-only";

import { makeJobsUseCases, type JobsUseCases } from "./core/application/jobsUseCases";
import { loadConfig } from "./infrastructure/config";
import { PgJobsRepository } from "./infrastructure/postgres/PgJobsRepository";
import { openPool } from "./infrastructure/postgres/pool";

let useCases: JobsUseCases | null = null;

/** The use cases, wired to Postgres. Built on first use, then shared. */
export function services(): JobsUseCases {
  useCases ??= makeJobsUseCases({
    repo: new PgJobsRepository(openPool(loadConfig().databaseUrl)),
    clock: { now: () => new Date() },
  });
  return useCases;
}
