import { describe, expect, it } from "vitest";
import { addDays, daysBetween, easternDay } from "@/core/domain/dates";

describe("easternDay", () => {
  it("is the day in New York, whatever UTC says", () => {
    expect(easternDay("2026-12-26T12:31:00Z")).toBe("2026-12-26");
    expect(easternDay("2026-12-27T04:59:59Z")).toBe("2026-12-26");
    expect(easternDay("2026-12-27T05:00:00Z")).toBe("2026-12-27");
    expect(easternDay(new Date("2026-07-02T03:30:00Z"))).toBe("2026-07-01");
  });
});

describe("addDays and daysBetween", () => {
  it("cross months, years and clock changes", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-08", 1)).toBe("2026-03-09");
    expect(daysBetween("2026-12-26", "2027-01-02")).toBe(7);
    expect(daysBetween("2026-10-31", "2026-11-02")).toBe(2);
  });
});
