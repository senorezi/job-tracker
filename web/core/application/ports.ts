// What the use cases need from the outside world. infrastructure/ implements these.

import type { Baseline, Company, Job, JobEvent, Run } from "../domain/jobs";

export interface Clock {
  now(): Date;
}

export type JobsFilter = {
  /** Jobs taken down, instead of the open ones. */
  removed: boolean;
  /** Each must start a word of the title, ignoring case and accents. None: every job. */
  words: string[];
  companyId: number | null;
};

/** A saved search, and the moments its changes and its new jobs are counted from. */
export type SearchFilter = {
  words: string[];
  /** None: every company. */
  companyIds: number[];
  /** The first Eastern day of changes to return. */
  since: string;
  /** When the last visit ended; null: nothing counts as new. */
  newSince: Date | null;
};

export type SearchMatches = {
  open: Job[];
  /** Without the companies' first loads. */
  events: JobEvent[];
  /** How many of the open jobs appeared (or came back) after `newSince`. */
  added: number;
};

/** Reads what the pipeline collected. Drafts and test runs aren't public, so it never returns them. */
export interface JobsRepository {
  companies(): Promise<Company[]>;
  jobs(filter: JobsFilter): Promise<Job[]>;
  /** What a saved search finds, by the same rule as jobs(). */
  matching(filter: SearchFilter): Promise<SearchMatches>;
  /** What happened from an Eastern day on, without the companies' first loads. */
  events(since: string, companyId: number | null): Promise<JobEvent[]>;
  /** The companies first loaded from an Eastern day on. */
  baselines(since: string, companyId: number | null): Promise<Baseline[]>;
  /** The scheduled runs added from an Eastern day on, newest first. */
  runs(since: string, companyId: number | null): Promise<Run[]>;
}
