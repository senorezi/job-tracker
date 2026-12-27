import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { NotFoundError } from "@/core/application/errors";

// The data changes once a day and is the same for everyone, so browsers (and Cloudflare,
// with a cache rule) may reuse a response for 5 minutes.
export const CACHE_CONTROL = "public, max-age=300";

/** An error is never reused: the next request may work. */
const failed = (status: number, error: string) =>
  Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Runs a route's work and turns the result into a response:
 * - success: 200 JSON, cacheable
 * - bad input (ZodError): 400 with what to fix
 * - NotFoundError: 404 with its message
 * - Next.js's own signals (such as "this route can't be prerendered"): rethrown for Next.js to handle
 * - anything else: 500 with a generic message; the details go to the server log only,
 *   because error messages can include addresses and SQL.
 */
export async function respond(work: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await work(), { headers: { "Cache-Control": CACHE_CONTROL } });
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof ZodError) return failed(400, err.issues.map((i) => i.message).join(" "));
    if (err instanceof NotFoundError) return failed(404, err.message);
    console.error(err);
    return failed(500, "Something went wrong. Please try again later.");
  }
}
