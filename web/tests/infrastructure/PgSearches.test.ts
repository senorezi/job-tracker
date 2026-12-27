import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PgJobsRepository } from "@/infrastructure/postgres/PgJobsRepository";
import { PgSearches } from "@/infrastructure/postgres/PgSearches";
import { openPool } from "@/infrastructure/postgres/pool";
import { createTestDatabase, type TestDatabase } from "../support/database";

let db: TestDatabase;
let pool: pg.Pool;
let store: PgSearches;
let repo: PgJobsRepository;
const [ADA, BOB] = [1, 2];
const at = (time: string) => new Date(`2026-12-${time}Z`);

beforeAll(async () => {
  db = await createTestDatabase();
  pool = openPool(db.url);
  store = new PgSearches(pool);
  repo = new PgJobsRepository(pool);
}, 30_000);

afterAll(async () => {
  await pool?.end();
  await db?.drop();
}, 30_000);

beforeEach(async () => {
  await db.client.query("TRUNCATE accounts.users, jobs.companies, jobs.jobs, jobs.company_requests RESTART IDENTITY CASCADE");
  await db.client.query("INSERT INTO accounts.users (google_sub, email) VALUES ('a', 'a@example.com'), ('b', 'b@example.com')");
  await db.client.query(
    `INSERT INTO jobs.companies (name, careers_url, source_kind, url, status)
     SELECT name, 'https://c.example.com/', 'facetwp', 'https://c.example.com/', status
     FROM (VALUES (1, 'Airbnb', 'active'), (2, 'Dropbox', 'active'), (3, 'Draft', 'draft')) AS c (n, name, status) ORDER BY n`,
  );
});

const anywhere = (query: string) => ({ query, companyIds: [] });

describe("saved searches", () => {
  it("are kept per person, in the order they were added", async () => {
    await store.addSearch(ADA, { query: "sre", companyIds: [1, 2] }, 3);
    await store.addSearch(BOB, anywhere("designer"), 3);
    await store.addSearch(ADA, anywhere("engineer"), 3);
    expect(await store.searches(ADA)).toEqual([
      { id: 1, query: "sre", companyIds: [1, 2] },
      { id: 3, query: "engineer", companyIds: [] },
    ]);
  });

  it("stop at the limit, even when several arrive at once", async () => {
    const added = await Promise.all(["one", "two", "three", "four", "five"].map((q) => store.addSearch(ADA, anywhere(q), 3)));
    expect(added.filter(Boolean)).toHaveLength(3);
    expect(await store.searches(ADA)).toHaveLength(3);
    expect(await store.addSearch(BOB, anywhere("mine"), 3)).toBe(true);
  });

  it("can only be changed or removed by the person who saved them", async () => {
    await store.addSearch(ADA, anywhere("sre"), 3);
    expect(await store.changeSearch(BOB, 1, anywhere("hacked"))).toBe(false);
    expect(await store.removeSearch(BOB, 1)).toBe(false);
    expect(await store.searches(ADA)).toEqual([{ id: 1, query: "sre", companyIds: [] }]);
    expect(await store.changeSearch(ADA, 1, { query: "site reliability", companyIds: [2] })).toBe(true);
    expect(await store.searches(ADA)).toEqual([{ id: 1, query: "site reliability", companyIds: [2] }]);
    expect(await store.removeSearch(ADA, 1)).toBe(true);
    expect(await store.removeSearch(ADA, 1)).toBe(false);
  });

  it("aren't saved for someone whose account is gone", async () => {
    await db.client.query("DELETE FROM accounts.users WHERE id = 1");
    expect(await store.addSearch(ADA, anywhere("sre"), 3)).toBe(false);
  });
});

describe("visits", () => {
  it("count what's new from the end of the visit before, not from the last reload", async () => {
    expect(await store.visit(ADA, at("27T15:00:00"))).toBeNull(); // the first: nothing to compare with
    expect(await store.visit(ADA, at("27T15:30:00"))).toBeNull(); // still the first
    expect(await store.visit(ADA, at("29T09:00:00"))).toEqual(at("27T15:30:00"));
    expect(await store.visit(ADA, at("29T09:59:00"))).toEqual(at("27T15:30:00")); // a reload keeps it
    expect(await store.visit(ADA, at("29T10:58:00"))).toEqual(at("27T15:30:00"));
    expect(await store.visit(ADA, at("29T12:00:00"))).toEqual(at("29T10:58:00"));
    expect(await store.visit(BOB, at("29T12:00:00"))).toBeNull();
  });
});

describe("company requests", () => {
  const ask = (name: string, note: string | null = null) => ({ name, careersUrl: "https://x.example.com/jobs", note });

  it("are kept per person, newest first, with what came of them", async () => {
    await store.addRequest(ADA, ask("Dropbox", "Remote roles"), 3);
    await store.addRequest(ADA, ask("Stripe"), 3);
    await store.addRequest(BOB, ask("Other"), 3);
    await db.client.query("UPDATE jobs.company_requests SET status = 'accepted', company_id = 2, decided_at = now() WHERE id = 1");
    await db.client.query("UPDATE jobs.company_requests SET created_at = '2026-12-28T03:00:00Z'"); // Dec 27, Eastern
    await db.client.query(
      `INSERT INTO jobs.jobs (company_id, external_id, title, url, first_seen, last_seen)
       VALUES (2, 'x', 'A', 'https://x.example.com', '2026-12-29', '2026-12-30')`,
    );
    expect(await store.requests(ADA)).toEqual([
      { id: 2, name: "Stripe", careersUrl: "https://x.example.com/jobs", note: null, status: "pending", askedOn: "2026-12-27", followingSince: null },
      { id: 1, name: "Dropbox", careersUrl: "https://x.example.com/jobs", note: "Remote roles", status: "accepted", askedOn: "2026-12-27", followingSince: "2026-12-29" },
    ]);
  });

  it("stop at 3 waiting; a decided one makes room", async () => {
    const added = await Promise.all(["A", "B", "C", "D"].map((n) => store.addRequest(ADA, ask(n), 3)));
    expect(added.filter(Boolean)).toHaveLength(3);
    await db.client.query("UPDATE jobs.company_requests SET status = 'declined', decided_at = now() WHERE id = (SELECT min(id) FROM jobs.company_requests)");
    expect(await store.addRequest(ADA, ask("E"), 3)).toBe(true);
  });
});

describe("what a search matches", () => {
  type Extra = { removedOn?: string; baseline?: boolean; location?: string };
  let external = 0;

  async function job(companyId: number, title: string, { removedOn, baseline = false, location }: Extra = {}) {
    const { rows } = await db.client.query(
      `INSERT INTO jobs.jobs (company_id, external_id, title, url, location, first_seen, last_seen, removed_on, baseline)
       VALUES ($1, $2, $3, 'https://x.example.com', $4, '2026-12-20', '2026-12-28', $5, $6) RETURNING id::int`,
      [companyId, `e${++external}`, title, location ?? null, removedOn ?? null, baseline],
    );
    return rows[0].id as number;
  }
  const happened = (jobId: number, kind: string, when: string, baseline = false) =>
    db.client.query("INSERT INTO jobs.job_events (job_id, day, kind, baseline, created_at) VALUES ($1, $2::timestamptz::date, $3, $4, $2)", [
      jobId, `2026-12-${when}Z`, kind, baseline,
    ]);
  const find = (query: string, companyIds: number[] = [], newSince: Date | null = null) =>
    repo.matching({ words: query.split(" "), companyIds, since: "2026-12-01", newSince });
  const titles = async (query: string, companyIds?: number[]) => (await find(query, companyIds)).open.map((j) => j.title);

  it("is every word, in any order, ignoring case and accents, in the title only", async () => {
    await job(1, "Senior Systems Engineer, Infrastructure");
    await job(1, "Engineering Manager");
    await job(2, "Développeur Systèmes", { location: "Engineer City" });
    await job(3, "Engineer at a draft company");
    expect(await titles("engineer")).toEqual(["Engineering Manager", "Senior Systems Engineer, Infrastructure"]);
    expect(await titles("engineer SYSTEMS")).toEqual(["Senior Systems Engineer, Infrastructure"]);
    expect(await titles("systemes")).toEqual(["Développeur Systèmes"]);
    expect(await titles("gine")).toEqual([]);
  });

  it("is limited to the companies chosen", async () => {
    await job(1, "Engineer A");
    await job(2, "Engineer B");
    expect(await titles("engineer", [2])).toEqual(["Engineer B"]);
    expect(await titles("engineer", [1, 2])).toEqual(["Engineer A", "Engineer B"]);
  });

  it("splits open jobs from what happened, leaving out a company's first load", async () => {
    const gone = await job(1, "Engineer, gone", { removedOn: "2026-12-28" });
    const first = await job(1, "Engineer, first load", { baseline: true });
    const other = await job(1, "Designer");
    await happened(first, "added", "20T12:30:00", true);
    await happened(gone, "removed", "28T12:30:00");
    await happened(other, "added", "28T12:30:00");
    const { open, events } = await find("engineer");
    expect(open.map((j) => j.title)).toEqual(["Engineer, first load"]);
    expect(events.map((e) => [e.kind, e.title])).toEqual([["removed", "Engineer, gone"]]);
  });

  it("counts as new each job still open that appeared since the last visit, once", async () => {
    const before = await job(1, "Engineer before");
    const after = await job(1, "Engineer after");
    const back = await job(1, "Engineer back twice");
    const gone = await job(1, "Engineer gone again", { removedOn: "2026-12-28" });
    const reworded = await job(1, "Engineer reworded");
    await happened(before, "added", "26T12:30:00");
    await happened(after, "added", "28T12:30:00");
    await happened(back, "added", "27T18:30:00");
    await happened(back, "reopened", "28T12:30:00");
    await happened(gone, "added", "27T18:30:00");
    await happened(reworded, "changed", "28T12:30:00");
    expect((await find("engineer", [], at("27T15:00:00"))).added).toBe(2);
    expect((await find("engineer")).added).toBe(0); // no visit before
  });
});
