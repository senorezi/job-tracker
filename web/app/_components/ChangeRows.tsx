"use client";

import Link from "next/link";
import { useState } from "react";
import type { ChangeDay, ChangeEntry, EventKind, FieldChange } from "@/core/domain/jobs";
import { count, formatDayHeading, formatTimeOpen } from "@/lib/format";
import { jobsHref } from "@/lib/routes";
import styles from "./jobs.module.css";
import { JobTitle } from "./parts";

const TAG: Record<EventKind, string> = {
  added: "Added",
  reopened: "Reopened",
  changed: "Changed",
  removed: "Removed",
};

/** A day with more rows than this shows them on request: a site can reword its whole list at once. */
const ROWS_SHOWN = 20;

const FIELD: Record<string, string> = { title: "Title", team: "Team", workplace: "Workplace", location: "Location" };

const wording = ({ field, before }: FieldChange) =>
  before ? `${FIELD[field]} was “${before}”` : `${FIELD[field]} wasn’t given before`;

function Entry({ entry }: { entry: ChangeEntry }) {
  const removed = entry.kind === "removed";
  return (
    <li className={styles.entry} data-kind={entry.kind}>
      <span className={styles.tag}>{TAG[entry.kind]}</span>
      <span className={styles.entryTitle}>
        {/* A removed job's posting is gone, so there's nothing to link to. */}
        <JobTitle title={entry.title} url={removed ? null : entry.url} />
        {entry.changes.map((change) => (
          <span key={change.field} className={styles.entryNote}>
            {wording(change)}
          </span>
        ))}
      </span>
      <span className={styles.entryWhere}>
        {entry.company}
        {entry.location && ` · ${entry.location}`}
        {entry.open && <span className={styles.entryOpen}>Open {formatTimeOpen(entry.open)}</span>}
      </span>
    </li>
  );
}

/**
 * One day in the ledger's margin, and what happened beside it. `list` keeps the headings'
 * ids apart when a page has several lists.
 */
export function Day({ day, today, list = "changes" }: { day: Extract<ChangeDay, { type: "day" }>; today: string; list?: string }) {
  const headingId = `${list}-${day.day}`;
  const [all, setAll] = useState(false);
  const shown = all ? day.entries : day.entries.slice(0, ROWS_SHOWN);
  const hidden = day.entries.length - shown.length;
  return (
    <section className={styles.day} aria-labelledby={headingId}>
      <h3 id={headingId} className={styles.dayName}>
        {formatDayHeading(day.day, today)}
      </h3>
      <div>
        {day.started.map((s) => (
          <p key={s.companyId} className={styles.dayLine}>
            Started following {s.company}:{" "}
            <Link href={jobsHref({ companyId: s.companyId })} className={styles.textLink}>
              {count(s.jobs, "open job")}
            </Link>
          </p>
        ))}
        {shown.length > 0 && (
          <ul className={styles.entries}>
            {shown.map((entry) => (
              <Entry key={entry.id} entry={entry} />
            ))}
          </ul>
        )}
        {hidden > 0 && (
          <button type="button" className={`${styles.button} ${styles.more}`} onClick={() => setAll(true)}>
            Show {hidden.toLocaleString("en-US")} more
          </button>
        )}
        {day.missed.map((company) => (
          <p key={company} className={`${styles.dayLine} ${styles.warning}`}>
            {company} couldn&rsquo;t be checked
          </p>
        ))}
      </div>
    </section>
  );
}
