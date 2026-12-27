import { connection, type NextRequest } from "next/server";
import { accountServices } from "@/composition";
import { returnPath, SIGN_IN_WITH_GOOGLE, signInFailedHref } from "@/lib/routes";
import { PENDING_COOKIE, setCookie } from "../../_lib/cookies";
import { secureCookies } from "../../_lib/person";
import { redirectHere, redirectTo } from "../../_lib/redirect";

// GET /api/auth/google?next=/jobs: the "Sign in with Google" button. Remembers the sign-in in
// a 10-minute cookie, then sends the browser to Google.
export async function GET(request: NextRequest) {
  await connection(); // fresh random values on every request, never at build time
  const accounts = accountServices();
  if (!accounts) return redirectHere(signInFailedHref("unavailable"));
  const { redirectTo: google, pending, maxAge } = accounts.startSignIn(returnPath(request.nextUrl.searchParams.get("next")));
  return redirectTo(google, [setCookie(PENDING_COOKIE, pending, { path: SIGN_IN_WITH_GOOGLE, maxAge, secure: secureCookies() })]);
}
