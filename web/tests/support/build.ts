// Runs and events for tests, with sensible defaults: a run is Airbnb's and loaded.
import type { JobEvent, Run } from "@/core/domain/jobs";

let nextId = 1;

export function run({ day = "2026-12-26", ...over }: Partial<Run> & { day?: string } = {}): Run {
  const state = over.state ?? "done";
  return {
    id: nextId++,
    companyId: 1,
    company: "Airbnb",
    createdAt: `${day}T12:30:00Z`,
    finishedAt: state === "done" ? `${day}T12:31:00Z` : null,
    stage: "done",
    state,
    attempts: 0,
    lastError: null,
    stageTimes: {},
    stats: {},
    ...over,
  };
}

export function event(over: Partial<JobEvent> = {}): JobEvent {
  const day = over.day ?? "2026-12-26";
  return {
    id: nextId++,
    day,
    kind: "added",
    companyId: 1,
    company: "Airbnb",
    title: "Systems Engineer",
    location: "United States",
    url: "https://careers.airbnb.com/positions/1/",
    firstSeen: day,
    openedAtBaseline: false,
    details: null,
    ...over,
  };
}
