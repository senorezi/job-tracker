// The pipeline's runs in words and numbers, for a public page.

import { runDay, STAGES, type Run, type Stage } from "./jobs";

const VERB: Record<Stage, { name: string; doing: string; done: string }> = {
  extract: { name: "Fetch", doing: "Fetching now", done: "Fetched" },
  transform: { name: "Parse", doing: "Parsing now", done: "Parsed" },
  load: { name: "Load", doing: "Loading now", done: "Loaded" },
};

const NEXT_VERB: Record<Stage, string> = { extract: "fetch", transform: "parse", load: "load" };

/** How many times a stage was tried again, over the whole run. */
export function retries(run: Run): number {
  const finished = STAGES.reduce((sum, stage) => sum + Math.max(0, (run.stageTimes[stage]?.attempts ?? 1) - 1), 0);
  // A running stage is already on the try after its last failure; a waiting or dead one isn't.
  const current = run.state === "running" || run.state === "ready" ? run.attempts : Math.max(0, run.attempts - 1);
  return finished + current;
}

const UNREACHABLE = "the careers site couldn’t be reached";
const TOO_SLOW = "the careers site took too long to answer";

/** What each known failure is called on the page. The match keeps only numbers from the message. */
const REASONS: [RegExp, (match: RegExpMatchArray) => string][] = [
  [/^FetchError: page (\d+) answered HTTP (\d+)$/, (m) => `page ${m[1]} answered HTTP ${m[2]}`],
  [/^(?:Connect|Read|Write|Pool)?Timeout(?:Exception|Error)?:/, () => TOO_SLOW],
  [/^(?:Connect|Connection|Read|Write|RemoteProtocol)Error:/, () => UNREACHABLE],
  [/^PermanentError: parsed (\d+) of (\d+) jobs /, (m) => `read ${m[1]} of the ${m[2]} jobs the site reports`],
  [/ reports (\d+) pages; the limit is (\d+)$/, (m) => `the list has ${m[1]} pages, and the limit is ${m[2]}`],
  [/^ParseError:/, () => "the careers page couldn’t be read"],
  [/^LooksBroken: 0 jobs listed where (\d+) were open$/, (m) => `0 jobs listed where ${m[1]} were open`],
  [/^ResponseTooLarge:/, () => "the careers site’s answer was too large"],
  [/^The worker stopped responding\b/, () => "the worker stopped responding"],
];

/**
 * Why a run failed, safe to publish. A recorded error can hold the server's addresses,
 * file paths and process names, so only the reasons above are told; the rest is generic.
 */
export function publicReason(lastError: string | null): string {
  for (const [pattern, words] of REASONS) {
    const match = lastError?.match(pattern);
    if (match) return words(match);
  }
  return "an unexpected error";
}

export type Outcome = { kind: "loaded" | "waiting" | "failed"; text: string };

/** Where a run is, in words: "Loaded after 1 retry", "Fetch failed: page 7 answered HTTP 503". */
export function runOutcome(run: Run): Outcome {
  if (run.stage === "done") {
    const again = retries(run);
    const suffix = again === 0 ? "" : ` after ${again} ${again === 1 ? "retry" : "retries"}`;
    return { kind: "loaded", text: `Loaded${suffix}` };
  }
  const stage = run.stage;
  if (run.state === "dead") {
    return { kind: "failed", text: `${VERB[stage].name} failed: ${publicReason(run.lastError)}` };
  }
  if (run.state === "retry") {
    return { kind: "waiting", text: `${VERB[stage].name} failed, will try again: ${publicReason(run.lastError)}` };
  }
  if (run.state === "running") return { kind: "waiting", text: VERB[stage].doing };
  const before = STAGES[STAGES.indexOf(stage) - 1];
  return {
    kind: "waiting",
    text: before ? `${VERB[before].done}, waiting to ${NEXT_VERB[stage]}` : `Waiting to ${NEXT_VERB[stage]}`,
  };
}

/** How long a finished stage took, in milliseconds; null if it hasn't finished. */
export function stageMs(run: Run, stage: Stage): number | null {
  const times = run.stageTimes[stage];
  return times ? Date.parse(times.finished) - Date.parse(times.started) : null;
}

/** The runs of the latest day that has any. */
function ofLatestDay(runs: Run[]): { day: string; runs: Run[] } | null {
  if (runs.length === 0) return null;
  const day = runs.map(runDay).reduce((a, b) => (a > b ? a : b));
  return { day, runs: runs.filter((r) => runDay(r) === day) };
}

export type CheckStatus = {
  day: string;
  /** When the day's last run finished; null if none has. */
  checkedAt: string | null;
  companies: number;
  loaded: number;
  /** Company names. */
  failed: string[];
  waiting: string[];
};

/** The latest day's check in one line's worth of facts. */
export function checkStatus(runs: Run[]): CheckStatus | null {
  const latest = ofLatestDay(runs);
  if (!latest) return null;
  const named = (kind: Outcome["kind"]) =>
    latest.runs
      .filter((r) => runOutcome(r).kind === kind)
      .map((r) => r.company)
      .sort();
  const finished = latest.runs.flatMap((r) => (r.finishedAt ? [r.finishedAt] : [])).sort();
  return {
    day: latest.day,
    checkedAt: finished.at(-1) ?? null,
    companies: new Set(latest.runs.map((r) => r.company)).size,
    loaded: named("loaded").length,
    failed: named("failed"),
    waiting: named("waiting"),
  };
}

type StageSummary = {
  finished: number;
  failed: number;
  /** Added up over the day's runs; null if none finished this stage. */
  ms: number | null;
};

export type DaySummary = {
  day: string;
  /** When the day's first run was added. */
  startedAt: string;
  runs: number;
  stages: {
    extract: StageSummary & { pages: number };
    transform: StageSummary & { jobs: number };
    /** `started`: jobs already open at companies loaded for the first time, which aren't "added". */
    load: StageSummary & { added: number; removed: number; started: number };
  };
};

/** The latest day's runs, stage by stage: the pipeline row. */
export function latestDay(runs: Run[]): DaySummary | null {
  const latest = ofLatestDay(runs);
  if (!latest) return null;
  const summary = (stage: Stage): StageSummary => {
    const times = latest.runs.map((r) => stageMs(r, stage)).filter((ms) => ms !== null);
    return {
      finished: times.length,
      failed: latest.runs.filter((r) => r.state === "dead" && r.stage === stage).length,
      ms: times.length > 0 ? times.reduce((a, b) => a + b, 0) : null,
    };
  };
  const total = (value: (run: Run) => number | undefined) => latest.runs.reduce((sum, r) => sum + (value(r) ?? 0), 0);
  return {
    day: latest.day,
    startedAt: latest.runs.map((r) => r.createdAt).sort()[0],
    runs: latest.runs.length,
    stages: {
      extract: { ...summary("extract"), pages: total((r) => r.stats.pages) },
      transform: { ...summary("transform"), jobs: total((r) => r.stats.parsed) },
      load: {
        ...summary("load"),
        added: total((r) => (r.stats.baseline ? 0 : r.stats.added)),
        removed: total((r) => r.stats.removed),
        started: total((r) => (r.stats.baseline ? r.stats.added : 0)),
      },
    },
  };
}
