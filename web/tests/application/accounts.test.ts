import { afterEach, describe, expect, it, vi } from "vitest";
import type { AccountStore, GoogleAccount, NewSession } from "@/core/application/accountPorts";
import { makeAccounts } from "@/core/application/accounts";
import type { User } from "@/core/domain/accounts";

const DAY = 24 * 3_600_000;
const ADA: GoogleAccount = { sub: "g-ada", email: "ada@example.com", emailVerified: true, firstName: "Ada" };

afterEach(() => vi.restoreAllMocks());

/** Users and sessions in memory, keyed the way the database keys them. */
class FakeStore implements AccountStore {
  users = new Map<string, User>();
  sessions = new Map<string, { userId: number; expiresAt: Date }>();
  async signIn(person: Omit<User, "id"> & { googleSub: string }, session: NewSession, now: Date) {
    for (const [hash, s] of this.sessions) if (s.expiresAt <= now) this.sessions.delete(hash);
    const { googleSub, ...rest } = person;
    const id = this.users.get(googleSub)?.id ?? this.users.size + 1;
    this.users.set(googleSub, { id, ...rest });
    this.sessions.set(session.tokenHash.toString(), { userId: id, expiresAt: session.expiresAt });
  }
  async userBySession(tokenHash: Uint8Array, now: Date) {
    const session = this.sessions.get(tokenHash.toString());
    if (!session || session.expiresAt <= now) return null;
    return [...this.users.values()].find((u) => u.id === session.userId) ?? null;
  }
  async endSession(tokenHash: Uint8Array) {
    this.sessions.delete(tokenHash.toString());
  }
  async endSessions(userId: number) {
    for (const [hash, s] of this.sessions) if (s.userId === userId) this.sessions.delete(hash);
  }
  async deleteUser(userId: number) {
    await this.endSessions(userId);
    for (const [sub, u] of this.users) if (u.id === userId) this.users.delete(sub);
  }
}

function setup({ ownerEmail = "owner@example.com" } = {}) {
  let now = new Date("2026-12-27T15:00:00Z");
  let made = 0;
  let account = ADA;
  const store = new FakeStore();
  const identify = vi.fn(async () => account);
  const signed = new Map<string, Record<string, unknown>>();
  const accounts = makeAccounts({
    identity: {
      signInRequest: () => ({ url: "https://accounts.google.com/x", state: "s1", nonce: "n1", verifier: "v1" }),
      identify,
    },
    signer: {
      sign: (payload) => {
        const token = `signed-${signed.size}`;
        signed.set(token, payload);
        return token;
      },
      verify: (token) => signed.get(token) ?? null,
    },
    tokens: {
      create: () => `token-${++made}`,
      hash: (token) => new TextEncoder().encode(`hash of ${token}`),
    },
    store,
    clock: { now: () => now },
    ownerEmail,
  });
  return {
    accounts,
    store,
    identify,
    advance: (ms: number) => (now = new Date(now.getTime() + ms)),
    /** The whole round trip, as this Google account. */
    signIn: async (as: GoogleAccount = ADA) => {
      account = as;
      const { pending } = accounts.startSignIn("/searches");
      const result = await accounts.finishSignIn({ code: "c1", state: "s1", error: null }, pending);
      if (!result.ok) throw new Error(result.reason);
      return result.token;
    },
  };
}

describe("signing in", () => {
  it("creates an account the first time, and a 30-day session", async () => {
    const { accounts, store, identify } = setup();
    const start = accounts.startSignIn("/jobs?q=engineer");
    expect(start).toMatchObject({ redirectTo: "https://accounts.google.com/x", maxAge: 600 });
    const result = await accounts.finishSignIn({ code: "c1", state: "s1", error: null }, start.pending);
    expect(result).toEqual({ ok: true, token: "token-1", maxAge: 30 * 24 * 3600, returnTo: "/jobs?q=engineer" });
    expect(identify).toHaveBeenCalledWith("c1", "v1", "n1");
    expect(await accounts.userOf("token-1")).toEqual({ id: 1, email: "ada@example.com", name: "Ada", role: "user" });
    // The token itself is never stored.
    expect([...store.sessions.keys()].join()).not.toContain("token-1");
  });

  it("finds the same person by their Google id, even after their email changed", async () => {
    const { accounts, signIn, store } = setup();
    const first = await signIn();
    const second = await signIn({ ...ADA, email: "ada@new.example.com" });
    expect(store.users.size).toBe(1);
    // Both browsers are signed in, as one person.
    expect((await accounts.userOf(first))?.email).toBe("ada@new.example.com");
    expect((await accounts.userOf(second))?.id).toBe(1);
  });

  it("makes only the verified owner's address the owner, at every sign-in", async () => {
    const roleOf = async (account: Partial<GoogleAccount>, ownerEmail?: string) => {
      const { accounts, signIn } = setup({ ownerEmail });
      return (await accounts.userOf(await signIn({ ...ADA, ...account })))?.role;
    };
    expect(await roleOf({ email: "Owner@Example.com" }, " owner@example.com ")).toBe("owner");
    expect(await roleOf({ email: "owner@example.com", emailVerified: false })).toBe("user");
    expect(await roleOf({})).toBe("user");
    expect(await roleOf({ email: "owner@example.com" }, "")).toBe("user"); // no owner set
    const { accounts, signIn } = setup();
    await signIn({ ...ADA, email: "owner@example.com" });
    expect((await accounts.userOf(await signIn(ADA)))?.role).toBe("user");
  });

  it("refuses an answer this browser didn't ask for, without asking Google", async () => {
    const { accounts, identify, advance, store } = setup();
    const { pending } = accounts.startSignIn("/");
    const answer = { code: "c1", state: "s1", error: null };
    const refused = { ok: false, reason: "failed", returnTo: null };
    expect(await accounts.finishSignIn({ ...answer, state: "other" }, pending)).toEqual(refused);
    expect(await accounts.finishSignIn({ ...answer, code: null }, pending)).toEqual({ ...refused, returnTo: "/" });
    expect(await accounts.finishSignIn(answer, null)).toEqual(refused);
    expect(await accounts.finishSignIn(answer, "forged")).toEqual(refused);
    advance(10 * 60_000);
    expect(await accounts.finishSignIn(answer, pending)).toEqual(refused);
    expect(identify).not.toHaveBeenCalled();
    expect(store.users.size).toBe(0);
  });

  it("tells a sign-in the person cancelled from one that failed", async () => {
    const { accounts, identify } = setup();
    const { pending } = accounts.startSignIn("/jobs");
    expect(await accounts.finishSignIn({ code: null, state: "s1", error: "access_denied" }, pending)).toEqual({
      ok: false,
      reason: "cancelled",
      returnTo: "/jobs",
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    identify.mockRejectedValue(new Error("Google's token endpoint answered 400"));
    expect(await accounts.finishSignIn({ code: "c1", state: "s1", error: null }, pending)).toEqual({
      ok: false,
      reason: "failed",
      returnTo: "/jobs",
    });
    // Nothing about the person in the log.
    expect(log.mock.calls.flat().join(" ")).toBe("Sign-in failed: Google's token endpoint answered 400");
  });
});

describe("a session", () => {
  it("ends after 30 days, and is cleared away at the next sign-in", async () => {
    const { accounts, signIn, advance, store } = setup();
    const token = await signIn();
    advance(30 * DAY - 1);
    expect(await accounts.userOf(token)).not.toBeNull();
    advance(1);
    expect(await accounts.userOf(token)).toBeNull();
    await signIn();
    expect(store.sessions.size).toBe(1);
  });

  it("is nobody's without a token, or with one that isn't ours", async () => {
    const { accounts } = setup();
    expect(await accounts.userOf(null)).toBeNull();
    expect(await accounts.userOf("made-up")).toBeNull();
  });

  it("signing out ends this browser's, and signing out everywhere ends all of them", async () => {
    const { accounts, signIn } = setup();
    const [phone, laptop, other] = [await signIn(), await signIn(), await signIn({ ...ADA, sub: "g-bob" })];
    await accounts.signOut(phone);
    expect(await accounts.userOf(phone)).toBeNull();
    expect(await accounts.userOf(laptop)).not.toBeNull();
    const again = await signIn();
    await accounts.signOutEverywhere(laptop);
    expect(await accounts.userOf(laptop)).toBeNull();
    expect(await accounts.userOf(again)).toBeNull();
    expect(await accounts.userOf(other)).not.toBeNull();
    await accounts.signOut(null); // nothing to end
  });

  it("goes with the account", async () => {
    const { accounts, signIn, store } = setup();
    const token = await signIn();
    await accounts.deleteAccount(1);
    expect(await accounts.userOf(token)).toBeNull();
    expect(store.users.size).toBe(0);
  });
});
