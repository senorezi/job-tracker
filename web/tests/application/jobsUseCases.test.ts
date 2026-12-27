import { describe, expect, it } from "vitest";
import { NotFoundError } from "@/core/application/errors";
import { makeJobsUseCases } from "@/core/application/jobsUseCases";
import type { JobsFilter, JobsRepository } from "@/core/application/ports";
import type { Company, Job } from "@/core/domain/jobs";
import { event, run } from "../support/build";

const AIRBNB: Company = {
  id: 1,
  name: "Airbnb",
  careersUrl: "https://careers.airbnb.com/positions/",
  status: "active",
  followingSince: "2026-12-26",
  openJobs: 194,
};
const DROPBOX: Company = { ...AIRBNB, id: 2, name: "Dropbox", openJobs: 82 };

const JOB: Job = {
  id: 7,
  companyId: 1,
  company: "Airbnb",
  title: "Systems Engineer",
  team: "Engineering",
  location: "United States",
  url: "https://careers.airbnb.com/positions/7/",
  firstSeen: "2026-12-26",
  lastSeen: "2026-12-29",
  removedOn: null,
  baseline: true,
};

function setup(over: Partial<JobsRepository> = {}) {
  const asked: { events?: unknown[]; runs?: unknown[]; jobs?: JobsFilter } = {};
  const repo: JobsRepository = {
    companies: async () => [AIRBNB, DROPBOX],
    jobs: async (filter) => {
      asked.jobs = filter;
      return [JOB];
    },
    matching: async () => ({ open: [], events: [], added: 0 }),
    events: async (...args) => {
      asked.events = args;
      return [event({ day: "2026-12-29" })];
    },
    baselines: async () => [],
    runs: async (...args) => {
      asked.runs = args;
      return [run({ day: "2026-12-29" })];
    },
    ...over,
  };
  // 9 AM Eastern on Dec 29.
  return { asked, useCases: makeJobsUseCases({ repo, clock: { now: () => new Date("2026-12-29T14:00:00Z") } }) };
}

describe("getChanges", () => {
  it("covers the days asked for, today included", async () => {
    const { asked, useCases } = setup();
    const changes = await useCases.getChanges({ days: 30, companyId: null });
    expect(asked.events).toEqual(["2026-11-30", null]);
    expect(changes).toMatchObject({ from: "2026-11-30", today: "2026-12-29", status: { day: "2026-12-29", loaded: 1 } });
    expect(changes.days).toHaveLength(1);
    expect(changes.companies).toEqual([
      { id: 1, name: "Airbnb" },
      { id: 2, name: "Dropbox" },
    ]);
  });

  it("narrows to one company, and refuses one that isn't followed", async () => {
    const { asked, useCases } = setup();
    await useCases.getChanges({ days: 30, companyId: 2 });
    expect(asked.events).toEqual(["2026-11-30", 2]);
    await expect(useCases.getChanges({ days: 30, companyId: 99 })).rejects.toThrow(NotFoundError);
  });
});

describe("getJobs", () => {
  it("splits the query into words and adds how long each job has been open", async () => {
    const { asked, useCases } = setup();
    const result = await useCases.getJobs({ removed: false, query: "  systems   engineer ", companyId: null });
    expect(asked.jobs).toEqual({ removed: false, words: ["systems", "engineer"], companyId: null });
    expect(result.jobs).toEqual([{ ...JOB, open: { days: 4, atLeast: true } }]);
    expect(result).toMatchObject({ today: "2026-12-29", removed: false });
    expect(result.companies).toHaveLength(2);
  });

  it("asks for every job without a query, and refuses an unknown company", async () => {
    const { asked, useCases } = setup();
    await useCases.getJobs({ removed: true, query: "", companyId: 1 });
    expect(asked.jobs).toEqual({ removed: true, words: [], companyId: 1 });
    await expect(useCases.getJobs({ removed: false, query: "", companyId: 99 })).rejects.toThrow(NotFoundError);
  });
});

describe("getCompanies", () => {
  it("gives each company its latest run, in words", async () => {
    const { useCases } = setup({
      runs: async () => [
        run({ day: "2026-12-29", state: "dead", stage: "extract", lastError: "ConnectError: refused by 10.0.0.1" }),
        run({ day: "2026-12-28" }),
      ],
    });
    const { companies } = await useCases.getCompanies();
    expect(companies[0].lastRun).toEqual({
      day: "2026-12-29",
      outcome: { kind: "failed", text: "Fetch failed: the careers site couldn’t be reached" },
    });
    expect(companies[1].lastRun).toBeNull();
  });
});

describe("getRuns", () => {
  it("sums up the latest day and lists each run without its recorded error", async () => {
    const { asked, useCases } = setup({
      runs: async (...args) => {
        asked.runs = args;
        return [
          run({
            day: "2026-12-29",
            stats: { pages: 20, parsed: 194, added: 2, removed: 1 },
            stageTimes: { extract: { started: "2026-12-29T12:30:00Z", finished: "2026-12-29T12:30:46Z", attempts: 2 } },
          }),
          run({ day: "2026-12-28", state: "dead", stage: "extract", attempts: 4, lastError: "OSError: /srv/secret" }),
        ];
      },
    });
    const { summary, runs } = await useCases.getRuns({ days: 14 });
    expect(asked.runs).toEqual(["2026-12-16", null]);
    expect(summary).toMatchObject({ day: "2026-12-29", runs: 1 });
    expect(runs[0]).toMatchObject({
      day: "2026-12-29",
      company: "Airbnb",
      outcome: { kind: "loaded", text: "Loaded after 1 retry" },
      retries: 1,
      ms: { extract: 46000, transform: null, load: null },
      pages: 20,
      parsed: 194,
      added: 2,
      removed: 1,
      started: null,
    });
    expect(JSON.stringify(runs)).not.toContain("/srv");
  });

  it("lists the newest day first, and a day's companies by name", async () => {
    const { useCases } = setup({
      runs: async () => [
        run({ day: "2026-12-29", company: "Dropbox" }),
        run({ day: "2026-12-29" }),
        run({ day: "2026-12-28", company: "Dropbox" }),
      ],
    });
    const { runs } = await useCases.getRuns({ days: 14 });
    expect(runs.map((r) => [r.day, r.company])).toEqual([
      ["2026-12-29", "Airbnb"],
      ["2026-12-29", "Dropbox"],
      ["2026-12-28", "Dropbox"],
    ]);
  });

  it("doesn't count a company's first load as added", async () => {
    const { useCases } = setup({
      runs: async () => [run({ stats: { pages: 20, parsed: 194, added: 194, removed: 0, baseline: true } })],
    });
    expect((await useCases.getRuns({ days: 14 })).runs[0]).toMatchObject({ added: null, removed: null, started: 194 });
  });
});
