// What a signed-in person does: save searches and see what matches, and ask for companies.
// The person always comes from the session, never from what was sent.

import {
  MAX_PENDING_REQUESTS,
  MAX_SEARCHES,
  type CompanyRequest,
  type CompanyRequestInput,
  type SavedSearch,
  type SearchInput,
} from "../domain/accounts";
import { addDays, easternDay } from "../domain/dates";
import { groupChanges, timeOpen, wordsOf, type ChangeDay } from "../domain/jobs";
import type { SearchStore } from "./accountPorts";
import { InvalidInputError, NotFoundError } from "./errors";
import type { CompanyOption, JobRow } from "./jobsUseCases";
import type { Clock, JobsRepository } from "./ports";

/** How far back each search shows what changed, today included. */
const DAYS = 30;

export type SearchResult = SavedSearch & {
  open: JobRow[];
  /** Open jobs that appeared since the last visit. */
  added: number;
  /** The days something happened to a job that matches, newest first. */
  days: Extract<ChangeDay, { type: "day" }>[];
};

export type MySearches = {
  today: string;
  /** The day of the visit before this one; null on the first. */
  lastVisit: string | null;
  limit: number;
  companies: CompanyOption[];
  searches: SearchResult[];
};

export type MyRequests = { today: string; limit: number; requests: CompanyRequest[] };

export function makeSearchUseCases({ store, repo, clock }: { store: SearchStore; repo: JobsRepository; clock: Clock }) {
  async function mySearches(userId: number): Promise<MySearches> {
    const now = clock.now();
    const today = easternDay(now);
    const from = addDays(today, 1 - DAYS);
    const [saved, companies, newSince] = await Promise.all([store.searches(userId), repo.companies(), store.visit(userId, now)]);
    const searches = await Promise.all(
      saved.map(async (search) => {
        const { query, companyIds } = search;
        const { open, events, added } = await repo.matching({ words: wordsOf(query), companyIds, since: from, newSince });
        return {
          ...search,
          open: open.map((job) => ({ ...job, open: timeOpen(job) })),
          added,
          days: groupChanges({ events, baselines: [], runs: [], from, today }).filter((d) => d.type === "day"),
        };
      }),
    );
    return {
      today,
      lastVisit: newSince ? easternDay(newSince) : null,
      limit: MAX_SEARCHES,
      companies: companies.map(({ id, name }) => ({ id, name })),
      searches,
    };
  }

  /** The search with each company once, in order, and all of them followed. */
  async function checked({ query, companyIds }: SearchInput): Promise<SearchInput> {
    const ids = [...new Set(companyIds)].sort((a, b) => a - b);
    if (ids.length > 0) {
      const followed = new Set((await repo.companies()).map((c) => c.id));
      if (ids.some((id) => !followed.has(id))) throw new InvalidInputError("One of those companies isn’t followed here.");
    }
    return { query, companyIds: ids };
  }

  const gone = () => new NotFoundError("That search doesn’t exist any more.");

  async function myRequests(userId: number): Promise<MyRequests> {
    return { today: easternDay(clock.now()), limit: MAX_PENDING_REQUESTS, requests: await store.requests(userId) };
  }

  return {
    mySearches,

    async addSearch(userId: number, input: SearchInput): Promise<MySearches> {
      if (!(await store.addSearch(userId, await checked(input), MAX_SEARCHES))) {
        throw new InvalidInputError(`You can save ${MAX_SEARCHES} searches. Remove one to add another.`);
      }
      return mySearches(userId);
    },

    async changeSearch(userId: number, id: number, input: SearchInput): Promise<MySearches> {
      if (!(await store.changeSearch(userId, id, await checked(input)))) throw gone();
      return mySearches(userId);
    },

    async removeSearch(userId: number, id: number): Promise<MySearches> {
      if (!(await store.removeSearch(userId, id))) throw gone();
      return mySearches(userId);
    },

    myRequests,

    /** Saved for the owner to read. Nothing is fetched from the link. */
    async requestCompany(userId: number, input: CompanyRequestInput): Promise<MyRequests> {
      const wanted = input.name.toLowerCase();
      const followed = (await repo.companies()).find((c) => c.name.toLowerCase() === wanted);
      if (followed) throw new InvalidInputError(`${followed.name} is already followed.`);
      if (!(await store.addRequest(userId, input, MAX_PENDING_REQUESTS))) {
        throw new InvalidInputError(`You have ${MAX_PENDING_REQUESTS} requests waiting. You can ask for more once one is answered.`);
      }
      return myRequests(userId);
    },
  };
}

export type SearchUseCases = ReturnType<typeof makeSearchUseCases>;
