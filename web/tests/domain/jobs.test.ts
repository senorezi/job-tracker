import { describe, expect, it } from "vitest";
import { groupChanges, httpsOnly, timeOpen, type JobEvent, type Run } from "@/core/domain/jobs";
import { event, run } from "../support/build";

const DAY = { from: "2026-12-20", today: "2026-12-30" };
const done = (day: string, over: Partial<Run> = {}) => run({ day, ...over });

describe("timeOpen", () => {
  it("counts the days a job was listed, the first and the last included", () => {
    expect(timeOpen({ firstSeen: "2026-12-27", lastSeen: "2026-12-27", removedOn: null, baseline: false })).toEqual({
      days: 1,
      atLeast: false,
    });
    expect(timeOpen({ firstSeen: "2026-12-27", lastSeen: "2026-12-30", removedOn: null, baseline: false }).days).toBe(4);
  });

  it("stops the day before a job was found gone", () => {
    expect(
      timeOpen({ firstSeen: "2026-12-27", lastSeen: "2026-12-30", removedOn: "2026-12-31", baseline: false }).days,
    ).toBe(4);
  });

  it("is a minimum for a job already open on the first day", () => {
    expect(timeOpen({ firstSeen: "2026-12-26", lastSeen: "2026-12-30", removedOn: null, baseline: true })).toEqual({
      days: 5,
      atLeast: true,
    });
  });
});

describe("httpsOnly", () => {
  it("keeps https links and drops anything else a careers site could list", () => {
    expect(httpsOnly("https://careers.example.com/1")).toBe("https://careers.example.com/1");
    for (const bad of ["javascript:alert(1)", "http://example.com", "//example.com", "", "not a url"]) {
      expect(httpsOnly(bad)).toBeNull();
    }
  });
});

describe("groupChanges", () => {
  const group = (events: JobEvent[], runs: Run[], over = {}) =>
    groupChanges({ events, baselines: [], runs, ...DAY, ...over });

  it("puts each change under its day, newest first", () => {
    const days = group(
      [event({ day: "2026-12-28", title: "Older" }), event({ day: "2026-12-29", title: "Newer" })],
      [done("2026-12-28"), done("2026-12-29")],
    );
    expect(days.map((d) => (d.type === "day" ? [d.day, d.entries.map((e) => e.title)] : d.type))).toEqual([
      ["2026-12-29", ["Newer"]],
      ["2026-12-28", ["Older"]],
    ]);
  });

  it("orders a day's rows: added, reopened, changed, removed, then company and title", () => {
    const day = "2026-12-29";
    const [only] = group(
      [
        event({ day, kind: "removed", title: "A" }),
        event({ day, kind: "changed", title: "B", details: { title: ["Old", "B"] } }),
        event({ day, kind: "reopened", title: "C" }),
        event({ day, kind: "added", title: "Z" }),
        event({ day, kind: "added", title: "D", company: "Dropbox" }),
        event({ day, kind: "added", title: "E" }),
      ],
      [done(day)],
    );
    expect(only.type === "day" && only.entries.map((e) => e.title)).toEqual(["E", "Z", "D", "C", "B", "A"]);
  });

  it("says how long a removed job was open, and only that one", () => {
    const day = "2026-12-29";
    const [only] = group(
      [
        event({ day, kind: "removed", firstSeen: "2026-12-26", openedAtBaseline: true }),
        event({ day, kind: "added", firstSeen: day }),
      ],
      [done(day)],
    );
    expect(only.type === "day" && only.entries.map((e) => e.open)).toEqual([null, { days: 3, atLeast: true }]);
  });

  it("lists what changed, and leaves out a change of link alone", () => {
    const day = "2026-12-29";
    const [first, second] = group(
      [
        event({
          day,
          kind: "changed",
          title: "New title",
          details: { title: ["Old title", "New title"], location: [null, "Paris"], url: ["https://a", "https://b"] },
        }),
        event({ day: "2026-12-28", kind: "changed", details: { url: ["https://a", "https://b"] } }),
      ],
      [done(day), done("2026-12-28")],
    );
    expect(first.type === "day" && first.entries[0].changes).toEqual([
      { field: "title", before: "Old title", after: "New title" },
      { field: "location", before: null, after: "Paris" },
    ]);
    expect(second).toEqual({ type: "quiet", from: "2026-12-28", to: "2026-12-28" });
  });

  it("collapses checked days without changes into one line", () => {
    const days = group(
      [event({ day: "2026-12-26" })],
      ["2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30"].map((d) => done(d)),
    );
    expect(days).toHaveLength(2);
    expect(days[0]).toEqual({ type: "quiet", from: "2026-12-27", to: "2026-12-30" });
  });

  it("doesn't call a day without a check a day without changes", () => {
    const days = group([], [done("2026-12-26"), done("2026-12-29")]);
    expect(days).toEqual([
      { type: "quiet", from: "2026-12-29", to: "2026-12-29" },
      { type: "unchecked", from: "2026-12-27", to: "2026-12-28" },
      { type: "quiet", from: "2026-12-26", to: "2026-12-26" },
    ]);
  });

  it("names a company whose run failed, even on a day without changes", () => {
    const days = group([], [done("2026-12-29"), done("2026-12-29", { company: "Dropbox", state: "dead", stage: "extract" })]);
    expect(days).toEqual([{ type: "day", day: "2026-12-29", started: [], entries: [], missed: ["Dropbox"] }]);
  });

  it("leaves today out until its run has finished", () => {
    const waiting = done("2026-12-30", { state: "running", stage: "extract" });
    expect(group([], [done("2026-12-29"), waiting])).toEqual([{ type: "quiet", from: "2026-12-29", to: "2026-12-29" }]);
    expect(group([], [done("2026-12-29")])).toEqual([{ type: "quiet", from: "2026-12-29", to: "2026-12-29" }]);
  });

  it("shows the first day a company was followed as a start, not as new jobs", () => {
    const days = groupChanges({
      events: [],
      baselines: [{ day: "2026-12-26", companyId: 1, company: "Airbnb", jobs: 194 }],
      runs: [done("2026-12-26")],
      ...DAY,
      today: "2026-12-26",
    });
    expect(days).toEqual([
      {
        type: "day",
        day: "2026-12-26",
        started: [{ companyId: 1, company: "Airbnb", jobs: 194 }],
        entries: [],
        missed: [],
      },
    ]);
  });

  it("dates a run by the Eastern day it finished", () => {
    // 11:58 PM Eastern on Dec 28 is already Dec 29 in UTC.
    const late = run({ createdAt: "2026-12-29T04:57:00Z", finishedAt: "2026-12-29T04:58:00Z" });
    expect(group([], [late], { today: "2026-12-29" })).toEqual([{ type: "quiet", from: "2026-12-28", to: "2026-12-28" }]);
  });

  it("is empty before the first run", () => {
    expect(group([], [])).toEqual([]);
  });
});
