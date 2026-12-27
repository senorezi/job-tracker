// Days as YYYY-MM-DD strings. The Job Tracker's days are Eastern, as in the pipeline
// (pipeline/src/jobtracker/domain/days.py): a job "added on Dec 25" means Dec 25 in New York.

export const EASTERN = "America/New_York";

// en-CA formats dates as YYYY-MM-DD.
const dayInNewYork = new Intl.DateTimeFormat("en-CA", {
  timeZone: EASTERN,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The Eastern day of a moment (a Date, or an ISO string with its time zone). */
export function easternDay(moment: Date | string): string {
  return dayInNewYork.format(new Date(moment));
}

/** A day some days later (or earlier, with a negative count). */
export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Days from one day to a later one: 1 from today to tomorrow. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
