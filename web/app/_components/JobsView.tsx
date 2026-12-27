"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { JobList, JobRow } from "@/core/application/jobsUseCases";
import { count, formatDay, formatTimeOpen } from "@/lib/format";
import { firstDirection, sortJobs, type JobSortKey, type SortDirection } from "@/lib/jobsTable";
import { jobsApi, jobsHref, searchesHref, type JobsView as View } from "@/lib/routes";
import { companyIdOf, MAX_QUERY, searchable } from "@/lib/search";
import { useAccount } from "./AccountProvider";
import styles from "./jobs.module.css";
import { CompanySelect, JobTitle, Waiting } from "./parts";
import { useJson } from "./useJson";

type Column = { key: JobSortKey; label: string; numeric?: boolean };

const WORDS: Column[] = [
  { key: "title", label: "Title" },
  { key: "company", label: "Company" },
  { key: "team", label: "Team" },
  { key: "location", label: "Location" },
];
const OPEN_COLUMNS: Column[] = [
  ...WORDS,
  { key: "firstSeen", label: "First seen", numeric: true },
  { key: "open", label: "Days open", numeric: true },
];
const REMOVED_COLUMNS: Column[] = [
  ...WORDS,
  { key: "firstSeen", label: "First seen", numeric: true },
  { key: "removedOn", label: "Removed", numeric: true },
  { key: "open", label: "Days open", numeric: true },
];

/** Rows drawn before "Show all": plenty to read, and quick to draw on a phone. */
const ROWS_SHOWN = 200;

/** How long typing has to pause before the search is sent. */
const TYPING_PAUSE_MS = 250;

/** A small drawn triangle for the sorted column; an empty slot of the same size for the others. */
function SortMark({ direction }: { direction: SortDirection | null }) {
  return (
    <svg className={styles.sortMark} width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
      {direction && <path d={direction === "ascending" ? "M4 1.5 7 6.5H1Z" : "M4 6.5 1 1.5h6Z"} fill="currentColor" />}
    </svg>
  );
}

function Cell({ job, column, today }: { job: JobRow; column: JobSortKey; today: string }) {
  if (column === "open") {
    const days = `${job.open.days}${job.open.atLeast ? "+" : ""}`;
    return <span title={formatTimeOpen(job.open)}>{days}</span>;
  }
  if (column === "firstSeen") return <>{formatDay(job.firstSeen, today)}</>;
  if (column === "removedOn") return <>{job.removedOn ? formatDay(job.removedOn, today) : "—"}</>;
  return <>{job[column] ?? "—"}</>;
}

function JobsTable({ list }: { list: JobList }) {
  const { removed } = list;
  const columns = removed ? REMOVED_COLUMNS : OPEN_COLUMNS;
  const [sort, setSort] = useState<{ key: JobSortKey; direction: SortDirection }>(() => ({
    key: removed ? "removedOn" : "firstSeen",
    direction: "descending",
  }));
  const [all, setAll] = useState(false);
  const sorted = useMemo(() => sortJobs(list.jobs, sort.key, sort.direction), [list, sort]);
  const shown = all ? sorted : sorted.slice(0, ROWS_SHOWN);

  const sortBy = (key: JobSortKey) =>
    setSort((prev) =>
      prev.key === key
        ? { key, direction: prev.direction === "ascending" ? "descending" : "ascending" }
        : { key, direction: firstDirection(key) },
    );

  return (
    <>
      <div className={styles.tableWrap} tabIndex={0} role="region" aria-labelledby="jobs-heading">
        <table className={styles.table}>
          <thead>
            <tr>
              {columns.map(({ key, label, numeric }) => {
                const mark = <SortMark direction={sort.key === key ? sort.direction : null} />;
                return (
                  <th
                    key={key}
                    scope="col"
                    aria-sort={sort.key === key ? sort.direction : undefined}
                    className={numeric ? styles.number : undefined}
                  >
                    <button type="button" className={styles.sortButton} onClick={() => sortBy(key)}>
                      {/* The mark sits on the outer side, so the label lines up with the column's values. */}
                      {numeric && mark}
                      {label}
                      {!numeric && mark}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map((job) => (
              <tr key={job.id}>
                <th scope="row" className={styles.titleCell}>
                  <JobTitle title={job.title} url={removed ? null : job.url} />
                </th>
                {columns.slice(1).map(({ key, numeric }) => (
                  <td key={key} className={numeric ? styles.number : styles.wordsCell}>
                    <Cell job={job} column={key} today={list.today} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown.length < sorted.length && (
        <button type="button" className={`${styles.button} ${styles.more}`} onClick={() => setAll(true)}>
          Show all {sorted.length.toLocaleString("en-US")}
        </button>
      )}
    </>
  );
}

/** /jobs: open or removed jobs, by title and company. The address keeps the view. */
export default function JobsView() {
  const params = useSearchParams();
  const { me } = useAccount();
  const [typed, setTyped] = useState(() => params.get("q") ?? "");
  const [query, setQuery] = useState(() => searchable(typed));
  const [companyId, setCompanyId] = useState(() => companyIdOf(params.get("company")));
  const [removed, setRemoved] = useState(() => params.get("removed") === "1");

  useEffect(() => {
    const timer = setTimeout(() => setQuery(searchable(typed)), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  const view: View = { query, companyId, removed };
  const href = jobsHref(view);
  useEffect(() => {
    // The address follows the filters, for reloads and shared links, without a step in the
    // browser's history for every word typed.
    window.history.replaceState(null, "", href);
  }, [href]);

  const { body: list, error, status, loading, retry } = useJson<JobList>(jobsApi(view));
  const missing = status === 404; // the company in the address isn't followed
  const filtered = query !== "" || companyId !== null;

  const clear = () => {
    setTyped("");
    setQuery("");
    setCompanyId(null);
  };

  return (
    <>
      <form className={styles.filters} role="search" onSubmit={(e) => e.preventDefault()}>
        <label className={styles.searchLabel}>
          Search titles
          <input
            type="search"
            className={styles.input}
            value={typed}
            maxLength={MAX_QUERY}
            placeholder="software engineer"
            autoComplete="off"
            onChange={(e) => setTyped(e.target.value)}
          />
        </label>
        <div className={styles.segmented} role="group" aria-label="Which jobs">
          <button type="button" aria-pressed={!removed} onClick={() => setRemoved(false)}>
            Open
          </button>
          <button type="button" aria-pressed={removed} onClick={() => setRemoved(true)}>
            Removed
          </button>
        </div>
        <CompanySelect companies={list?.companies ?? []} value={companyId} onChange={setCompanyId} />
        {/* Signed out, it leads to signing in and then back to the search. */}
        {me?.signIn && query !== "" && !removed && (
          <Link href={searchesHref(view)} className={styles.action}>
            Save this search
          </Link>
        )}
      </form>

      {!list || error ? (
        <Waiting
          what="jobs"
          error={error}
          retry={missing ? () => setCompanyId(null) : retry}
          label={missing ? "Show every company" : undefined}
        />
      ) : (
        <section className={styles.card} aria-labelledby="jobs-heading" aria-busy={loading}>
          {/* Read out when a search or filter changes the count. */}
          <div role="status">
            <h2 id="jobs-heading" className={styles.cardTitle}>
              {count(list.jobs.length, list.removed ? "removed job" : "open job")}
            </h2>
          </div>
          {list.jobs.some((job) => job.open.atLeast) && (
            <p className={styles.cardNote}>
              A + means the job was already open when we started following the company, so the real number is higher.
            </p>
          )}
          <div className={loading ? styles.stale : undefined}>
            {list.jobs.length > 0 ? (
              // A new table for each list, so its sorting fits its columns.
              <JobsTable key={list.removed ? "removed" : "open"} list={list} />
            ) : filtered ? (
              <div className={styles.empty}>
                <p>
                  {query
                    ? `No ${removed ? "removed" : "open"} job has “${query}” in its title.`
                    : `This company has no ${removed ? "removed" : "open"} jobs.`}
                </p>
                <button type="button" className={styles.button} onClick={clear}>
                  Clear the filters
                </button>
              </div>
            ) : (
              <p className={styles.empty}>
                {removed
                  ? "No job has been taken down yet. When one is, it moves here."
                  : "No open jobs yet. They show up after the first morning check."}
              </p>
            )}
          </div>
        </section>
      )}
    </>
  );
}
