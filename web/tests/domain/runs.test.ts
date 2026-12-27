import { describe, expect, it } from "vitest";
import { checkStatus, latestDay, publicReason, retries, runOutcome, stageMs } from "@/core/domain/runs";
import { run } from "../support/build";

describe("runOutcome", () => {
  it.each([
    [{}, "loaded", "Loaded"],
    [{ stage: "extract", state: "ready" }, "waiting", "Waiting to fetch"],
    [{ stage: "transform", state: "ready" }, "waiting", "Fetched, waiting to parse"],
    [{ stage: "load", state: "ready" }, "waiting", "Parsed, waiting to load"],
    [{ stage: "extract", state: "running" }, "waiting", "Fetching now"],
    [{ stage: "load", state: "running" }, "waiting", "Loading now"],
    [
      { stage: "extract", state: "retry", attempts: 1, lastError: "FetchError: page 7 answered HTTP 503" },
      "waiting",
      "Fetch failed, will try again: page 7 answered HTTP 503",
    ],
    [
      { stage: "extract", state: "dead", attempts: 4, lastError: "ReadTimeout: The read operation timed out" },
      "failed",
      "Fetch failed: the careers site took too long to answer",
    ],
    [
      { stage: "transform", state: "dead", attempts: 1, lastError: "ParseError: not JSON: Expecting value" },
      "failed",
      "Parse failed: the careers page couldn’t be read",
    ],
  ] as const)("%j is %s: %s", (over, kind, text) => {
    expect(runOutcome(run(over))).toEqual({ kind, text });
  });

  it("counts the retries of a run that got there in the end", () => {
    const twice = run({ stageTimes: { extract: { started: "", finished: "", attempts: 3 } } });
    expect(runOutcome(twice).text).toBe("Loaded after 2 retries");
    const once = run({ stageTimes: { extract: { started: "", finished: "", attempts: 2 } } });
    expect(runOutcome(once).text).toBe("Loaded after 1 retry");
  });
});

describe("retries", () => {
  it("adds up every stage, and doesn't count the first try", () => {
    const tried = (attempts: number) => ({ started: "", finished: "", attempts });
    expect(retries(run({}))).toBe(0);
    expect(retries(run({ stageTimes: { extract: tried(3), transform: tried(1), load: tried(2) } }))).toBe(3);
    expect(retries(run({ stage: "extract", state: "dead", attempts: 4, stageTimes: {} }))).toBe(3);
    expect(retries(run({ stage: "extract", state: "dead", attempts: 1, stageTimes: {} }))).toBe(0);
    expect(retries(run({ stage: "extract", state: "retry", attempts: 2, stageTimes: {} }))).toBe(1);
    expect(retries(run({ stage: "extract", state: "running", attempts: 2, stageTimes: {} }))).toBe(2);
  });
});

// The Pipeline page is public. What a run recorded can name the server's processes,
// addresses and files, so only known reasons are repeated.
describe("publicReason", () => {
  it.each([
    ["FetchError: page 7 answered HTTP 503", "page 7 answered HTTP 503"],
    ["ConnectError: [Errno 111] Connection refused", "the careers site couldn’t be reached"],
    ["ConnectionError: careers.example.com doesn't resolve: [Errno -2]", "the careers site couldn’t be reached"],
    ["PermanentError: parsed 193 of 194 jobs Airbnb reports (the list may have changed)", "read 193 of the 194 jobs the site reports"],
    ["PermanentError: Airbnb reports 80 pages; the limit is 50", "the list has 80 pages, and the limit is 50"],
    ["LooksBroken: 0 jobs listed where 194 were open", "0 jobs listed where 194 were open"],
    ["ResponseTooLarge: careers.example.com answered more than 5,242,880 bytes", "the careers site’s answer was too large"],
    ["The worker stopped responding (held since 2026-12-26 by srv-1:4242)", "the worker stopped responding"],
  ])("%s", (recorded, shown) => {
    expect(publicReason(recorded)).toBe(shown);
  });

  it("hides everything else", () => {
    for (const recorded of [
      'OperationalError: connection to server on socket "/run/postgresql/.s.PGSQL.5432" failed',
      "HostNotAllowed: jobs.example.com resolves to 10.0.0.4, which isn't a public address",
      "PermanentError: run 7 has no saved pages to parse",
      "FetchError: something /srv/job-tracker unexpected",
      "",
      null,
    ]) {
      expect(publicReason(recorded)).toBe("an unexpected error");
    }
  });
});

describe("stageMs", () => {
  it("is how long a finished stage took", () => {
    const r = run({
      stageTimes: { extract: { started: "2026-12-26T19:48:51.097Z", finished: "2026-12-26T19:49:37.211Z", attempts: 1 } },
    });
    expect(stageMs(r, "extract")).toBe(46114);
    expect(stageMs(r, "load")).toBeNull();
  });
});

describe("checkStatus", () => {
  it("is null before the first run", () => {
    expect(checkStatus([])).toBeNull();
  });

  it("describes the latest day's runs only", () => {
    const status = checkStatus([
      run({ day: "2026-12-29", state: "dead", stage: "extract" }),
      run({ day: "2026-12-30", finishedAt: "2026-12-30T12:31:05Z" }),
      run({ day: "2026-12-30", company: "Dropbox", finishedAt: "2026-12-30T12:31:40Z" }),
    ]);
    expect(status).toEqual({
      day: "2026-12-30",
      checkedAt: "2026-12-30T12:31:40Z",
      companies: 2,
      loaded: 2,
      failed: [],
      waiting: [],
    });
  });

  it("names what failed and what's still going", () => {
    const status = checkStatus([
      run({ day: "2026-12-30", state: "dead", stage: "extract" }),
      run({ day: "2026-12-30", company: "Dropbox", state: "retry", stage: "extract" }),
    ]);
    expect(status).toMatchObject({ checkedAt: null, loaded: 0, failed: ["Airbnb"], waiting: ["Dropbox"] });
  });
});

describe("latestDay", () => {
  const times = (seconds: number) => ({
    started: "2026-12-30T12:30:00.000Z",
    finished: new Date(Date.parse("2026-12-30T12:30:00.000Z") + seconds * 1000).toISOString(),
    attempts: 1,
  });

  it("adds up each stage over the day's companies", () => {
    const summary = latestDay([
      run({
        day: "2026-12-30",
        stageTimes: { extract: times(46), transform: times(0.062), load: times(0.059) },
        stats: { pages: 20, parsed: 194, added: 2, removed: 1 },
      }),
      run({
        day: "2026-12-30",
        company: "Dropbox",
        stageTimes: { extract: times(1), transform: times(0.01), load: times(0.02) },
        stats: { pages: 1, parsed: 82, added: 82, removed: 0, baseline: true },
      }),
    ]);
    expect(summary).toMatchObject({
      day: "2026-12-30",
      runs: 2,
      stages: {
        extract: { finished: 2, failed: 0, ms: 47000, pages: 21 },
        transform: { finished: 2, failed: 0, ms: 72, jobs: 276 },
        load: { finished: 2, failed: 0, ms: 79, added: 2, removed: 1, started: 82 },
      },
    });
  });

  it("marks the stage where a run failed", () => {
    const summary = latestDay([
      run({ day: "2026-12-30", state: "dead", stage: "transform", stageTimes: { extract: times(40) }, stats: { pages: 20 } }),
    ])!;
    expect(summary.stages.extract).toMatchObject({ finished: 1, failed: 0, pages: 20 });
    expect(summary.stages.transform).toMatchObject({ finished: 0, failed: 1, ms: null });
    expect(summary.stages.load).toMatchObject({ finished: 0, failed: 0, ms: null });
  });

  it("is null before the first run", () => {
    expect(latestDay([])).toBeNull();
  });
});
