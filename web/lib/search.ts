// The site's forms and the API agree on what a search and a company request may be.

export const MIN_QUERY = 2;
export const MAX_QUERY = 100;

/** The search as it's sent: trimmed, and nothing while it's too short to mean much. */
export function searchable(typed: string): string {
  const query = typed.trim().slice(0, MAX_QUERY).trim();
  return query.length >= MIN_QUERY ? query : "";
}

/** A company id from an address, or null if it isn't one. */
export function companyIdOf(value: string | null): number | null {
  return value && /^[1-9]\d{0,8}$/.test(value) ? Number(value) : null;
}

export const MAX_COMPANY_NAME = 100;
export const MAX_CAREERS_URL = 500;
export const MAX_NOTE = 500;
