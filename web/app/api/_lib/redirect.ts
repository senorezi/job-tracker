// The sign-in and sign-out routes answer with redirects. They set cookies, so they're never
// stored. Addresses start with SITE_URL: the request's own is the app's local one, behind Caddy.
import { siteUrl } from "@/composition";
import { PRIVATE_CACHE_CONTROL } from "./respond";

/** `to` is a path on this site. */
export const redirectHere = (to: string, cookies: string[] = [], status = 302) => redirectTo(siteUrl() + to, cookies, status);

export function redirectTo(location: string, cookies: string[] = [], status = 302): Response {
  const headers = new Headers({ Location: location, "Cache-Control": PRIVATE_CACHE_CONTROL });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status, headers });
}
