// A throwaway Postgres database for the tests that need one, built from the pipeline's own
// migrations: a schema change in Python that the website doesn't follow fails here.
//
// Like the pipeline's tests (pipeline/tests/conftest.py), it reads PIPELINE_TEST_DATABASE_URL
// from the environment or pipeline/.env, and fails without it instead of skipping: a green
// run must mean the queries were really tested.
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";

const PIPELINE = path.join(__dirname, "..", "..", "..", "pipeline");
const SETTING = "PIPELINE_TEST_DATABASE_URL";

function baseUrl(): string {
  const file = path.join(PIPELINE, ".env");
  const fromFile = existsSync(file) ? readFileSync(file, "utf8").match(new RegExp(`^${SETTING}=(.+)$`, "m"))?.[1].trim() : "";
  const url = process.env[SETTING] || fromFile;
  if (!url) throw new Error(`${SETTING} isn't set. These tests need Postgres: see "Setting up Postgres" in docs/job-tracker.md.`);
  return url;
}

async function onServer(sql: string): Promise<void> {
  const client = new pg.Client({ connectionString: baseUrl() });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

/** Every migration, in the pipeline's order: by number, then etl, jobs, accounts. */
function migrations(): string[] {
  const root = path.join(PIPELINE, "migrations");
  const files = ["etl", "jobs", "accounts"].flatMap((schema, order) => {
    const dir = path.join(root, schema);
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter((f) => f.endsWith(".sql")).map((f) => ({ file: path.join(dir, f), number: f.slice(0, 4), order }));
  });
  files.sort((a, b) => a.number.localeCompare(b.number) || a.order - b.order);
  return files.map(({ file }) => readFileSync(file, "utf8"));
}

export type TestDatabase = { url: string; client: pg.Client; drop: () => Promise<void> };

/**
 * A new database with every table, and a connection to fill it with.
 *
 * With a role that may create others (CI's), whoever connects later gets only the rights
 * the website has on the server (scripts/web-grants.sql), so a query that needs more fails
 * here first. The PC's and the server's own role can't, so there the queries run as it is.
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  const name = `web_test_${randomUUID().slice(0, 12).replaceAll("-", "")}`;
  await onServer(`CREATE DATABASE ${name}`);
  const url = new URL(baseUrl());
  url.pathname = `/${name}`;
  const client = new pg.Client({ connectionString: url.href });
  await client.connect();
  for (const sql of migrations()) await client.query(sql);
  const { rows } = await client.query("SELECT rolsuper FROM pg_roles WHERE rolname = current_user");
  if (rows[0].rolsuper) {
    const exists = await client.query("SELECT 1 FROM pg_roles WHERE rolname = 'jobs-web'");
    if (exists.rowCount === 0) await client.query('CREATE ROLE "jobs-web"');
    await client.query(readFileSync(path.join(PIPELINE, "..", "scripts", "web-grants.sql"), "utf8"));
    await client.query(`ALTER DATABASE ${name} SET role = 'jobs-web'`);
  }
  return {
    url: url.href,
    client,
    drop: async () => {
      await client.end();
      await onServer(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    },
  };
}
