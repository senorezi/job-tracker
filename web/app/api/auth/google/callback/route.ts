import { connection, type NextRequest } from "next/server";
import { accountServices } from "@/composition";
import { SIGN_IN_WITH_GOOGLE, signInFailedHref } from "@/lib/routes";
import { clearCookie, PENDING_COOKIE, readCookie } from "../../../_lib/cookies";
import { secureCookies, sessionCookie } from "../../../_lib/person";
import { redirectHere } from "../../../_lib/redirect";

// GET /api/auth/google/callback: Google's answer. Signed in: a 30-day session, and back to the
// page it started from. Otherwise: the sign-in page, with the reason.
export async function GET(request: NextRequest) {
  await connection();
  const accounts = accountServices();
  if (!accounts) return redirectHere(signInFailedHref("unavailable"));
  const query = request.nextUrl.searchParams;
  const forgetPending = clearCookie(PENDING_COOKIE, SIGN_IN_WITH_GOOGLE, secureCookies());
  try {
    const result = await accounts.finishSignIn(
      { code: query.get("code"), state: query.get("state"), error: query.get("error") },
      readCookie(request.headers.get("cookie"), PENDING_COOKIE),
    );
    if (!result.ok) return redirectHere(signInFailedHref(result.reason, result.returnTo), [forgetPending]);
    return redirectHere(result.returnTo, [sessionCookie(result.token, result.maxAge), forgetPending]);
  } catch (err) {
    console.error(err); // the database: say so on a page, not as a blank error
    return redirectHere(signInFailedHref("failed"), [forgetPending]);
  }
}
