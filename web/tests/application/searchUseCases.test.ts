import { describe, expect, it, vi } from "vitest";
import { InvalidInputError, NotFoundError } from "@/core/application/errors";
import type { JobsRepository, SearchMatches } from "@/core/application/ports";
import type { SearchStore } from "@/core/application/accountPorts";
import { makeSearchUseCases } from "@/core/application/searchUseCases";
import type { Company, Job } from "@/core/domain/jobs";
import { event } from "../support/build";

const NOW = new Date("2026-12-30T15:00:00Z");
const company = (id: number, name: string): Company => ({
  id, name, careersUrl: null, status: "active", followingSince: "2026-12-26", openJobs: 1,
});
const JOB: Job = {
  id: 7, companyId: 1, company: "Airbnb", title: "Systems Engineer", team: null, location: null, url: null,
  firstSeen: "2026-12-26", lastSeen: "2026-12-30", removedOn: null, baseline: true,
};

function setup(over: Partial<SearchStore> = {}, found: Partial<SearchMatches> = {}) {
  const store = {
    searches: vi.fn(async () => [{ id: 5, query: "systems  engineer", companyIds: [2] }]),
    addSearch: vi.fn(async () => true),
    changeSearch: vi.fn(async () => true),
    removeSearch: vi.fn(async () => true),
    visit: vi.fn(async (): Promise<Date | null> => new Date("2026-12-28T03:00:00Z")),
    requests: vi.fn(async () => []),
    addRequest: vi.fn(async () => true),
    ...over,
  } satisfies SearchStore;
  const matching = vi.fn(async () => ({ open: [JOB], events: [], added: 0, ...found }));
  const repo = { companies: async () => [company(1, "Airbnb"), company(2, "Dropbox")], matching } as unknown as JobsRepository;
  return { store, matching, searches: makeSearchUseCases({ store, repo, clock: { now: () => NOW } }) };
}

describe("my searches", () => {
  it("shows each search's open jobs, and what changed in the last 30 days", async () => {
    const { searches, matching, store } = setup(
      {},
      { added: 1, events: [event({ day: "2026-12-29", title: "Systems Engineer" })] },
    );
    const mine = await searches.mySearches(9);
    expect(store.searches).toHaveBeenCalledWith(9);
    expect(matching).toHaveBeenCalledWith({
      words: ["systems", "engineer"],
      companyIds: [2],
      since: "2026-12-01",
      newSince: new Date("2026-12-28T03:00:00Z"),
    });
    expect(mine).toMatchObject({
      today: "2026-12-30",
      lastVisit: "2026-12-27", // the Eastern day
      limit: 3,
      companies: [{ id: 1, name: "Airbnb" }, { id: 2, name: "Dropbox" }],
      searches: [{ id: 5, query: "systems  engineer", companyIds: [2], added: 1 }],
    });
    expect(mine.searches[0].open[0]).toMatchObject({ title: "Systems Engineer", open: { days: 5, atLeast: true } });
    // Only days with something to show: a quiet or unchecked day says nothing about a search.
    expect(mine.searches[0].days.map((d) => [d.type, d.day])).toEqual([["day", "2026-12-29"]]);
  });

  it("calls nothing new on a first visit", async () => {
    const { searches } = setup({ visit: vi.fn(async () => null) }, { added: 0 });
    expect((await searches.mySearches(9)).lastVisit).toBeNull();
  });

  it("saves for the person signed in, and answers with their searches", async () => {
    const { searches, store } = setup();
    const mine = await searches.addSearch(9, { query: "sre", companyIds: [2, 1, 2] });
    expect(store.addSearch).toHaveBeenCalledWith(9, { query: "sre", companyIds: [1, 2] }, 3);
    expect(mine.searches).toHaveLength(1);
  });

  it("refuses a 4th search, and a company that isn't followed", async () => {
    const full = setup({ addSearch: vi.fn(async () => false) });
    await expect(full.searches.addSearch(9, { query: "sre", companyIds: [] })).rejects.toThrow(InvalidInputError);
    const { searches, store } = setup();
    await expect(searches.addSearch(9, { query: "sre", companyIds: [99] })).rejects.toThrow(InvalidInputError);
    await expect(searches.changeSearch(9, 5, { query: "sre", companyIds: [99] })).rejects.toThrow(InvalidInputError);
    expect(store.addSearch).not.toHaveBeenCalled();
    expect(store.changeSearch).not.toHaveBeenCalled();
  });

  it("can't change or remove a search that isn't theirs", async () => {
    const no = vi.fn(async () => false);
    const { searches, store } = setup({ changeSearch: no, removeSearch: no });
    await expect(searches.changeSearch(9, 6, { query: "sre", companyIds: [] })).rejects.toThrow(NotFoundError);
    await expect(searches.removeSearch(9, 6)).rejects.toThrow(NotFoundError);
    expect(store.changeSearch).toHaveBeenCalledWith(9, 6, { query: "sre", companyIds: [] });
    expect(store.removeSearch).toHaveBeenCalledWith(9, 6);
  });
});

describe("company requests", () => {
  const input = { name: "Stripe", careersUrl: "https://stripe.com/jobs", note: null };

  it("are saved for the person signed in", async () => {
    const { searches, store } = setup();
    expect(await searches.requestCompany(9, input)).toEqual({ today: "2026-12-30", limit: 3, requests: [] });
    expect(store.addRequest).toHaveBeenCalledWith(9, input, 3);
    expect(store.requests).toHaveBeenCalledWith(9);
  });

  it("refuse a 4th one waiting, and a company already followed", async () => {
    const full = setup({ addRequest: vi.fn(async () => false) });
    await expect(full.searches.requestCompany(9, input)).rejects.toThrow(InvalidInputError);
    const { searches, store } = setup();
    await expect(searches.requestCompany(9, { ...input, name: "dropbox" })).rejects.toThrow("Dropbox is already followed.");
    expect(store.addRequest).not.toHaveBeenCalled();
  });
});
