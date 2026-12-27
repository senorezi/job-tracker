import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PgJobsRepository } from "@/infrastructure/postgres/PgJobsRepository";
import { openPool } from "@/infrastructure/postgres/pool";
import { createTestDatabase, type TestDatabase } from "../support/database";

let db: TestDatabase;
let pool: pg.Pool;
let repo: PgJobsRepository;

beforeAll(async () => {
  db = await createTestDatabase();
  pool = openPool(db.url);
  repo = new PgJobsRepository(pool);
}, 30_000);

afterAll(async () => {
  await pool?.end();
  await db?.drop();
}, 30_000);

beforeEach(async () => {
  await db.client.query("TRUNCATE etl.runs, jobs.companies, jobs.jobs RESTART IDENTITY CASCADE");
});

async function company(name: string, status = "active", careersUrl = "https://careers.example.com/"): Promise<number> {
  const { rows } = await db.client.query(
    `INSERT INTO jobs.companies (name, careers_url, source_kind, url, payload, status)
     VALUES ($1, $2, 'facetwp', 'https://secret-settings.example.com/', '{"action": "x"}', $3) RETURNING id::int`,
    [name, careersUrl, status],
  );
  return rows[0].id;
}

type JobInput = { title?: string; firstSeen?: string; lastSeen?: string; removedOn?: string; baseline?: boolean; url?: string };
let nextExternalId = 1;

async function job(companyId: number, over: JobInput = {}): Promise<number> {
  const firstSeen = over.firstSeen ?? "2026-12-26";
  const { rows } = await db.client.query(
    `INSERT INTO jobs.jobs (company_id, external_id, title, team, location, url, first_seen, last_seen, removed_on, baseline)
     VALUES ($1, $2, $3, 'Engineering', 'Paris, France', $4, $5, $6, $7, $8) RETURNING id::int`,
    [
      companyId,
      String(nextExternalId++),
      over.title ?? "Systems Engineer",
      over.url ?? "https://careers.example.com/1/",
      firstSeen,
      over.lastSeen ?? firstSeen,
      over.removedOn ?? null,
      over.baseline ?? false,
    ],
  );
  return rows[0].id;
}

const happened = (jobId: number, day: string, kind: string, baseline = false, details: object | null = null) =>
  db.client.query("INSERT INTO jobs.job_events (job_id, day, kind, baseline, details) VALUES ($1, $2, $3, $4, $5)", [
    jobId,
    day,
    kind,
    baseline,
    details,
  ]);

const search = async (query: string) =>
  (await repo.jobs({ removed: false, words: query.split(" ").filter(Boolean), companyId: null })).map((j) => j.title);

describe("companies", () => {
  it("lists every company but the drafts, by name, with its open jobs and first day", async () => {
    const dropbox = await company("dropbox", "paused");
    const airbnb = await company("Airbnb");
    await company("Draft Inc", "draft");
    await job(airbnb, { firstSeen: "2026-12-26" });
    await job(airbnb, { firstSeen: "2026-12-28" });
    await job(airbnb, { firstSeen: "2026-12-26", removedOn: "2026-12-27" });
    expect(await repo.companies()).toEqual([
      {
        id: airbnb,
        name: "Airbnb",
        careersUrl: "https://careers.example.com/",
        status: "active",
        followingSince: "2026-12-26",
        openJobs: 2,
      },
      {
        id: dropbox,
        name: "dropbox",
        careersUrl: "https://careers.example.com/",
        status: "paused",
        followingSince: null,
        openJobs: 0,
      },
    ]);
  });

  it("drops a link that isn't https", async () => {
    await company("Airbnb", "active", "javascript:alert(1)");
    expect((await repo.companies())[0].careersUrl).toBeNull();
  });
});

describe("jobs", () => {
  it("gives open or removed jobs, with days as plain dates", async () => {
    const airbnb = await company("Airbnb");
    const open = await job(airbnb, { title: "Open", firstSeen: "2026-12-26", lastSeen: "2026-12-29", baseline: true });
    await job(airbnb, { title: "Gone", removedOn: "2026-12-28", url: "http://plain.example.com" });
    expect(await repo.jobs({ removed: false, words: [], companyId: null })).toEqual([
      {
        id: open,
        companyId: airbnb,
        company: "Airbnb",
        title: "Open",
        team: "Engineering",
        location: "Paris, France",
        url: "https://careers.example.com/1/",
        firstSeen: "2026-12-26",
        lastSeen: "2026-12-29",
        removedOn: null,
        baseline: true,
      },
    ]);
    const [gone] = await repo.jobs({ removed: true, words: [], companyId: null });
    expect(gone).toMatchObject({ title: "Gone", removedOn: "2026-12-28", url: null });
  });

  it("narrows to one company, and never shows a draft's jobs", async () => {
    const airbnb = await company("Airbnb");
    const dropbox = await company("Dropbox");
    const draft = await company("Draft", "draft");
    await job(airbnb, { title: "A" });
    await job(dropbox, { title: "B" });
    await job(draft, { title: "C" });
    const titles = async (companyId: number | null) =>
      (await repo.jobs({ removed: false, words: [], companyId })).map((j) => j.title);
    expect(await titles(null)).toEqual(["A", "B"]);
    expect(await titles(dropbox)).toEqual(["B"]);
    expect(await titles(draft)).toEqual([]);
  });
});

// The rule saved searches will use too.
describe("matching a search", () => {
  beforeEach(async () => {
    const airbnb = await company("Airbnb");
    for (const title of [
      "Senior Systems Engineer, Infrastructure",
      "Engineering Manager",
      "Gestionnaire principal(e), Amériques",
      "Trust & Safety Lead",
      "C++ Developer",
      "R&D Analyst",
      "100% Remote_Role",
    ]) {
      await job(airbnb, { title });
    }
  });

  it.each([
    ["systems engineer", ["Senior Systems Engineer, Infrastructure"]],
    ["engineer systems", ["Senior Systems Engineer, Infrastructure"]],
    ["ENGINEER", ["Engineering Manager", "Senior Systems Engineer, Infrastructure"]],
    ["gine", []],
    ["ameriques", ["Gestionnaire principal(e), Amériques"]],
    ["AMÉRIQUES", ["Gestionnaire principal(e), Amériques"]],
    ["c++", ["C++ Developer"]],
    ["&", ["R&D Analyst", "Trust & Safety Lead"]],
    ["r&d", ["R&D Analyst"]],
    ["principal(e)", ["Gestionnaire principal(e), Amériques"]],
    ["infrastructure manager", []],
    // Typed patterns are plain text.
    [".*", []],
    ["%", ["100% Remote_Role"]],
    ["[a-z]", []],
    ["\\w", []],
    ["(", ["Gestionnaire principal(e), Amériques"]],
    ["' OR 1=1", []],
  ])("%s", async (query, titles) => {
    expect((await search(query)).sort()).toEqual(titles);
  });
});

describe("events and baselines", () => {
  it("keeps a company's first load apart from what happened later", async () => {
    const airbnb = await company("Airbnb");
    const first = await job(airbnb, { title: "First", baseline: true });
    const second = await job(airbnb, { title: "Second", baseline: true });
    await happened(first, "2026-12-26", "added", true);
    await happened(second, "2026-12-26", "added", true);
    await happened(first, "2026-12-28", "changed", false, { title: ["Before", "First"] });
    await happened(second, "2026-12-29", "removed");

    expect(await repo.baselines("2026-12-26", null)).toEqual([
      { day: "2026-12-26", companyId: airbnb, company: "Airbnb", jobs: 2 },
    ]);
    expect(await repo.baselines("2026-12-27", null)).toEqual([]);
    const events = await repo.events("2026-12-26", null);
    expect(events.map((e) => [e.day, e.kind, e.title])).toEqual([
      ["2026-12-29", "removed", "Second"],
      ["2026-12-28", "changed", "First"],
    ]);
    expect(events[1]).toMatchObject({
      companyId: airbnb,
      company: "Airbnb",
      firstSeen: "2026-12-26",
      openedAtBaseline: true,
      details: { title: ["Before", "First"] },
    });
  });

  it("starts at the day asked for, and narrows to one company", async () => {
    const airbnb = await company("Airbnb");
    const dropbox = await company("Dropbox");
    await happened(await job(airbnb, { title: "Early" }), "2026-12-26", "added");
    await happened(await job(airbnb, { title: "Later" }), "2026-12-27", "added");
    await happened(await job(dropbox, { title: "Other" }), "2026-12-27", "added");
    const titles = async (...args: [string, number | null]) => (await repo.events(...args)).map((e) => e.title);
    expect(await titles("2026-12-27", null)).toEqual(["Later", "Other"]);
    expect(await titles("2026-12-26", dropbox)).toEqual(["Other"]);
  });
});

describe("runs", () => {
  const addRun = (companyId: number, createdAt: string, over: { mode?: string; pipeline?: string } = {}) =>
    db.client.query(
      `INSERT INTO etl.runs (pipeline, subject_id, mode, stage, state, created_at, finished_at, stage_times, stats)
       VALUES ($1, $2, $3, 'done', 'done', $4, $4::timestamptz + interval '1 minute', $5, $6)`,
      [
        over.pipeline ?? "jobs",
        companyId,
        over.mode ?? "scheduled",
        createdAt,
        { extract: { started: "2026-12-26T12:30:00.000Z", finished: "2026-12-26T12:30:46.000Z", attempts: 1 } },
        { pages: 20, parsed: 194, added: 194, removed: 0, baseline: true },
      ],
    );

  it("gives the scheduled runs, newest first", async () => {
    const airbnb = await company("Airbnb");
    await addRun(airbnb, "2026-12-26T12:30:00Z");
    await addRun(airbnb, "2026-12-27T12:30:00Z");
    await addRun(airbnb, "2026-12-27T15:00:00Z", { mode: "test" });
    await addRun(airbnb, "2026-12-27T15:00:00Z", { pipeline: "other" });
    const runs = await repo.runs("2026-12-26", null);
    expect(runs.map((r) => r.createdAt)).toEqual(["2026-12-27T12:30:00.000Z", "2026-12-26T12:30:00.000Z"]);
    expect(runs[0]).toEqual({
      id: 2,
      companyId: airbnb,
      company: "Airbnb",
      createdAt: "2026-12-27T12:30:00.000Z",
      finishedAt: "2026-12-27T12:31:00.000Z",
      stage: "done",
      state: "done",
      attempts: 0,
      lastError: null,
      stageTimes: { extract: { started: "2026-12-26T12:30:00.000Z", finished: "2026-12-26T12:30:46.000Z", attempts: 1 } },
      stats: { pages: 20, parsed: 194, added: 194, removed: 0, baseline: true },
    });
  });

  it("starts at midnight Eastern", async () => {
    const airbnb = await company("Airbnb");
    await addRun(airbnb, "2026-12-27T04:59:00Z"); // 11:59 PM on Dec 26
    await addRun(airbnb, "2026-12-27T05:01:00Z"); // 12:01 AM on Dec 27
    expect((await repo.runs("2026-12-27", null)).map((r) => r.id)).toEqual([2]);
  });
});

describe("the website's rights", () => {
  it("cover only what the pages show, where the tests can check it", async () => {
    const { rows } = await pool.query("SELECT current_user AS role");
    // CI always checks; see tests/support/database.ts.
    if (process.env.CI) expect(rows[0].role).toBe("jobs-web");
    if (rows[0].role !== "jobs-web") return;
    for (const hidden of ["payload FROM jobs.companies", "locked_by FROM etl.runs", "body FROM jobs.raw_responses"]) {
      await expect(pool.query(`SELECT ${hidden}`)).rejects.toThrow(/permission denied/);
    }
  });
});

describe("the pool", () => {
  it("can't write, whatever the role may do", async () => {
    await expect(pool.query("DELETE FROM jobs.companies")).rejects.toThrow(/read-only transaction/);
  });

  it("gives up on a slow query", async () => {
    const { rows } = await pool.query("SHOW statement_timeout");
    expect(rows[0].statement_timeout).toBe("5s");
  });

  it("survives losing its connections, as when Postgres restarts", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await pool.query("SELECT 1");
    await db.client.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'job-tracker-web'");
    await vi.waitFor(() => expect(log).toHaveBeenCalled());
    expect((await pool.query("SELECT 1 AS one")).rows).toEqual([{ one: 1 }]);
    log.mockRestore();
  });
});
