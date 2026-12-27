import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { InvalidInputError, NotFoundError } from "@/core/application/errors";

// The data changes once a day and is the same for everyone, so browsers (and Cloudflare,
// with a cache rule) may reuse a response for 5 minutes.
export const CACHE_CONTROL = "public, max-age=300";

/** Anything about a person, or that sets a cookie: never stored, so nobody is served someone else's. */
export const PRIVATE_CACHE_CONTROL = "private, no-store";

/** An answer that isn't a success, with a message written for a reader. */
export const refuse = (status: number, error: string, cacheControl = PRIVATE_CACHE_CONTROL) =>
  Response.json({ error }, { status, headers: { "Cache-Control": cacheControl } });

/**
 * Runs a route's work and turns the result into a response:
 * - success: 200 JSON; a Response the work made itself (a refusal) goes out as it is
 * - bad input (ZodError, InvalidInputError): 400 with what to fix
 * - NotFoundError: 404 with its message
 * - Next.js's own signals (such as "this route can't be prerendered"): rethrown for Next.js to handle
 * - anything else: 500 with a generic message; the details go to the server log only,
 *   because error messages can include addresses and SQL.
 */
async function answer(work: () => Promise<unknown>, onSuccess: string, onError: string): Promise<Response> {
  try {
    const result = await work();
    return result instanceof Response ? result : Response.json(result, { headers: { "Cache-Control": onSuccess } });
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof ZodError) return refuse(400, err.issues.map((i) => i.message).join(" "), onError);
    if (err instanceof InvalidInputError) return refuse(400, err.message, onError);
    if (err instanceof NotFoundError) return refuse(404, err.message, onError);
    console.error(err);
    return refuse(500, "Something went wrong. Please try again later.", onError);
  }
}

/** For what everyone sees alike. An error is never reused: the next request may work. */
export const respond = (work: () => Promise<unknown>) => answer(work, CACHE_CONTROL, "no-store");

/** For anything about the person signed in. */
export const respondPrivate = (work: () => Promise<unknown>) => answer(work, PRIVATE_CACHE_CONTROL, PRIVATE_CACHE_CONTROL);
