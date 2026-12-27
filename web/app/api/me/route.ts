import { connection, type NextRequest } from "next/server";
import { accountServices } from "@/composition";
import type { User } from "@/core/domain/accounts";
import { asPerson, endSessionCookie, sessionToken } from "../_lib/person";
import { respondPrivate } from "../_lib/respond";

/** `signIn`: whether anyone can sign in at all. */
export type Me = { signIn: boolean; user: Pick<User, "name" | "email"> | null };

// GET /api/me: who's signed in, for the header. Nobody is an ordinary answer, not an error.
export async function GET(request: NextRequest) {
  await connection();
  return respondPrivate(async (): Promise<Me> => {
    const accounts = accountServices();
    const user = (await accounts?.userOf(sessionToken(request))) ?? null;
    return { signIn: accounts !== null, user: user && { name: user.name, email: user.email } };
  });
}

// DELETE /api/me: deletes the account, its sessions and its searches.
export async function DELETE(request: NextRequest) {
  await connection();
  const response = await asPerson(request, async (person) => {
    await accountServices()!.deleteAccount(person.id);
    return { deleted: true };
  });
  if (response.ok) response.headers.append("Set-Cookie", endSessionCookie());
  return response;
}
