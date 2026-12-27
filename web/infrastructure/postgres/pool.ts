import pg from "pg";

/**
 * A small pool of connections:
 * - every transaction is read-only unless it says otherwise (writing(), below), whatever the
 *   role is allowed to do;
 * - a query over 5 seconds is cancelled, and so is waiting that long for a connection.
 */
export function openPool(databaseUrl: string): pg.Pool {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    application_name: "job-tracker-web",
    max: 5,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    options: "-c default_transaction_read_only=on -c statement_timeout=5000",
  });
  // An idle connection breaks when Postgres restarts. Without a listener that would stop
  // the whole website; with one, the pool drops the connection and opens another.
  pool.on("error", (err) => console.error("An idle database connection was lost:", err.message));
  return pool;
}

/** Runs `work` in the one kind of transaction that may write: all of it is kept, or none. */
export async function writing<T>(pool: pg.Pool, work: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  let broken: Error | undefined;
  try {
    await db.query("BEGIN READ WRITE");
    const result = await work(db);
    await db.query("COMMIT");
    return result;
  } catch (err) {
    // If even this fails the connection is gone, so the pool must not hand it out again.
    await db.query("ROLLBACK").catch((lost: Error) => (broken = lost));
    throw err;
  } finally {
    db.release(broken);
  }
}
