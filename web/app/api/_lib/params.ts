// Query strings for the API routes. (Folders starting with "_" aren't routes.)
import { z } from "zod";
import { MAX_QUERY, MIN_QUERY } from "@/lib/search";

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
