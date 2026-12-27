export type Config = {
  /** The Postgres database the pipeline fills. The website only reads it. */
  databaseUrl: string;
};

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const databaseUrl = env.JOBS_DATABASE_URL ?? "";
  if (!databaseUrl) {
    throw new Error("JOBS_DATABASE_URL isn't set: copy web/.env.example to web/.env.local and fill it in.");
  }
  return { databaseUrl };
}
