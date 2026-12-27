// The four steps of the pipeline row, in words.

import type { DaySummary } from "@/core/domain/runs";
import { count, formatDuration, formatTime } from "./format";

export type Step = { name: string; value: string; note: string; failed: boolean };

/** What Load found: "2 added, 1 removed", "194 jobs to start from", "no changes". */
export function loadFound({ added, removed, started }: { added: number; removed: number; started: number }): string {
  const found = [
    started > 0 && `${count(started, "job")} to start from`,
    added > 0 && `${added.toLocaleString("en-US")} added`,
    removed > 0 && `${removed.toLocaleString("en-US")} removed`,
  ].filter(Boolean);
  return found.length > 0 ? found.join(", ") : "no changes";
}

/** Schedule, Fetch, Parse and Load for the latest day, each with its time and what it handled. */
export function pipelineSteps({ startedAt, runs, stages }: DaySummary): Step[] {
  const step = (name: string, stage: DaySummary["stages"][keyof DaySummary["stages"]], handled: string): Step => {
    const { finished, failed, ms } = stage;
    if (failed > 0) {
      const which = runs === 1 ? "Failed" : `${failed} of ${runs} failed`;
      return { name, value: which, note: finished > 0 ? handled : "nothing to hand on", failed: true };
    }
    if (ms === null) return { name, value: "—", note: "not reached", failed: false };
    return { name, value: formatDuration(ms), note: handled, failed: false };
  };
  return [
    { name: "Schedule", value: formatTime(startedAt), note: `${count(runs, "run")} added`, failed: false },
    step("Fetch", stages.extract, count(stages.extract.pages, "page")),
    step("Parse", stages.transform, count(stages.transform.jobs, "job")),
    step("Load", stages.load, loadFound(stages.load)),
  ];
}
