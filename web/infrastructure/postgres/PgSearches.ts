import type { Pool, PoolClient } from "pg";
import type { SearchStore } from "../../core/application/accountPorts";
import type { CompanyRequest, CompanyRequestInput, SavedSearch, SearchInput } from "../../core/domain/accounts";
import { EASTERN } from "../../core/domain/dates";
import { writing } from "./pool";

/** After this long away, coming back is a new visit; sooner, it's a reload. */
const VISIT_GAP = "1 hour";

/**
 * One at a time per person, so two requests at once can't both be the last one allowed.
 * False when the account is gone.
 */
async function lockUser(db: PoolClient, userId: number): Promise<boolean> {
  return (await db.query("SELECT 1 FROM accounts.users WHERE id = $1 FOR UPDATE", [userId])).rowCount === 1;
}

/** Saved searches and company requests. Every query names the person whose rows it may touch. */
export class PgSearches implements SearchStore {
  constructor(private readonly pool: Pool) {}

  async searches(userId: number): Promise<SavedSearch[]> {
    const { rows } = await this.pool.query<SavedSearch>(
      `SELECT id::int AS id, query, company_ids::int[] AS "companyIds"
       FROM jobs.saved_searches WHERE user_id = $1 ORDER BY id`,
      [userId],
    );
    return rows;
  }

  addSearch(userId: number, { query, companyIds }: SearchInput, limit: number): Promise<boolean> {
    return writing(this.pool, async (db) => {
      if (!(await lockUser(db, userId))) return false;
      const added = await db.query(
        `INSERT INTO jobs.saved_searches (user_id, query, company_ids)
         SELECT $1::bigint, $2::text, $3::bigint[]
         WHERE (SELECT count(*) FROM jobs.saved_searches WHERE user_id = $1) < $4`,
        [userId, query, companyIds, limit],
      );
      return added.rowCount === 1;
    });
  }

  changeSearch(userId: number, id: number, { query, companyIds }: SearchInput): Promise<boolean> {
    return writing(this.pool, async (db) => {
      const changed = await db.query("UPDATE jobs.saved_searches SET query = $3, company_ids = $4 WHERE id = $2 AND user_id = $1", [
        userId,
        id,
        query,
        companyIds,
      ]);
      return changed.rowCount === 1;
    });
  }

  removeSearch(userId: number, id: number): Promise<boolean> {
    return writing(this.pool, async (db) => {
      const removed = await db.query("DELETE FROM jobs.saved_searches WHERE id = $2 AND user_id = $1", [userId, id]);
      return removed.rowCount === 1;
    });
  }

  visit(userId: number, now: Date): Promise<Date | null> {
    return writing(this.pool, async (db) => {
      const { rows } = await db.query<{ new_since: Date | null }>(
        `UPDATE accounts.users
         SET new_since = CASE WHEN searches_seen_at < $2::timestamptz - $3::interval THEN searches_seen_at ELSE new_since END,
             searches_seen_at = $2
         WHERE id = $1 RETURNING new_since`,
        [userId, now, VISIT_GAP],
      );
      return rows[0]?.new_since ?? null;
    });
  }

  async requests(userId: number): Promise<CompanyRequest[]> {
    const { rows } = await this.pool.query<CompanyRequest>(
      `SELECT r.id::int AS id, r.name, r.careers_url AS "careersUrl", r.note, r.status,
              (r.created_at AT TIME ZONE '${EASTERN}')::date::text AS "askedOn",
              (SELECT min(j.first_seen)::text FROM jobs.jobs j
               WHERE r.status = 'accepted' AND j.company_id = r.company_id) AS "followingSince"
       FROM jobs.company_requests r WHERE r.user_id = $1 ORDER BY r.id DESC`,
      [userId],
    );
    return rows;
  }

  addRequest(userId: number, { name, careersUrl, note }: CompanyRequestInput, limit: number): Promise<boolean> {
    return writing(this.pool, async (db) => {
      if (!(await lockUser(db, userId))) return false;
      const added = await db.query(
        `INSERT INTO jobs.company_requests (user_id, name, careers_url, note)
         SELECT $1::bigint, $2::text, $3::text, $4::text
         WHERE (SELECT count(*) FROM jobs.company_requests WHERE user_id = $1 AND status = 'pending') < $5`,
        [userId, name, careersUrl, note, limit],
      );
      return added.rowCount === 1;
    });
  }
}
