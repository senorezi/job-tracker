// Composition root: the one place that knows which adapter implements which port.
// Server only: it opens the database, which must never reach the browser bundle.
import "server-only";

import { makeAccounts, type Accounts } from "./core/application/accounts";
import { makeJobsUseCases, type JobsUseCases } from "./core/application/jobsUseCases";
import { makeSearchUseCases, type SearchUseCases } from "./core/application/searchUseCases";
import { GoogleIdentity } from "./infrastructure/auth/GoogleIdentity";
import { HmacSigner } from "./infrastructure/auth/HmacSigner";
import { SessionTokens } from "./infrastructure/auth/SessionTokens";
import { loadConfig } from "./infrastructure/config";
import { PgAccounts } from "./infrastructure/postgres/PgAccounts";
import { PgJobsRepository } from "./infrastructure/postgres/PgJobsRepository";
import { PgSearches } from "./infrastructure/postgres/PgSearches";
import { openPool } from "./infrastructure/postgres/pool";
import { GOOGLE_CALLBACK } from "./lib/routes";

type Wired = { jobs: JobsUseCases; searches: SearchUseCases; accounts: Accounts | null; siteUrl: string };

let wired: Wired | null = null;

/** Everything, sharing one pool of connections. Built on first use. */
function wire(): Wired {
  if (!wired) {
    const { databaseUrl, siteUrl, signIn } = loadConfig();
    const pool = openPool(databaseUrl);
    const repo = new PgJobsRepository(pool);
    const clock = { now: () => new Date() };
    wired = {
      jobs: makeJobsUseCases({ repo, clock }),
      searches: makeSearchUseCases({ store: new PgSearches(pool), repo, clock }),
      accounts: signIn && makeAccounts({
        identity: new GoogleIdentity({
          clientId: signIn.clientId,
          clientSecret: signIn.clientSecret,
          redirectUri: `${siteUrl}${GOOGLE_CALLBACK}`,
        }),
        signer: new HmacSigner(signIn.secret),
        tokens: new SessionTokens(),
        store: new PgAccounts(pool),
        clock,
        ownerEmail: signIn.ownerEmail,
      }),
      siteUrl,
    };
  }
  return wired;
}

/** What everyone can see. */
export const services = (): JobsUseCases => wire().jobs;

/** What a signed-in person saves and asks for. */
export const searchServices = (): SearchUseCases => wire().searches;

/** Sign-in and sessions, or null when the settings for them aren't all there. */
export const accountServices = (): Accounts | null => wire().accounts;

/** SITE_URL: for redirects, and the only page origin that may change anything. */
export const siteUrl = (): string => wire().siteUrl;
