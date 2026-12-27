// Who a request comes from, for every route about a person.
import { accountServices, siteUrl } from "@/composition";
import { InvalidInputError } from "@/core/application/errors";
import type { User } from "@/core/domain/accounts";
import { HOME } from "@/lib/routes";
import { clearCookie, readCookie, SESSION_COOKIE, setCookie } from "./cookies";
import { refuse, respondPrivate } from "./respond";

export const sessionToken = (request: Request) => readCookie(request.headers.get("cookie"), SESSION_COOKIE);

/** Cookies are only Secure on https: on http://localhost the browser wouldn't send them back. */
export const secureCookies = () => siteUrl().startsWith("https://");

/** The session's cookie goes with every request to the site. */
export const sessionCookie = (token: string, maxAge: number) =>
  setCookie(SESSION_COOKIE, token, { path: HOME, maxAge, secure: secureCookies() });

export const endSessionCookie = () => clearCookie(SESSION_COOKIE, HOME, secureCookies());

/**
 * Whether one of this site's own pages sent it. Browsers put Origin on every write, and a
 * page can't change it: with the cookie's SameSite=Lax, no other site can act for a visitor.
 */
export const fromThisSite = (request: Request) => request.headers.get("origin") === siteUrl();

export const NOT_FROM_HERE = "Not allowed from this page.";

/**
 * Runs `work` for the person signed in: 401 without a session, 403 for a write from another
 * site's page. Always "private, no-store".
 */
export function asPerson(request: Request, work: (person: User) => Promise<unknown>): Promise<Response> {
  return respondPrivate(async () => {
    const person = (await accountServices()?.userOf(sessionToken(request))) ?? null;
    if (!person) return refuse(401, "Sign in first.");
    if (request.method !== "GET" && !fromThisSite(request)) return refuse(403, NOT_FROM_HERE);
    return work(person);
  });
}

const MAX_BODY = 10_000;

/** A small JSON body. It stops reading at the limit, so nobody can fill the server's memory. */
export async function jsonBody(request: Request): Promise<unknown> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (request.body) {
    for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > MAX_BODY) throw new InvalidInputError("That’s too long.");
      chunks.push(chunk);
    }
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null; // the route's own check says what it expected
  }
}
