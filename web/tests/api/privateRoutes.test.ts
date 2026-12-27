import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InvalidInputError, NotFoundError } from "@/core/application/errors";
import type { FinishResult } from "@/core/application/accounts";

const SITE = "https://jobs.example.com";
const ADA = { id: 9, email: "ada@example.com", name: "Ada", role: "user" };

const accounts = vi.hoisted(() => ({
  startSignIn: vi.fn(), finishSignIn: vi.fn(), userOf: vi.fn(),
  signOut: vi.fn(), signOutEverywhere: vi.fn(), deleteAccount: vi.fn(),
}));
const searches = vi.hoisted(() => ({
  mySearches: vi.fn(), addSearch: vi.fn(), changeSearch: vi.fn(), removeSearch: vi.fn(),
  myRequests: vi.fn(), requestCompany: vi.fn(),
}));
const wiring = vi.hoisted(() => ({ ready: true }));
vi.mock("@/composition", () => ({
  accountServices: () => (wiring.ready ? accounts : null),
  searchServices: () => searches,
  siteUrl: () => "https://jobs.example.com",
}));
vi.mock("next/server", async (original) => ({ ...(await original<object>()), connection: async () => {} }));

import { GET as callback } from "@/app/api/auth/google/callback/route";
import { GET as signIn } from "@/app/api/auth/google/route";
import { POST as signOut } from "@/app/api/auth/sign-out/route";
import { GET as getRequests, POST as addRequest } from "@/app/api/me/requests/route";
import { DELETE as deleteMe, GET as getMe } from "@/app/api/me/route";
import { DELETE as removeSearch, GET as getSearches, POST as addSearch, PUT as changeSearch } from "@/app/api/me/searches/route";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  wiring.ready = true;
  accounts.userOf.mockImplementation(async (token) => (token === "good" ? ADA : null));
  for (const useCase of Object.values(searches)) useCase.mockResolvedValue({ fine: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

type Options = { method?: string; body?: unknown; cookie?: string | null; origin?: string | null };

/** A request as a signed-in person's own browser sends it, unless told otherwise. */
function request(path: string, { method = "GET", body, cookie = "jt_session=good", origin = SITE }: Options = {}) {
  const headers = new Headers();
  if (cookie) headers.set("cookie", cookie);
  if (origin) headers.set("origin", origin);
  return new NextRequest(`http://127.0.0.1:3002${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

const SEARCH = { query: "sre", companyIds: [] };
const REQUEST = { name: "Stripe", careersUrl: "https://stripe.com/jobs", note: "" };

const reads = [
  ["GET /api/me/searches", (o?: Options) => getSearches(request("/api/me/searches", o))],
  ["GET /api/me/requests", (o?: Options) => getRequests(request("/api/me/requests", o))],
] as const;
const writes = [
  ["POST /api/me/searches", (o?: Options) => addSearch(request("/api/me/searches", { method: "POST", body: SEARCH, ...o }))],
  ["PUT /api/me/searches", (o?: Options) => changeSearch(request("/api/me/searches?id=5", { method: "PUT", body: SEARCH, ...o }))],
  ["DELETE /api/me/searches", (o?: Options) => removeSearch(request("/api/me/searches?id=5", { method: "DELETE", ...o }))],
  ["POST /api/me/requests", (o?: Options) => addRequest(request("/api/me/requests", { method: "POST", body: REQUEST, ...o }))],
  ["DELETE /api/me", (o?: Options) => deleteMe(request("/api/me", { method: "DELETE", ...o }))],
] as const;

/** Nothing was done, and a refusal isn't an error worth a line in the server's log. */
const untouched = () => {
  expect(console.error).not.toHaveBeenCalled();
  for (const useCase of [...Object.values(searches), accounts.deleteAccount]) expect(useCase).not.toHaveBeenCalled();
};

describe("the private API", () => {
  it.each([...reads, ...writes])("%s answers the person signed in, never stored", async (_, call) => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it.each([...reads, ...writes])("%s refuses anyone else with 401", async (_, call) => {
    for (const cookie of [null, "jt_session=expired", "other=good"]) {
      const res = await call({ cookie });
      expect(res.status).toBe(401);
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    }
    wiring.ready = false;
    expect((await call()).status).toBe(401);
    untouched();
  });

  it.each(writes)("%s refuses another site's page with 403", async (_, call) => {
    for (const origin of [null, "null", "https://evil.example", "https://jobs.example.com.evil.example"]) {
      const res = await call({ origin });
      expect(res.status).toBe(403);
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    }
    untouched();
  });

  it("uses the session's person, whatever the request says", async () => {
    await addSearch(request("/api/me/searches", { method: "POST", body: { query: " site   reliability ", companyIds: [2], userId: 1 } }));
    expect(searches.addSearch).toHaveBeenCalledWith(9, { query: "site reliability", companyIds: [2] });
    await changeSearch(request("/api/me/searches?id=5&userId=1", { method: "PUT", body: SEARCH }));
    expect(searches.changeSearch).toHaveBeenCalledWith(9, 5, SEARCH);
    await removeSearch(request("/api/me/searches?id=5", { method: "DELETE" }));
    expect(searches.removeSearch).toHaveBeenCalledWith(9, 5);
    await addRequest(request("/api/me/requests", { method: "POST", body: { ...REQUEST, note: " Remote " } }));
    expect(searches.requestCompany).toHaveBeenCalledWith(9, { name: "Stripe", careersUrl: "https://stripe.com/jobs", note: "Remote" });
  });

  it.each([
    "not json",
    "null",
    {},
    { ...SEARCH, query: "a" },
    { ...SEARCH, query: "a".repeat(101) },
    { ...SEARCH, query: "ab\0" },
    { ...SEARCH, query: 5 },
    { ...SEARCH, companyIds: ["1"] },
    { ...SEARCH, companyIds: [-1] },
    { ...SEARCH, companyIds: Array(101).fill(1) },
    { ...SEARCH, padding: "x".repeat(20_000) },
  ])("answers 400 to a search like %j", async (body) => {
    const res = await addSearch(request("/api/me/searches", { method: "POST", body }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBeTruthy();
    untouched();
  });

  it.each([
    { ...REQUEST, name: " " },
    { ...REQUEST, name: "a".repeat(101) },
    { ...REQUEST, careersUrl: "http://stripe.com/jobs" },
    { ...REQUEST, careersUrl: "javascript:alert(1)" },
    { ...REQUEST, careersUrl: "https://user:pass@stripe.com" },
    { ...REQUEST, careersUrl: "stripe" },
    { ...REQUEST, careersUrl: `https://stripe.com/${"a".repeat(500)}` },
    { ...REQUEST, note: "a".repeat(501) },
  ])("answers 400 to a request like %j", async (body) => {
    expect((await addRequest(request("/api/me/requests", { method: "POST", body }))).status).toBe(400);
    untouched();
  });

  it("answers 400 without a search's id, 404 for someone else's, and 400 at the limit", async () => {
    expect((await removeSearch(request("/api/me/searches", { method: "DELETE" }))).status).toBe(400);
    searches.removeSearch.mockRejectedValue(new NotFoundError("That search doesn’t exist."));
    expect((await removeSearch(request("/api/me/searches?id=6", { method: "DELETE" }))).status).toBe(404);
    searches.addSearch.mockRejectedValue(new InvalidInputError("You can save 3 searches."));
    const full = await addSearch(request("/api/me/searches", { method: "POST", body: SEARCH }));
    expect([full.status, await full.json()]).toEqual([400, { error: "You can save 3 searches." }]);
  });

  it("says who's signed in, and only their name and email", async () => {
    const me = async (cookie: string | null) => (await getMe(request("/api/me", { cookie }))).json();
    expect(await me("jt_session=good")).toEqual({ signIn: true, user: { name: "Ada", email: "ada@example.com" } });
    expect(await me(null)).toEqual({ signIn: true, user: null });
    wiring.ready = false;
    expect(await me("jt_session=good")).toEqual({ signIn: false, user: null });
  });

  it("deletes the account and clears the cookie", async () => {
    const res = await deleteMe(request("/api/me", { method: "DELETE" }));
    expect(accounts.deleteAccount).toHaveBeenCalledWith(9);
    expect(res.headers.getSetCookie()).toEqual(["jt_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Secure"]);
  });
});

describe("signing in", () => {
  const CLEARED = "jt_oauth=; Path=/api/auth/google; Max-Age=0; HttpOnly; SameSite=Lax; Secure";
  const finish = (result: FinishResult) => accounts.finishSignIn.mockResolvedValue(result);

  it("remembers where to come back to, and goes to Google", async () => {
    accounts.startSignIn.mockReturnValue({ redirectTo: "https://accounts.google.com/x", pending: "p", maxAge: 600 });
    const res = await signIn(request("/api/auth/google?next=%2Fjobs%3Fq%3Dsre"));
    expect(accounts.startSignIn).toHaveBeenCalledWith("/jobs?q=sre");
    expect([res.status, res.headers.get("Location")]).toEqual([302, "https://accounts.google.com/x"]);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.getSetCookie()).toEqual(["jt_oauth=p; Path=/api/auth/google; Max-Age=600; HttpOnly; SameSite=Lax; Secure"]);
    await signIn(request("/api/auth/google?next=https%3A%2F%2Fevil.example"));
    expect(accounts.startSignIn).toHaveBeenLastCalledWith("/searches");
  });

  it("sets the session and returns to the page it started from, on this site", async () => {
    finish({ ok: true, token: "new", maxAge: 60, returnTo: "/jobs?q=sre" });
    const res = await callback(request("/api/auth/google/callback?code=c&state=s", { cookie: "jt_oauth=p" }));
    expect(accounts.finishSignIn).toHaveBeenCalledWith({ code: "c", state: "s", error: null }, "p");
    expect([res.status, res.headers.get("Location")]).toEqual([302, `${SITE}/jobs?q=sre`]);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.getSetCookie()).toEqual(["jt_session=new; Path=/; Max-Age=60; HttpOnly; SameSite=Lax; Secure", CLEARED]);
  });

  it("explains on the sign-in page when it didn't work, or isn't set up", async () => {
    finish({ ok: false, reason: "cancelled", returnTo: "/jobs?q=sre" });
    const res = await callback(request("/api/auth/google/callback?error=access_denied"));
    expect(res.headers.get("Location")).toBe(`${SITE}/sign-in?error=cancelled&next=%2Fjobs%3Fq%3Dsre`);
    expect(res.headers.getSetCookie()).toEqual([CLEARED]);
    wiring.ready = false;
    for (const answer of [await signIn(request("/api/auth/google")), await callback(request("/api/auth/google/callback"))]) {
      expect(answer.headers.get("Location")).toBe(`${SITE}/sign-in?error=unavailable`);
    }
  });
});

describe("signing out", () => {
  const post = (path: string, o?: Options) => signOut(request(path, { method: "POST", ...o }));

  it("ends the session, clears the cookie and goes home", async () => {
    const res = await post("/api/auth/sign-out");
    expect(accounts.signOut).toHaveBeenCalledWith("good");
    expect([res.status, res.headers.get("Location")]).toEqual([303, `${SITE}/`]);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.getSetCookie()).toEqual(["jt_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Secure"]);
    await post("/api/auth/sign-out?everywhere=1");
    expect(accounts.signOutEverywhere).toHaveBeenCalledWith("good");
  });

  it("can't be done by another site's page", async () => {
    expect((await post("/api/auth/sign-out", { origin: "https://evil.example" })).status).toBe(403);
    expect(accounts.signOut).not.toHaveBeenCalled();
  });
});
