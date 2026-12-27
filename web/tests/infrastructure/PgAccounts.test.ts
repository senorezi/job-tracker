import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SessionTokens } from "@/infrastructure/auth/SessionTokens";
import { PgAccounts } from "@/infrastructure/postgres/PgAccounts";
import { openPool } from "@/infrastructure/postgres/pool";
import { createTestDatabase, type TestDatabase } from "../support/database";

let db: TestDatabase;
let pool: pg.Pool;
let store: PgAccounts;
const tokens = new SessionTokens();
const NOW = new Date("2026-12-27T15:00:00Z");
const LATER = new Date("2027-01-26T15:00:00Z");
const ADA = { googleSub: "g-ada", email: "ada@example.com", name: "Ada", role: "user" } as const;

beforeAll(async () => {
  db = await createTestDatabase();
  pool = openPool(db.url);
  store = new PgAccounts(pool);
}, 30_000);

afterAll(async () => {
  await pool?.end();
  await db?.drop();
}, 30_000);

beforeEach(async () => {
  await db.client.query("TRUNCATE accounts.users, jobs.company_requests RESTART IDENTITY CASCADE");
});

async function signIn(person: Parameters<PgAccounts["signIn"]>[0] = ADA, expiresAt = LATER, now = NOW) {
  const token = tokens.create();
  await store.signIn(person, { tokenHash: tokens.hash(token), expiresAt }, now);
  return token;
}
const userOf = (token: string, now = NOW) => store.userBySession(tokens.hash(token), now);
const rows = async (sql: string) => (await db.client.query(sql)).rows;

describe("PgAccounts", () => {
  it("creates a person once, and updates them when they come back", async () => {
    const first = await signIn();
    expect(await userOf(first)).toEqual({ id: 1, email: "ada@example.com", name: "Ada", role: "user" });
    await signIn({ ...ADA, email: "ada@new.example.com", name: null, role: "owner" });
    expect(await userOf(first)).toEqual({ id: 1, email: "ada@new.example.com", name: null, role: "owner" });
    expect(await rows("SELECT 1 FROM accounts.users")).toHaveLength(1);
  });

  it("stores a session's token only as a hash", async () => {
    const token = await signIn();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const [{ session }] = await rows("SELECT s::text || encode(s.token_hash, 'escape') AS session FROM accounts.sessions s");
    expect(session).not.toContain(token);
    expect(await rows("SELECT token_hash FROM accounts.sessions")).toEqual([{ token_hash: tokens.hash(token) }]);
  });

  it("knows nobody by an expired session or a token it didn't give out", async () => {
    const token = await signIn();
    expect(await userOf(token, LATER)).toBeNull();
    expect(await userOf(tokens.create())).toBeNull();
  });

  it("clears expired sessions away when someone signs in", async () => {
    await signIn(ADA, NOW);
    const token = await signIn({ ...ADA, googleSub: "g-bob" });
    expect(await rows("SELECT token_hash FROM accounts.sessions")).toEqual([{ token_hash: tokens.hash(token) }]);
  });

  it("ends one session, or all of one person's", async () => {
    const [phone, laptop, tablet] = [await signIn(), await signIn(), await signIn()];
    const bob = await signIn({ ...ADA, googleSub: "g-bob" });
    await store.endSession(tokens.hash(phone));
    expect(await userOf(phone)).toBeNull();
    expect(await userOf(laptop)).not.toBeNull();
    await store.endSessions(1);
    expect(await userOf(laptop)).toBeNull();
    expect(await userOf(tablet)).toBeNull();
    expect(await userOf(bob)).not.toBeNull();
  });

  it("deletes a person with everything of theirs, and keeps what they requested without them or their note", async () => {
    await signIn();
    const bob = await signIn({ ...ADA, googleSub: "g-bob" });
    for (const id of [1, 2]) {
      await db.client.query("INSERT INTO jobs.saved_searches (user_id, query) VALUES ($1, 'engineer')", [id]);
      await db.client.query(
        "INSERT INTO jobs.company_requests (user_id, name, careers_url, note) VALUES ($1::bigint, 'X', 'https://x.example.com', 'I am ' || $1::bigint)",
        [id],
      );
    }
    await store.deleteUser(1);
    expect(await rows("SELECT id::int FROM accounts.users")).toEqual([{ id: 2 }]);
    expect(await rows("SELECT user_id::int FROM accounts.sessions")).toEqual([{ user_id: 2 }]);
    expect(await rows("SELECT user_id::int FROM jobs.saved_searches")).toEqual([{ user_id: 2 }]);
    expect(await rows("SELECT user_id::int, note FROM jobs.company_requests ORDER BY id")).toEqual([
      { user_id: null, note: null },
      { user_id: 2, note: "I am 2" },
    ]);
    expect(await userOf(bob)).not.toBeNull();
  });
});

describe("the website's connection", () => {
  it("writes nothing outside a transaction that says so", async () => {
    await expect(pool.query("DELETE FROM accounts.users")).rejects.toThrow(/read-only/);
  });
});
