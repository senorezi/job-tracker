/** Sign-in with Google. */
export type SignInConfig = {
  clientId: string;
  clientSecret: string;
  /** Signs the short-lived cookie that carries a sign-in to Google and back. */
  secret: string;
  /** The Google address that signs in as the owner. Empty: nobody does. */
  ownerEmail: string;
};

export type Config = {
  /** The Postgres database the pipeline fills. The website writes only accounts and what people ask for. */
  databaseUrl: string;
  /** Where the site is reached, without a trailing slash: Google sends people back here, and writes must come from here. */
  siteUrl: string;
  /** Null until all of its settings are there: then nobody can sign in, and the rest of the site works. */
  signIn: SignInConfig | null;
};

const MIN_SECRET = 32;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const databaseUrl = env.JOBS_DATABASE_URL ?? "";
  if (!databaseUrl) {
    throw new Error("JOBS_DATABASE_URL isn't set: copy web/.env.example to web/.env.local and fill it in.");
  }
  const clientId = env.GOOGLE_CLIENT_ID ?? "";
  const clientSecret = env.GOOGLE_CLIENT_SECRET ?? "";
  const secret = env.SIGN_IN_SECRET ?? "";
  const ready = clientId && clientSecret && secret.length >= MIN_SECRET;
  return {
    databaseUrl,
    siteUrl: (env.SITE_URL || "http://localhost:3000").replace(/\/+$/, ""),
    signIn: ready ? { clientId, clientSecret, secret, ownerEmail: env.OWNER_EMAIL ?? "" } : null,
  };
}
