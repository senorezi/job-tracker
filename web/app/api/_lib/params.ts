// Query strings and bodies for the API routes. (Folders starting with "_" aren't routes.)
import { z } from "zod";
import { MAX_CAREERS_URL, MAX_COMPANY_NAME, MAX_NOTE, MAX_QUERY, MIN_QUERY } from "@/lib/search";

/** URLSearchParams -> a plain object; a parameter given twice keeps its first value. */
export function paramsOf(searchParams: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of searchParams) if (!(key in out)) out[key] = value;
  return out;
}

const company = z
  .string()
  .regex(/^[1-9]\d{0,8}$/, "company must be a company's number.")
  .transform(Number)
  .nullable()
  .default(null);

export const ChangesQuery = z.object({ company });

export const JobsQuery = z.object({
  company,
  // Postgres can't hold a NUL character in text.
  q: z
    .string()
    .trim()
    .refine((q) => q === "" || (q.length >= MIN_QUERY && q.length <= MAX_QUERY), {
      error: `q must be ${MIN_QUERY} to ${MAX_QUERY} characters.`,
    })
    .refine((q) => !q.includes("\0"), { error: "q has a character that can't be searched for." })
    .default(""),
  removed: z
    .enum(["0", "1"], "removed must be 0 or 1.")
    .default("0")
    .transform((v) => v === "1"),
});

export const SearchId = z.object({
  id: z.string("id is missing.").regex(/^[1-9]\d{0,8}$/, "id must be a search's number.").transform(Number),
});

/** Text on one line: trimmed, and runs of spaces made one. Postgres can't hold a NUL character. */
const line = (what: string, min: number, max: number) =>
  z
    .string(`${what} is missing.`)
    .transform((text) => text.trim().replace(/\s+/g, " "))
    .refine((text) => text.length >= min && text.length <= max, { error: `${what} must be ${min} to ${max} characters.` })
    .refine((text) => !text.includes("\0"), { error: `${what} has a character that can’t be used.` });

export const SearchBody = z.object(
  {
    query: line("The search", MIN_QUERY, MAX_QUERY),
    companyIds: z.array(z.int().positive().max(999_999_999), "Companies must be a list of numbers.").max(100, "Too many companies."),
  },
  "Send a search.",
);

export const RequestBody = z.object(
  {
    name: line("The company’s name", 1, MAX_COMPANY_NAME),
    // Only ever a link for a person to open: https, and no name or password hidden in it.
    careersUrl: line("The careers link", 1, MAX_CAREERS_URL).refine(
      (text) => {
        const url = URL.canParse(text) ? new URL(text) : null;
        return url?.protocol === "https:" && url.hostname.includes(".") && !url.username && !url.password;
      },
      { error: "The careers link must be a full address that starts with https://." },
    ),
    note: line("The note", 0, MAX_NOTE).transform((text) => text || null).nullable().default(null),
  },
  "Send a company’s name and careers link.",
);
