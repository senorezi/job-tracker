import { describe, expect, it } from "vitest";
import { latestDay } from "@/core/domain/runs";
import { loadFound, pipelineSteps } from "@/lib/pipelineRow";
import { run } from "../support/build";

const took = (ms: number) => ({
  started: "2026-12-26T12:30:00.000Z",
  finished: new Date(Date.parse("2026-12-26T12:30:00.000Z") + ms).toISOString(),
  attempts: 1,
});

describe("pipelineSteps", () => {
  it("gives each stage its time and what it handled", () => {
    const steps = pipelineSteps(
      latestDay([
        run({
          stageTimes: { extract: took(46114), transform: took(62), load: took(60) },
          stats: { pages: 20, parsed: 194, added: 194, removed: 0, baseline: true },
        }),
      ])!,
    );
    expect(steps.map((s) => [s.name, s.value, s.note])).toEqual([
      ["Schedule", "7:30 AM", "1 run added"],
      ["Fetch", "46 s", "20 pages"],
      ["Parse", "62 ms", "194 jobs"],
      ["Load", "60 ms", "194 jobs to start from"],
    ]);
  });

  it("says where it stopped", () => {
    const steps = pipelineSteps(
      latestDay([run({ stage: "transform", state: "dead", stageTimes: { extract: took(40000) }, stats: { pages: 20 } })])!,
    );
    expect(steps.map((s) => [s.value, s.failed])).toEqual([
      ["7:30 AM", false],
      ["40 s", false],
      ["Failed", true],
      ["—", false],
    ]);
    expect(steps[3].note).toBe("not reached");
  });

  it("counts failures when there are several companies", () => {
    const steps = pipelineSteps(
      latestDay([
        run({ stageTimes: { extract: took(1000) }, stats: { pages: 1 } }),
        run({ company: "Dropbox", stage: "extract", state: "dead" }),
      ])!,
    );
    expect(steps[1]).toEqual({ name: "Fetch", value: "1 of 2 failed", note: "1 page", failed: true });
  });
});

describe("loadFound", () => {
  it("names only what there was", () => {
    expect(loadFound({ added: 2, removed: 1, started: 0 })).toBe("2 added, 1 removed");
    expect(loadFound({ added: 0, removed: 0, started: 0 })).toBe("no changes");
    expect(loadFound({ added: 3, removed: 0, started: 82 })).toBe("82 jobs to start from, 3 added");
  });
});
