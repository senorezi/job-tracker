// What the site can answer: changes by day, jobs, companies, and the pipeline's own runs.

import { addDays, easternDay } from "../domain/dates";
import {
  groupChanges,
  runDay,
  timeOpen,
  type ChangeDay,
  type Company,
  type Job,
  type Run,
  type Stage,
  type TimeOpen,
} from "../domain/jobs";
import {
  checkStatus,
  latestDay,
  retries,
  runOutcome,
  stageMs,
  type CheckStatus,
  type DaySummary,
  type Outcome,
} from "../domain/runs";
import { NotFoundError } from "./errors";
import type { Clock, JobsRepository } from "./ports";

export type CompanyOption = Pick<Company, "id" | "name">;

export type Changes = {
  from: string;
  today: string;
  status: CheckStatus | null;
  companies: CompanyOption[];
  /** Newest first. */
  days: ChangeDay[];
};

export type JobRow = Job & { open: TimeOpen };

export type JobList = { today: string; removed: boolean; companies: CompanyOption[]; jobs: JobRow[] };

export type CompanyRow = Company & { lastRun: { day: string; outcome: Outcome } | null };

export type CompanyList = { today: string; companies: CompanyRow[] };

export type RunRow = {
  id: number;
  day: string;
  companyId: number;
  company: string;
  outcome: Outcome;
  retries: number;
  /** How long each stage took; null if it hasn't finished. */
  ms: Record<Stage, number | null>;
  pages: number | null;
  parsed: number | null;
  /** Null until the run has loaded, and on a company's first load. */
  added: number | null;
  removed: number | null;
  /** A company's first load: the jobs already open, which aren't "added". */
  started: number | null;
};

export type RunList = { today: string; summary: DaySummary | null; runs: RunRow[] };

export type JobsUseCases = {
  getChanges(input: { days: number; companyId: number | null }): Promise<Changes>;
  getJobs(input: { removed: boolean; query: string; companyId: number | null }): Promise<JobList>;
  getCompanies(): Promise<CompanyList>;
  getRuns(input: { days: number }): Promise<RunList>;
};

/** How far back Companies looks for each company's last run. */
const LAST_RUN_DAYS = 30;

function toRow(run: Run): RunRow {
  const { pages, parsed, added, removed, baseline } = run.stats;
  return {
    id: run.id,
    day: runDay(run),
    companyId: run.companyId,
    company: run.company,
    outcome: runOutcome(run),
    retries: retries(run),
    ms: { extract: stageMs(run, "extract"), transform: stageMs(run, "transform"), load: stageMs(run, "load") },
    pages: pages ?? null,
    parsed: parsed ?? null,
    added: baseline ? null : (added ?? null),
    removed: baseline ? null : (removed ?? null),
    started: baseline ? (added ?? null) : null,
  };
}

export function makeJobsUseCases({ repo, clock }: { repo: JobsRepository; clock: Clock }): JobsUseCases {
  const today = () => easternDay(clock.now());
  /** The first of `days` days that end today. */
  const since = (days: number) => addDays(today(), 1 - days);

  /** Every company followed, checked to include `companyId` when there is one. */
  async function followed(companyId: number | null): Promise<CompanyOption[]> {
    const companies = (await repo.companies()).map(({ id, name }) => ({ id, name }));
    if (companyId !== null && !companies.some((c) => c.id === companyId)) {
      throw new NotFoundError("That company isn’t followed here.");
    }
    return companies;
  }

  return {
    async getChanges({ days, companyId }) {
      const companies = await followed(companyId);
      const from = since(days);
      const [events, baselines, runs] = await Promise.all([
        repo.events(from, companyId),
        repo.baselines(from, companyId),
        repo.runs(from, companyId),
      ]);
      return {
        from,
        today: today(),
        status: checkStatus(runs),
        companies,
        days: groupChanges({ events, baselines, runs, from, today: today() }),
      };
    },

    async getJobs({ removed, query, companyId }) {
      const companies = await followed(companyId);
      const words = query.split(/\s+/).filter(Boolean);
      const jobs = await repo.jobs({ removed, words, companyId });
      return { today: today(), removed, companies, jobs: jobs.map((job) => ({ ...job, open: timeOpen(job) })) };
    },

    async getCompanies() {
      const [companies, runs] = await Promise.all([repo.companies(), repo.runs(since(LAST_RUN_DAYS), null)]);
      return {
        today: today(),
        companies: companies.map((company) => {
          const last = runs.find((r) => r.companyId === company.id); // newest first
          return { ...company, lastRun: last ? { day: runDay(last), outcome: runOutcome(last) } : null };
        }),
      };
    },

    async getRuns({ days }) {
      const runs = await repo.runs(since(days), null);
      // Newest day first; within a day, by company.
      const rows = runs.map(toRow).sort((a, b) => b.day.localeCompare(a.day) || a.company.localeCompare(b.company, "en"));
      return { today: today(), summary: latestDay(runs), runs: rows };
    },
  };
}
