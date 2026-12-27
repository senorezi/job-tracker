import { describe, expect, it } from "vitest";
import type { JobRow } from "@/core/application/jobsUseCases";
import { firstDirection, sortJobs } from "@/lib/jobsTable";

const row = (title: string, over: Partial<JobRow> = {}): JobRow => ({
  id: 1,
  companyId: 1,
  company: "Airbnb",
  title,
  team: null,
  location: null,
  url: null,
  firstSeen: "2026-12-26",
  lastSeen: "2026-12-26",
  removedOn: null,
  baseline: false,
  open: { days: 1, atLeast: false },
  ...over,
});
const titles = (rows: JobRow[]) => rows.map((r) => r.title);

describe("sortJobs", () => {
  it("sorts by text without minding case, and by day", () => {
    const rows = [row("beta", { firstSeen: "2026-12-28" }), row("Alpha"), row("Gamma", { firstSeen: "2026-12-27" })];
    expect(titles(sortJobs(rows, "title", "ascending"))).toEqual(["Alpha", "beta", "Gamma"]);
    expect(titles(sortJobs(rows, "firstSeen", "descending"))).toEqual(["beta", "Gamma", "Alpha"]);
    expect(titles(rows)).toEqual(["beta", "Alpha", "Gamma"]); // left as it was
  });

  it("puts a missing value last either way, and breaks ties by title", () => {
    const rows = [row("C"), row("B", { team: "Sales" }), row("A", { team: "Engineering" }), row("D")];
    expect(titles(sortJobs(rows, "team", "ascending"))).toEqual(["A", "B", "C", "D"]);
    expect(titles(sortJobs(rows, "team", "descending"))).toEqual(["B", "A", "C", "D"]);
  });

  it("counts 5+ days as longer than 5", () => {
    const rows = [row("five", { open: { days: 5, atLeast: false } }), row("more", { open: { days: 5, atLeast: true } })];
    expect(titles(sortJobs(rows, "open", "descending"))).toEqual(["more", "five"]);
  });
});

describe("firstDirection", () => {
  it("starts words at A, and days at the latest", () => {
    expect(firstDirection("company")).toBe("ascending");
    expect(firstDirection("firstSeen")).toBe("descending");
    expect(firstDirection("open")).toBe("descending");
  });
});
