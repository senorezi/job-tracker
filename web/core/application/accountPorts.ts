// What accounts need from the outside world: Google, signed cookies, random tokens and storage.

import type { CompanyRequest, CompanyRequestInput, SavedSearch, SearchInput, User } from "../domain/accounts";

/** Where to send the browser, and the values to check when it comes back. */
export type SignInRequest = { url: string; state: string; nonce: string; verifier: string };

/** The Google account that signed in, as its ID token says. `sub` never changes; an email can. */
export type GoogleAccount = { sub: string; email: string; emailVerified: boolean; firstName: string | null };

export interface IdentityProvider {
  /** A new sign-in: Google's address with a fresh state, nonce and PKCE challenge. */
  signInRequest(): SignInRequest;
  /** Exchanges the code for the account. Throws if Google refuses or the ID token doesn't check out. */
  identify(code: string, verifier: string, nonce: string): Promise<GoogleAccount>;
}

export interface Signer {
  /** A tamper-proof token carrying the payload (readable, not secret). */
  sign(payload: Record<string, unknown>): string;
  /** The payload if the token was signed with this secret and is a JSON object, else null. */
  verify(token: string): Record<string, unknown> | null;
}

export interface TokenMaker {
  /** A session's token: random, and only ever in the browser's cookie. */
  create(): string;
  /** What's stored instead of it. */
  hash(token: string): Uint8Array;
}

export type NewSession = { tokenHash: Uint8Array; expiresAt: Date };

export interface AccountStore {
  /** Creates or updates the person with this Google id, starts a session, and clears expired ones away. */
  signIn(person: Omit<User, "id"> & { googleSub: string }, session: NewSession, now: Date): Promise<void>;
  userBySession(tokenHash: Uint8Array, now: Date): Promise<User | null>;
  endSession(tokenHash: Uint8Array): Promise<void>;
  endSessions(userId: number): Promise<void>;
  /** The person, their sessions and searches. Their company requests stay, without them or their note. */
  deleteUser(userId: number): Promise<void>;
}

/** Every method takes the person it's for, and touches nobody else's rows. */
export interface SearchStore {
  searches(userId: number): Promise<SavedSearch[]>;
  /** False when they already have `limit`. */
  addSearch(userId: number, search: SearchInput, limit: number): Promise<boolean>;
  /** False when they have no such search. */
  changeSearch(userId: number, id: number, search: SearchInput): Promise<boolean>;
  removeSearch(userId: number, id: number): Promise<boolean>;
  /** Records that they're looking at their searches now. Answers with when the visit before this one ended. */
  visit(userId: number, now: Date): Promise<Date | null>;
  /** Newest first. */
  requests(userId: number): Promise<CompanyRequest[]>;
  /** False when `limit` of theirs are still waiting. */
  addRequest(userId: number, request: CompanyRequestInput, limit: number): Promise<boolean>;
}
