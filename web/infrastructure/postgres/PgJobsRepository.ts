import type { Pool } from "pg";
import type { JobsFilter, JobsRepository, SearchFilter, SearchMatches } from "../../core/application/ports";
import { EASTERN } from "../../core/domain/dates";
import { httpsOnly, type Baseline, type Company, type Job, type JobEvent, type Run } from "../../core/domain/jobs";

// Days are cast to text, because the driver would turn a DATE into a moment in the
// server's own time zone. Ids are cast to int, because it returns BIGINT as text.

const JOB = `
  j.id::int AS id, j.company_id::int AS "companyId", c.name AS company, j.title, j.team, j.location, j.url,
  j.first_seen::text AS "firstSeen", j.last_seen::text AS "lastSeen", j.removed_on::text AS "removedOn", j.baseline`;

const EVENT = `
  e.id::int AS id, e.day::text AS day, e.kind, j.company_id::int AS "companyId", c.name AS company,
  j.title, j.location, j.url, j.first_seen::text AS "firstSeen", j.baseline AS "openedAtBaseline", e.details`;

/**
 * The one place that says when a job matches a search: every word starts a word of the
 * title, in any order, ignoring case and accents. "engineer" finds "Engineering Manager",
 * and "gine" finds nothing. A word that starts with a symbol ("&") may sit anywhere.
 * Everything but letters and digits is escaped, so what people type is never a pattern.
 * `words` names the query's parameter that holds them.
 */
const titleHas = (words: "$1" | "$3") => `
  NOT EXISTS (
    SELECT 1 FROM unnest(${words}::text[]) AS typed (word), jobs.fold(typed.word) AS folded (word)
    WHERE j.search_text !~ (
      CASE WHEN folded.word ~ '^[[:alnum:]]' THEN '(^|[^[:alnum:]])' ELSE '' END
      || regexp_replace(folded.word, '([^[:alnum:]])', '\\\\\\1', 'g'))
  )`;

const safeLink = <T extends { url: string }>(row: T) => ({ ...row, url: httpsOnly(row.url) });

/**
 * Reads the pipeline's tables (pipeline/migrations/). Every query has parameters, never
 * text put together from input. Only what the pages show is selected: not a company's
 * request settings, a run's worker, or the saved pages.
 */
export class PgJobsRepository implements JobsRepository {
  constructor(private readonly pool: Pool) {}

  async companies(): Promise<Company[]> {
    const { rows } = await this.pool.query<Omit<Company, "careersUrl"> & { careersUrl: string }>(
      `SELECT c.id::int AS id, c.name, c.careers_url AS "careersUrl", c.status,
              min(j.first_seen)::text AS "followingSince",
              count(j.id) FILTER (WHERE j.removed_on IS NULL)::int AS "openJobs"
       FROM jobs.companies c LEFT JOIN jobs.jobs j ON j.company_id = c.id
       WHERE c.status <> 'draft'
       GROUP BY c.id
       ORDER BY lower(c.name)`,
    );
    return rows.map((row) => ({ ...row, careersUrl: httpsOnly(row.careersUrl) }));
  }

  async jobs({ removed, words, companyId }: JobsFilter): Promise<Job[]> {
    const { rows } = await this.pool.query<Omit<Job, "url"> & { url: string }>(
      `SELECT ${JOB}
       FROM jobs.jobs j JOIN jobs.companies c ON c.id = j.company_id
       WHERE c.status <> 'draft'
         AND (j.removed_on IS NOT NULL) = $1
         AND ($2::int IS NULL OR j.company_id = $2)
         AND ${titleHas("$3")}
       ORDER BY j.title, j.id`,
      [removed, companyId, words],
    );
    return rows.map(safeLink);
  }

  async matching({ words, companyIds, since, newSince }: SearchFilter): Promise<SearchMatches> {
    const matches = `c.status <> 'draft' AND (cardinality($2::int[]) = 0 OR j.company_id = ANY ($2)) AND ${titleHas("$1")}`;
    const [open, events] = await Promise.all([
      this.pool.query<Omit<Job, "url"> & { url: string; isNew: boolean }>(
        `SELECT ${JOB},
                EXISTS (SELECT 1 FROM jobs.job_events e
                        WHERE e.job_id = j.id AND e.kind IN ('added', 'reopened') AND NOT e.baseline
                          AND e.created_at > $3::timestamptz) AS "isNew"
         FROM jobs.jobs j JOIN jobs.companies c ON c.id = j.company_id
         WHERE j.removed_on IS NULL AND ${matches}
         ORDER BY j.first_seen DESC, j.title, j.id`,
        [words, companyIds, newSince],
      ),
      this.pool.query<Omit<JobEvent, "url"> & { url: string }>(
        `SELECT ${EVENT}
         FROM jobs.job_events e
         JOIN jobs.jobs j ON j.id = e.job_id
         JOIN jobs.companies c ON c.id = j.company_id
         WHERE e.day >= $3::date AND NOT e.baseline AND ${matches}
         ORDER BY e.day DESC, e.id`,
        [words, companyIds, since],
      ),
    ]);
    let added = 0;
    const jobs = open.rows.map(({ isNew, ...job }) => {
      if (isNew) added++;
      return safeLink(job);
    });
    return { open: jobs, events: events.rows.map(safeLink), added };
  }

  async events(since: string, companyId: number | null): Promise<JobEvent[]> {
    const { rows } = await this.pool.query<Omit<JobEvent, "url"> & { url: string }>(
      `SELECT ${EVENT}
       FROM jobs.job_events e
       JOIN jobs.jobs j ON j.id = e.job_id
       JOIN jobs.companies c ON c.id = j.company_id
       WHERE e.day >= $1::date AND NOT e.baseline AND c.status <> 'draft'
         AND ($2::int IS NULL OR j.company_id = $2)
       ORDER BY e.day DESC, e.id`,
      [since, companyId],
    );
    return rows.map(safeLink);
  }

  async baselines(since: string, companyId: number | null): Promise<Baseline[]> {
    const { rows } = await this.pool.query<Baseline>(
      `SELECT e.day::text AS day, j.company_id::int AS "companyId", c.name AS company, count(*)::int AS jobs
       FROM jobs.job_events e
       JOIN jobs.jobs j ON j.id = e.job_id
       JOIN jobs.companies c ON c.id = j.company_id
       WHERE e.day >= $1::date AND e.baseline AND c.status <> 'draft'
         AND ($2::int IS NULL OR j.company_id = $2)
       GROUP BY e.day, j.company_id, c.name
       ORDER BY e.day DESC, lower(c.name)`,
      [since, companyId],
    );
    return rows;
  }

  async runs(since: string, companyId: number | null): Promise<Run[]> {
    const { rows } = await this.pool.query<Omit<Run, "createdAt" | "finishedAt"> & { createdAt: Date; finishedAt: Date | null }>(
      `SELECT r.id::int AS id, r.subject_id::int AS "companyId", c.name AS company, r.created_at AS "createdAt",
              r.finished_at AS "finishedAt", r.stage, r.state, r.attempts, r.last_error AS "lastError",
              r.stage_times AS "stageTimes", r.stats
       FROM etl.runs r JOIN jobs.companies c ON c.id = r.subject_id
       WHERE r.pipeline = 'jobs' AND r.mode = 'scheduled' AND c.status <> 'draft'
         AND r.created_at >= ($1::date::timestamp AT TIME ZONE '${EASTERN}')
         AND ($2::int IS NULL OR r.subject_id = $2)
       ORDER BY r.created_at DESC, r.id DESC`,
      [since, companyId],
    );
    return rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      finishedAt: row.finishedAt?.toISOString() ?? null,
    }));
  }
}
