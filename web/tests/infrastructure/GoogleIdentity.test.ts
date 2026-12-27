import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { GoogleIdentity } from "@/infrastructure/auth/GoogleIdentity";

const NOW = new Date("2026-12-21T15:00:00Z");
const CLIENT_ID = "client-123.apps.googleusercontent.com";
const CLIENT_SECRET = "client-secret-xyz";
const REDIRECT = "https://jobs.carlcastillo.dev/api/auth/google/callback";

/** An ID token shaped like Google's: header.payload.signature, base64url. */
function idToken(claims: Record<string, unknown>): string {
  const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${part({ alg: "RS256", typ: "JWT" })}.${part(claims)}.c2lnbmF0dXJl`;
}

const goodClaims = {
  iss: "https://accounts.google.com",
  aud: CLIENT_ID,
  exp: Math.floor(NOW.getTime() / 1000) + 3600,
  nonce: "the-nonce",
  sub: "1234567890",
  given_name: "Ada",
  name: "Ada Lovelace",
  picture: "https://lh3.example.com/a",
  email: "owner@example.com",
  email_verified: true,
};

/** What's kept of it: not the family name or the picture. */
const ACCOUNT = { sub: "1234567890", email: "owner@example.com", emailVerified: true, firstName: "Ada" };

function make(answer: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return answer(String(input), init ?? {});
  };
  const google = new GoogleIdentity({
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    redirectUri: REDIRECT,
    fetch: fetchFn as typeof fetch,
    now: () => NOW,
  });
  return { google, calls };
}

const tokenAnswer = (claims: Record<string, unknown>) => () =>
  Response.json({ access_token: "at", id_token: idToken(claims), token_type: "Bearer" });

describe("GoogleIdentity.signInRequest", () => {
  it("asks Google for the id, email and name only, with state, nonce and a PKCE S256 challenge", () => {
    const { google } = make(tokenAnswer(goodClaims));
    const req = google.signInRequest();
    const url = new URL(req.url);
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    const q = url.searchParams;
    expect(q.get("client_id")).toBe(CLIENT_ID);
    expect(q.get("redirect_uri")).toBe(REDIRECT);
    expect(q.get("response_type")).toBe("code");
    expect(q.get("scope")).toBe("openid email profile");
    expect(q.get("state")).toBe(req.state);
    expect(q.get("nonce")).toBe(req.nonce);
    expect(q.get("code_challenge_method")).toBe("S256");
    expect(q.get("code_challenge")).toBe(createHash("sha256").update(req.verifier).digest("base64url"));
    expect(url.toString()).not.toContain(CLIENT_SECRET);
    // PKCE verifiers are 43 to 128 characters.
    expect(req.verifier.length).toBeGreaterThanOrEqual(43);
    expect(req.verifier.length).toBeLessThanOrEqual(128);
  });

  it("uses new random values every time", () => {
    const { google } = make(tokenAnswer(goodClaims));
    const a = google.signInRequest();
    const b = google.signInRequest();
    expect(a.state).not.toBe(b.state);
    expect(a.nonce).not.toBe(b.nonce);
    expect(a.verifier).not.toBe(b.verifier);
  });
});

describe("GoogleIdentity.identify", () => {
  it("exchanges the code with the secret and verifier, and returns the account", async () => {
    const { google, calls } = make(tokenAnswer(goodClaims));
    expect(await google.identify("the-code", "the-verifier", "the-nonce")).toEqual(ACCOUNT);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://oauth2.googleapis.com/token");
    expect(calls[0].init.method).toBe("POST");
    const body = new URLSearchParams(String(calls[0].init.body));
    expect(Object.fromEntries(body)).toEqual({
      code: "the-code",
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      redirect_uri: REDIRECT,
      grant_type: "authorization_code",
      code_verifier: "the-verifier",
    });
  });

  it("accepts the issuer without https, and email_verified as a string", async () => {
    const { google } = make(tokenAnswer({ ...goodClaims, iss: "accounts.google.com", email_verified: "true" }));
    expect(await google.identify("c", "v", "the-nonce")).toEqual(ACCOUNT);
  });

  it("reports an unverified email as unverified", async () => {
    const { google } = make(tokenAnswer({ ...goodClaims, email_verified: false }));
    expect((await google.identify("c", "v", "the-nonce")).emailVerified).toBe(false);
  });

  it("falls back to the full name, then to none, and cuts a very long one", async () => {
    const nameOf = async (claims: Record<string, unknown>) =>
      (await make(tokenAnswer({ ...goodClaims, ...claims })).google.identify("c", "v", "the-nonce")).firstName;
    expect(await nameOf({ given_name: undefined })).toBe("Ada Lovelace");
    expect(await nameOf({ given_name: " ", name: undefined })).toBeNull();
    expect(await nameOf({ given_name: "a".repeat(200) })).toBe("a".repeat(100));
  });

  it("refuses an account without an id or an email", async () => {
    for (const missing of [{ sub: undefined }, { sub: "" }, { email: undefined }]) {
      const { google } = make(tokenAnswer({ ...goodClaims, ...missing }));
      await expect(google.identify("c", "v", "the-nonce")).rejects.toThrow(/ID token/);
    }
  });

  it("refuses an ID token with the wrong audience, issuer, nonce or expiry", async () => {
    const bad = [
      { aud: "someone-else" },
      { aud: undefined },
      { iss: "https://evil.example" },
      { nonce: "other" },
      { nonce: undefined },
      { exp: Math.floor(NOW.getTime() / 1000) },
      { exp: undefined },
    ];
    for (const change of bad) {
      const { google } = make(tokenAnswer({ ...goodClaims, ...change }));
      await expect(google.identify("c", "v", "the-nonce")).rejects.toThrow(/ID token/);
    }
  });

  it("fails when Google refuses the code, or answers without an ID token, never showing the secret", async () => {
    for (const answer of [
      () => Response.json({ error: "invalid_grant" }, { status: 400 }),
      () => Response.json({ access_token: "at" }),
      () => Response.json({ id_token: "not-a-jwt" }),
    ]) {
      const { google } = make(answer);
      const err = await google.identify("c", "v", "the-nonce").catch((e: Error) => e);
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).not.toContain(CLIENT_SECRET);
    }
  });
});
