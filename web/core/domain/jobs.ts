// Companies, their jobs, and what changed on which day. Pure: no database, no clock.

import { addDays, daysBetween, easternDay } from "./dates";

export type CompanyStatus = "active" | "paused" | "broken";

export type Company = {
  id: number;
  name: string;
  /** The careers page people see. */
  careersUrl: string | null;
  status: CompanyStatus;
  /** The first day its jobs were recorded; null until then. */
  followingSince: string | null;
  openJobs: number;
};

export type Job = {
  id: number;
  companyId: number;
  company: string;
  title: string;
  team: string | null;
  location: string | null;
  url: string | null;
  firstSeen: string;
  lastSeen: string;
  removedOn: string | null;
  /** Already open on the first day its company was followed. */
  baseline: boolean;
};

/** The words a search looks for: each must start a word of a job's title. */
export function wordsOf(query: string): string[] {
  return query.split(/\s+/).filter(Boolean);
}

export type EventKind = "added" | "removed" | "reopened" | "changed";

/** One thing that happened to one job. The first load of a company isn't here: it's a Baseline. */
export type JobEvent = {
  id: number;
  day: string;
  kind: EventKind;
  companyId: number;
  company: string;
  title: string;
  location: string | null;
  url: string | null;
  firstSeen: string;
  openedAtBaseline: boolean;
  /** For "changed": each field's value before and after. */
  details: Record<string, [string | null, string | null]> | null;
};

/** A company's first load: how many jobs were already open. */
export type Baseline = { day: string; companyId: number; company: string; jobs: number };

export const STAGES = ["extract", "transform", "load"] as const;
export type Stage = (typeof STAGES)[number];

export type RunState = "ready" | "running" | "retry" | "dead" | "done";

export type RunStats = {
  pages?: number;
  parsed?: number;
  added?: number;
  removed?: number;
  baseline?: boolean;
};

/** One company's scheduled run through the pipeline. */
export type Run = {
  id: number;
  companyId: number;
  company: string;
  createdAt: string;
  finishedAt: string | null;
  stage: Stage | "done";
  state: RunState;
  /** Failures so far in the current stage. */
  attempts: number;
  /** As recorded. It can name the server's insides: show publicReason() instead. */
  lastError: string | null;
  stageTimes: Partial<Record<Stage, { started: string; finished: string; attempts: number }>>;
  stats: RunStats;
};

/** The day a run belongs to: when it finished, or when it was added if it hasn't. */
export function runDay(run: Run): string {
  return easternDay(run.finishedAt ?? run.createdAt);
}

export type TimeOpen = {
  days: number;
  /** The job was open before its company was followed, so it's been open longer than this. */
  atLeast: boolean;
};

/** How many days a job was listed, counting both its first day and its last. */
export function timeOpen(job: Pick<Job, "firstSeen" | "lastSeen" | "removedOn" | "baseline">): TimeOpen {
  const lastDay = job.removedOn ? addDays(job.removedOn, -1) : job.lastSeen;
  return { days: Math.max(1, daysBetween(job.firstSeen, lastDay) + 1), atLeast: job.baseline };
}

/** A link from a careers site, if it's safe to put on a page: https only. */
export function httpsOnly(url: string): string | null {
  return URL.canParse(url) && new URL(url).protocol === "https:" ? url : null;
}

export type FieldChange = { field: string; before: string | null; after: string | null };

export type ChangeEntry = {
  id: number;
  kind: EventKind;
  companyId: number;
  company: string;
  title: string;
  location: string | null;
  url: string | null;
  /** Removed jobs only. */
  open: TimeOpen | null;
  /** Changed jobs only. */
  changes: FieldChange[];
};

export type ChangeDay =
  /** Something to show: companies started, jobs changed, or a company that couldn't be checked. */
  | { type: "day"; day: string; started: Omit<Baseline, "day">[]; entries: ChangeEntry[]; missed: string[] }
  /** Days checked in full, with nothing new. */
  | { type: "quiet"; from: string; to: string }
  /** Days no run covered, so nothing is known about them. */
  | { type: "unchecked"; from: string; to: string };

const KIND_ORDER: EventKind[] = ["added", "reopened", "changed", "removed"];

// A job whose link alone changed looks the same to a reader.
const SHOWN_FIELDS = ["title", "team", "workplace", "location"];

function toEntry(event: JobEvent): ChangeEntry | null {
  const changes = SHOWN_FIELDS.flatMap((field) => {
    const values = event.details?.[field];
    return values ? [{ field, before: values[0], after: values[1] }] : [];
  });
  if (event.kind === "changed" && changes.length === 0) return null;
  const { id, kind, companyId, company, title, location, url } = event;
  const open =
    kind === "removed"
      ? timeOpen({
          firstSeen: event.firstSeen,
          lastSeen: event.day,
          removedOn: event.day,
          baseline: event.openedAtBaseline,
        })
      : null;
  return { id, kind, companyId, company, title, location, url, open, changes: kind === "changed" ? changes : [] };
}

function byKindCompanyTitle(a: ChangeEntry, b: ChangeEntry): number {
  return (
    KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
    a.company.localeCompare(b.company, "en") ||
    a.title.localeCompare(b.title, "en") ||
    a.id - b.id
  );
}

/**
 * The days from the first one known (no earlier than `from`) to today, newest first.
 * Quiet days next to each other become one line, and so do days nobody checked. Today is
 * left out until a run has finished or failed: until then there's nothing to say about it.
 */
export function groupChanges(input: {
  events: JobEvent[];
  baselines: Baseline[];
  runs: Run[];
  from: string;
  today: string;
}): ChangeDay[] {
  const runs = input.runs.map((run) => ({ run, day: runDay(run) }));
  const known = [...input.events.map((e) => e.day), ...input.baselines.map((b) => b.day), ...runs.map((r) => r.day)];
  if (known.length === 0) return [];
  const earliest = known.reduce((a, b) => (a < b ? a : b));
  const first = earliest > input.from ? earliest : input.from;

  const days: ChangeDay[] = [];
  for (let day = input.today; day >= first; day = addDays(day, -1)) {
    const entries = input.events
      .filter((e) => e.day === day)
      .map(toEntry)
      .filter((e) => e !== null)
      .sort(byKindCompanyTitle);
    const started = input.baselines
      .filter((b) => b.day === day)
      .map(({ companyId, company, jobs }) => ({ companyId, company, jobs }));
    const ofDay = runs.filter((r) => r.day === day).map((r) => r.run);
    const missed = ofDay
      .filter((r) => r.state === "dead" || (r.state !== "done" && day < input.today))
      .map((r) => r.company)
      .sort();

    if (entries.length > 0 || started.length > 0 || missed.length > 0) {
      days.push({ type: "day", day, started, entries, missed });
      continue;
    }
    const checked = ofDay.some((r) => r.state === "done");
    if (day === input.today && !checked) continue;
    const type = checked ? "quiet" : "unchecked";
    const newer = days.at(-1);
    if (newer?.type === type && newer.from === addDays(day, 1)) newer.from = day;
    else days.push({ type, from: day, to: day });
  }
  return days;
}
