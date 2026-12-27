// How days, times, durations and the status line are written on the site.

import { EASTERN } from "@/core/domain/dates";
import type { CompanyRequest } from "@/core/domain/accounts";
import type { TimeOpen } from "@/core/domain/jobs";
import type { CheckStatus } from "@/core/domain/runs";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Dec 26", with the year only when it isn't today's. */
export function formatDay(day: string, today: string): string {
  const [year, month, date] = day.split("-").map(Number);
  return `${MONTHS[month - 1]} ${date}${day.slice(0, 4) === today.slice(0, 4) ? "" : `, ${year}`}`;
}

/** "Saturday, Dec 26". */
export function formatDayHeading(day: string, today: string): string {
  return `${WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]}, ${formatDay(day, today)}`;
}

/** "Dec 23", "Dec 23–24", "Nov 29 – Dec 2". */
export function formatRange(from: string, to: string, today: string): string {
  if (from === to) return formatDay(from, today);
  if (from.slice(0, 7) !== to.slice(0, 7)) return `${formatDay(from, today)} – ${formatDay(to, today)}`;
  return formatDay(from, today).replace(/^(\w+ \d+)/, `$1–${Number(to.slice(8))}`);
}

const clock = new Intl.DateTimeFormat("en-US", { timeZone: EASTERN, hour: "numeric", minute: "2-digit" });

/** "7:31 AM", Eastern. */
export function formatTime(moment: string): string {
  return clock.format(new Date(moment)).replace(/\s/g, " "); // some versions put a narrow space before AM
}

/** "62 ms", "46 s", "1 min 12 s". */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  const rest = seconds % 60;
  return `${Math.floor(seconds / 60)} min${rest > 0 ? ` ${rest} s` : ""}`;
}

/** "1 job", "1,240 jobs". */
export function count(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

/** "12 days", or "12+ days" for a job that was open before its company was followed. */
export function formatTimeOpen({ days, atLeast }: TimeOpen): string {
  return atLeast ? `${days}+ days` : count(days, "day");
}

const names = new Intl.ListFormat("en-US", { type: "conjunction" });

/** "3 new since your last visit on Dec 27", or null when nothing is. */
export function newSinceVisit(added: number, lastVisit: string | null, today: string): string | null {
  if (added === 0 || !lastVisit) return null;
  return `${added.toLocaleString("en-US")} new since your last visit ${lastVisit === today ? "today" : `on ${formatDay(lastVisit, today)}`}`;
}

/** What came of a company request. */
export function requestStatus({ status, followingSince }: Pick<CompanyRequest, "status" | "followingSince">, today: string): string {
  if (status === "pending") return "Waiting for an answer";
  if (status === "declined") return "Declined";
  return followingSince ? `Followed since ${formatDay(followingSince, today)}` : "Accepted, waiting for its first check";
}

/** How the latest check went. `problem` is what a reader should notice. */
export function statusLine(status: CheckStatus | null, today: string): { text: string; problem: string | null } {
  if (!status) return { text: "The first check hasn’t run yet", problem: null };
  const { day, checkedAt, failed, waiting } = status;
  const companies = count(status.companies, "company", "companies");
  const problem = failed.length > 0 ? `${names.format(failed)} couldn’t be checked` : null;
  if (!checkedAt) {
    if (waiting.length > 0) return { text: `Checking ${companies} now`, problem };
    return { text: day === today ? "Today’s check failed" : `The check on ${formatDay(day, today)} failed`, problem };
  }
  const when = day === today ? "Checked today" : `Last checked ${formatDay(day, today)}`;
  const rest = waiting.length > 0 ? ` · still checking ${names.format(waiting)}` : problem ? "" : " · no failures";
  return { text: `${when} at ${formatTime(checkedAt)} Eastern · ${companies}${rest}`, problem };
}
