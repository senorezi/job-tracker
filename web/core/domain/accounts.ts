// The people who sign in, what they save and what they ask for. Pure: no database, no clock.

/** The owner is the one person who will review company requests. */
export type Role = "user" | "owner";

export type User = {
  id: number;
  email: string;
  /** The first name, if Google gave one. */
  name: string | null;
  role: Role;
};

/** What to look for in job titles, and where: no companies means every one, also those followed later. */
export type SearchInput = { query: string; companyIds: number[] };
export type SavedSearch = SearchInput & { id: number };

export type CompanyRequestInput = { name: string; careersUrl: string; note: string | null };
export type RequestStatus = "pending" | "accepted" | "declined";
export type CompanyRequest = CompanyRequestInput & {
  id: number;
  status: RequestStatus;
  askedOn: string;
  /** Accepted ones: the first day the company's jobs were recorded; null until then. */
  followingSince: string | null;
};

export const MAX_SEARCHES = 3;
/** Requests waiting for an answer; decided ones don't count. */
export const MAX_PENDING_REQUESTS = 3;
