// Sorting the Jobs table.

import type { JobRow } from "@/core/application/jobsUseCases";

export type JobSortKey = "title" | "company" | "team" | "location" | "firstSeen" | "removedOn" | "open";
export type SortDirection = "ascending" | "descending";

/** Which way a column sorts first: words from A, days and counts from the latest or longest. */
export function firstDirection(key: JobSortKey): SortDirection {
  return key === "firstSeen" || key === "removedOn" || key === "open" ? "descending" : "ascending";
}

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

function valueOf(row: JobRow, key: JobSortKey): string | number | null {
  return key === "open" ? row.open.days + (row.open.atLeast ? 0.5 : 0) : row[key];
}

/** A sorted copy. Missing values go last whichever the direction; ties go by title. */
export function sortJobs(rows: readonly JobRow[], key: JobSortKey, direction: SortDirection): JobRow[] {
  const sign = direction === "ascending" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = valueOf(a, key);
    const y = valueOf(b, key);
    const byTitle = collator.compare(a.title, b.title) || a.id - b.id;
    if (x === null || y === null) return x === y ? byTitle : x === null ? 1 : -1;
    const order = typeof x === "number" && typeof y === "number" ? x - y : collator.compare(String(x), String(y));
    return order * sign || byTitle;
  });
}
