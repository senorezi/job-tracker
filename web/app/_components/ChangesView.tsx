"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import type { Changes } from "@/core/application/jobsUseCases";
import type { ChangeDay, ChangeEntry, EventKind, FieldChange } from "@/core/domain/jobs";
import { count, formatDayHeading, formatRange, formatTimeOpen, statusLine } from "@/lib/format";
import { changesApi, changesHref, jobsHref } from "@/lib/routes";
import { companyIdOf } from "@/lib/search";
import styles from "./jobs.module.css";
import { CompanySelect, JobTitle, Waiting } from "./parts";
import { useJson } from "./useJson";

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

function Day({ day, today }: { day: Extract<ChangeDay, { type: "day" }>; today: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? day.entries : day.entries.slice(0, ROWS_SHOWN);
  const hidden = day.entries.length - shown.length;
  return (
    <section className={styles.day} aria-labelledby={`day-${day.day}`}>
      <h3 id={`day-${day.day}`} className={styles.dayName}>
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

/** /: how the latest check went, then the last 30 days, newest first. */
export default function ChangesView() {
  const router = useRouter();
  const companyId = companyIdOf(useSearchParams().get("company"));
  const { body, error, missing, loading, retry } = useJson<Changes>(changesApi(companyId));
  const show = (id: number | null) => router.replace(changesHref(id), { scroll: false });
  if (!body && missing) return <Waiting what="changes" error={error} retry={() => show(null)} label="Show every company" />;
  if (!body) return <Waiting what="changes" error={error} retry={retry} />;

  const { text, problem } = statusLine(body.status, body.today);
  return (
    <div aria-busy={loading} className={loading ? styles.stale : undefined}>
      <p className={styles.status}>
        {text}
        {problem && (
          <>
            {" · "}
            <span className={styles.warning}>{problem}</span>
          </>
        )}
      </p>
      <div className={styles.filters}>
        <CompanySelect
          companies={body.companies}
          value={companyId}
          onChange={show}
        />
      </div>
      <section className={styles.card} aria-labelledby="changes-heading">
        <h2 id="changes-heading" className={styles.cardTitle}>
          Last 30 days
        </h2>
        {body.days.length === 0 && (
          <p className={styles.empty}>Nothing yet. Changes show up here after the first morning check.</p>
        )}
        <div className={styles.days}>
          {body.days.map((day) =>
            day.type === "day" ? (
              <Day key={day.day} day={day} today={body.today} />
            ) : (
              <p key={day.from} className={`${styles.day} ${styles.quiet}`}>
                <span>{formatRange(day.from, day.to, body.today)}</span>
                <span>{day.type === "quiet" ? "No changes" : "Not checked"}</span>
              </p>
            ),
          )}
        </div>
      </section>
    </div>
  );
}
