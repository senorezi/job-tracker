import type { Pool } from "pg";
import type { AccountStore, NewSession } from "../../core/application/accountPorts";
import type { User } from "../../core/domain/accounts";
import { writing } from "./pool";

/** People and their sessions (pipeline/migrations/accounts/). */
export class PgAccounts implements AccountStore {
  constructor(private readonly pool: Pool) {}

  async signIn(person: Omit<User, "id"> & { googleSub: string }, session: NewSession, now: Date): Promise<void> {
    await writing(this.pool, async (db) => {
      await db.query("DELETE FROM accounts.sessions WHERE expires_at <= $1", [now]);
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO accounts.users (google_sub, email, name, role) VALUES ($1, $2, $3, $4)
         ON CONFLICT (google_sub) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name, role = EXCLUDED.role
         RETURNING id`,
        [person.googleSub, person.email, person.name, person.role],
      );
      await db.query("INSERT INTO accounts.sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)", [
        session.tokenHash,
        rows[0].id,
        session.expiresAt,
      ]);
    });
  }

  async userBySession(tokenHash: Uint8Array, now: Date): Promise<User | null> {
    const { rows } = await this.pool.query<User>(
      `SELECT u.id::int AS id, u.email, u.name, u.role
       FROM accounts.sessions s JOIN accounts.users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > $2`,
      [tokenHash, now],
    );
    return rows[0] ?? null;
  }

  async endSession(tokenHash: Uint8Array): Promise<void> {
    await writing(this.pool, (db) => db.query("DELETE FROM accounts.sessions WHERE token_hash = $1", [tokenHash]));
  }

  async endSessions(userId: number): Promise<void> {
    await writing(this.pool, (db) => db.query("DELETE FROM accounts.sessions WHERE user_id = $1", [userId]));
  }

  async deleteUser(userId: number): Promise<void> {
    await writing(this.pool, async (db) => {
      // What they wrote goes too. The tables' own rules delete the sessions and searches,
      // and take the person off their requests.
      await db.query("UPDATE jobs.company_requests SET note = NULL WHERE user_id = $1", [userId]);
      await db.query("DELETE FROM accounts.users WHERE id = $1", [userId]);
    });
  }
}
