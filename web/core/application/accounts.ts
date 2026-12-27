// Signing in with Google, sessions, and deleting an account. Google says who someone is;
// anyone may have an account. Sessions are rows, so they can be ended from anywhere.

import type { User } from "../domain/accounts";
import type { AccountStore, IdentityProvider, Signer, TokenMaker } from "./accountPorts";
import type { Clock } from "./ports";

export const SESSION_DAYS = 30;
/** How long a sign-in may take, from the button to Google's answer. */
export const PENDING_MINUTES = 10;

const DAY_MS = 24 * 3_600_000;

/** What Google sent back to the callback. */
export type CallbackParams = { code: string | null; state: string | null; error: string | null };

export type SignInFailure = "cancelled" | "failed";

/**
 * A session's token, how long its cookie lasts (seconds) and the page to go back to; or why
 * sign-in failed, and that page if the sign-in was this browser's own.
 */
export type FinishResult =
  | { ok: true; token: string; maxAge: number; returnTo: string }
  | { ok: false; reason: SignInFailure; returnTo: string | null };

export type AccountsDeps = {
  identity: IdentityProvider;
  signer: Signer;
  tokens: TokenMaker;
  store: AccountStore;
  clock: Clock;
  /** The Google address that signs in as the owner. Empty: nobody does. */
  ownerEmail: string;
};

const normalize = (email: string) => email.trim().toLowerCase();

export function makeAccounts({ identity, signer, tokens, store, clock, ownerEmail }: AccountsDeps) {
  const owner = normalize(ownerEmail);

  /** The sign-in this browser started, if the token is ours and not too old. */
  function pendingSignIn(token: string | null): Record<string, unknown> | null {
    const payload = token ? signer.verify(token) : null;
    if (!payload || typeof payload.exp !== "number" || payload.exp <= clock.now().getTime()) return null;
    return payload;
  }

  async function userOf(token: string | null): Promise<User | null> {
    return token ? store.userBySession(tokens.hash(token), clock.now()) : null;
  }

  return {
    /**
     * Where to send the browser, and a signed token (for a short-lived cookie) to check its
     * return. `returnTo` is already checked to be a page of this site (lib/routes.ts).
     */
    startSignIn(returnTo: string): { redirectTo: string; pending: string; maxAge: number } {
      const { url, state, nonce, verifier } = identity.signInRequest();
      const exp = clock.now().getTime() + PENDING_MINUTES * 60_000;
      return { redirectTo: url, pending: signer.sign({ state, nonce, verifier, returnTo, exp }), maxAge: PENDING_MINUTES * 60 };
    },

    /**
     * Google's answer, checked against the pending token: the same state (so the answer
     * belongs to a sign-in this browser started), then the code exchanged for the account.
     * Google isn't asked when the state doesn't match.
     */
    async finishSignIn(params: CallbackParams, pendingToken: string | null): Promise<FinishResult> {
      const pending = pendingSignIn(pendingToken);
      if (!pending || !params.state || params.state !== pending.state) return { ok: false, reason: "failed", returnTo: null };
      const returnTo = String(pending.returnTo);
      if (params.error || !params.code) {
        return { ok: false, reason: params.error === "access_denied" ? "cancelled" : "failed", returnTo };
      }

      let account;
      try {
        account = await identity.identify(params.code, String(pending.verifier), String(pending.nonce));
      } catch (err) {
        console.error("Sign-in failed:", err instanceof Error ? err.message : err);
        return { ok: false, reason: "failed", returnTo };
      }

      const now = clock.now();
      const token = tokens.create();
      const isOwner = owner !== "" && account.emailVerified && normalize(account.email) === owner;
      await store.signIn(
        { googleSub: account.sub, email: account.email, name: account.firstName, role: isOwner ? "owner" : "user" },
        { tokenHash: tokens.hash(token), expiresAt: new Date(now.getTime() + SESSION_DAYS * DAY_MS) },
        now,
      );
      return { ok: true, token, maxAge: SESSION_DAYS * 24 * 3600, returnTo };
    },

    /** Who a session's token belongs to, or null (none, made up, ended or expired). */
    userOf,

    async signOut(token: string | null): Promise<void> {
      if (token) await store.endSession(tokens.hash(token));
    },

    /** Ends every session of the person this one belongs to. */
    async signOutEverywhere(token: string | null): Promise<void> {
      const user = await userOf(token);
      if (user) await store.endSessions(user.id);
    },

    deleteAccount: (userId: number): Promise<void> => store.deleteUser(userId),
  };
}

export type Accounts = ReturnType<typeof makeAccounts>;
