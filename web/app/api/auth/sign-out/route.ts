import { connection, type NextRequest } from "next/server";
import { accountServices } from "@/composition";
import { HOME } from "@/lib/routes";
import { endSessionCookie, fromThisSite, NOT_FROM_HERE, sessionToken } from "../../_lib/person";
import { redirectHere } from "../../_lib/redirect";
import { refuse } from "../../_lib/respond";

// POST /api/auth/sign-out: the "Sign out" form. Ends this browser's session, or with
// ?everywhere=1 every one of the person's, then goes home (303: the browser follows with GET).
export async function POST(request: NextRequest) {
  await connection();
  if (!fromThisSite(request)) return refuse(403, NOT_FROM_HERE);
  const token = sessionToken(request);
  const accounts = accountServices();
  try {
    if (request.nextUrl.searchParams.get("everywhere") === "1") await accounts?.signOutEverywhere(token);
    else await accounts?.signOut(token);
  } catch (err) {
    // The session wasn't ended, so don't pretend it was.
    console.error(err);
    return refuse(500, "Signing out didn’t work. Go back and try again.");
  }
  return redirectHere(HOME, [endSessionCookie()], 303);
}
