import { describe, expect, it } from "vitest";
import type { CheckStatus } from "@/core/domain/runs";
import {
  count,
  formatDay,
  formatDayHeading,
  formatDuration,
  formatRange,
  formatTime,
  formatTimeOpen,
  newSinceVisit,
  requestStatus,
  statusLine,
} from "@/lib/format";

const TODAY = "2027-01-03";

describe("days", () => {
  it("name the year only when it isn't this one", () => {
    expect(formatDay("2027-01-02", TODAY)).toBe("Jan 2");
    expect(formatDay("2026-12-26", TODAY)).toBe("Dec 26, 2026");
    expect(formatDayHeading("2027-01-02", TODAY)).toBe("Saturday, Jan 2");
  });

  it("join into a range", () => {
    expect(formatRange("2027-01-02", "2027-01-02", TODAY)).toBe("Jan 2");
    expect(formatRange("2026-12-23", "2026-12-24", "2026-12-30")).toBe("Dec 23–24");
    expect(formatRange("2026-11-29", "2026-12-02", "2026-12-30")).toBe("Nov 29 – Dec 2");
    expect(formatRange("2026-12-30", "2027-01-02", TODAY)).toBe("Dec 30, 2026 – Jan 2");
  });
});

describe("formatTime", () => {
  it("is Eastern", () => {
    expect(formatTime("2026-12-26T12:31:05Z")).toBe("7:31 AM");
    expect(formatTime("2026-07-01T23:05:00Z")).toBe("7:05 PM");
  });
});

describe("formatDuration", () => {
  it.each([
    [0, "0 ms"],
    [62, "62 ms"],
    [999, "999 ms"],
    [1000, "1 s"],
    [46114, "46 s"],
    [59700, "1 min"],
    [72000, "1 min 12 s"],
    [3_660_000, "61 min"],
  ])("%d ms is %s", (ms, text) => {
    expect(formatDuration(ms)).toBe(text);
  });
});

describe("count and formatTimeOpen", () => {
  it("agree in number", () => {
    expect(count(1, "job")).toBe("1 job");
    expect(count(1240, "job")).toBe("1,240 jobs");
    expect(count(2, "company", "companies")).toBe("2 companies");
    expect(formatTimeOpen({ days: 1, atLeast: false })).toBe("1 day");
    expect(formatTimeOpen({ days: 1, atLeast: true })).toBe("1+ days");
    expect(formatTimeOpen({ days: 12, atLeast: false })).toBe("12 days");
  });
});

describe("statusLine", () => {
  const status: CheckStatus = {
    day: TODAY,
    checkedAt: "2027-01-03T12:31:05Z",
    companies: 2,
    loaded: 2,
    failed: [],
    waiting: [],
  };

  it("says when, how many, and that nothing failed", () => {
    expect(statusLine(status, TODAY)).toEqual({
      text: "Checked today at 7:31 AM Eastern · 2 companies · no failures",
      problem: null,
    });
  });

  it("says when the last check wasn't today", () => {
    expect(statusLine({ ...status, day: "2027-01-02", checkedAt: "2027-01-02T12:31:05Z", companies: 1 }, TODAY).text).toBe(
      "Last checked Jan 2 at 7:31 AM Eastern · 1 company · no failures",
    );
  });

  it("names what couldn't be checked", () => {
    expect(statusLine({ ...status, loaded: 1, failed: ["Dropbox"] }, TODAY)).toEqual({
      text: "Checked today at 7:31 AM Eastern · 2 companies",
      problem: "Dropbox couldn’t be checked",
    });
    const all = { ...status, checkedAt: null, loaded: 0, failed: ["Airbnb", "Dropbox"] };
    expect(statusLine(all, TODAY)).toEqual({ text: "Today’s check failed", problem: "Airbnb and Dropbox couldn’t be checked" });
    expect(statusLine({ ...all, day: "2027-01-02" }, TODAY).text).toBe("The check on Jan 2 failed");
  });

  it("says when a check is still going, or has never run", () => {
    expect(statusLine({ ...status, checkedAt: null, loaded: 0, waiting: ["Airbnb", "Dropbox"] }, TODAY).text).toBe(
      "Checking 2 companies now",
    );
    expect(statusLine({ ...status, loaded: 1, waiting: ["Dropbox"] }, TODAY).text).toBe(
      "Checked today at 7:31 AM Eastern · 2 companies · still checking Dropbox",
    );
    expect(statusLine(null, TODAY).text).toBe("The first check hasn’t run yet");
  });
});

describe("newSinceVisit", () => {
  it("names the visit it counts from, and says nothing when there's nothing new", () => {
    expect(newSinceVisit(3, "2026-12-27", "2026-12-30")).toBe("3 new since your last visit on Dec 27");
    expect(newSinceVisit(1, "2026-12-30", "2026-12-30")).toBe("1 new since your last visit today");
    expect(newSinceVisit(0, "2026-12-27", "2026-12-30")).toBeNull();
    expect(newSinceVisit(0, null, "2026-12-30")).toBeNull();
  });
});

describe("requestStatus", () => {
  it("says what came of a request", () => {
    const say = (status: "pending" | "accepted" | "declined", followingSince: string | null = null) =>
      requestStatus({ status, followingSince }, "2026-12-30");
    expect(say("pending")).toBe("Waiting for an answer");
    expect(say("declined")).toBe("Declined");
    expect(say("accepted")).toBe("Accepted, waiting for its first check");
    expect(say("accepted", "2026-12-29")).toBe("Followed since Dec 29");
  });
});
