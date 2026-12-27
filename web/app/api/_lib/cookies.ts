// Reading and writing the sign-in cookies. Values are base64url and ".",
// so they need no encoding.

/** The session: who's signed in, for 30 days. */
export const SESSION_COOKIE = "jt_session";
/** A sign-in in progress: state, nonce and PKCE verifier, for 10 minutes. */
export const PENDING_COOKIE = "jt_oauth";

export type CookieOptions = { path: string; maxAge: number; secure: boolean };

/** A cookie's value from a Cookie header, or null when it's missing or empty. */
export function readCookie(header: string | null, name: string): string | null {
  for (const pair of (header ?? "").split(";")) {
    const at = pair.indexOf("=");
    if (at > 0 && pair.slice(0, at).trim() === name) return pair.slice(at + 1).trim() || null;
  }
  return null;
}

/**
 * A Set-Cookie value: HttpOnly (no script reads it), SameSite=Lax (sent when you follow a
 * link here, not on another site's requests), and Secure on https. On http://localhost
 * a Secure cookie wouldn't come back, so Secure follows SITE_URL.
 */
export function setCookie(name: string, value: string, { path, maxAge, secure }: CookieOptions): string {
  return `${name}=${value}; Path=${path}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** A Set-Cookie value that removes the cookie (same name and path). */
export function clearCookie(name: string, path: string, secure: boolean): string {
  return setCookie(name, "", { path, maxAge: 0, secure });
}
