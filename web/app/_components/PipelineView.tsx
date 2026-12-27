"use client";

import type { RunList, RunRow } from "@/core/application/jobsUseCases";
import type { DaySummary } from "@/core/domain/runs";
import { count, formatDay, formatDayHeading, formatDuration } from "@/lib/format";
import { pipelineSteps } from "@/lib/pipelineRow";
import { CODE_URL, decisionUrl, RUNS_API } from "@/lib/routes";
import styles from "./jobs.module.css";
import { Waiting } from "./parts";
import { useJson } from "./useJson";

/** The arrow between two steps: right, or down on a phone (the styles turn it). */
function Arrow() {
  return (
    <svg className={styles.arrow} width="20" height="8" viewBox="0 0 20 8" aria-hidden="true">
      <path d="M0 4h18M14.5 1 18 4l-3.5 3" fill="none" stroke="currentColor" />
    </svg>
  );
}

function PipelineRow({ summary, today }: { summary: DaySummary; today: string }) {
  return (
    <section className={styles.card} aria-labelledby="latest-heading">
      <h2 id="latest-heading" className={styles.cardTitle}>
        {summary.day === today ? "Today’s check" : "Latest check"}
      </h2>
      <p className={styles.cardNote}>
        {formatDayHeading(summary.day, today)}
        {summary.runs > 1 && `, ${summary.runs} companies, each stage’s times added up`}
      </p>
      <ol className={styles.pipeline}>
        {pipelineSteps(summary).map((step, i) => (
          <li key={step.name}>
            {i > 0 && <Arrow />}
            <span className={styles.stepName}>{step.name}</span>
            <span className={styles.stepValue}>{step.value}</span>
            <span className={styles.stepNote}>{step.note}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

const time = (ms: number | null) => (ms === null ? "—" : formatDuration(ms));
const number = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-US"));

function Runs({ runs, today }: { runs: RunRow[]; today: string }) {
  return (
    <div className={styles.tableWrap} tabIndex={0} role="region" aria-labelledby="runs-heading">
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Company</th>
            <th scope="col">Outcome</th>
            {["Retries", "Fetch", "Parse", "Load", "Pages", "Jobs", "Added", "Removed"].map((label) => (
              <th key={label} scope="col" className={styles.number}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.id}>
              <th scope="row">{formatDay(r.day, today)}</th>
              <td>{r.company}</td>
              <td className={`${styles.wordsCell} ${r.outcome.kind === "failed" ? styles.warning : ""}`}>
                {r.outcome.text}
                {r.started !== null && <span className={styles.muted}> (first time)</span>}
              </td>
              <td className={styles.number}>{r.retries}</td>
              <td className={styles.number}>{time(r.ms.extract)}</td>
              <td className={styles.number}>{time(r.ms.transform)}</td>
              <td className={styles.number}>{time(r.ms.load)}</td>
              <td className={styles.number}>{number(r.pages)}</td>
              <td className={styles.number}>{number(r.parsed)}</td>
              <td className={styles.number}>{number(r.added)}</td>
              <td className={styles.number}>{number(r.removed)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HowItWorks() {
  return (
    <details className={styles.method}>
      <summary>How it works</summary>
      <dl>
        <dt>Schedule</dt>
        <dd>
          At 7:30 AM Eastern, a timer adds one run per company to a table in Postgres. Adding them twice does nothing.
          That table is the queue: row locks stop two workers from taking the same run.{" "}
          <a href={decisionUrl("0002-queue-in-postgres-not-a-broker.md")}>Why not a message broker</a>
        </dd>
        <dt>Fetch</dt>
        <dd>
          A worker requests every page of the company&rsquo;s job list, one at a time and 2 seconds apart, which is why
          this stage takes the longest. If one page fails, nothing is saved.{" "}
          <a href={decisionUrl("0007-fetch-whole-lists-filter-locally.md")}>Why the whole list</a>
        </dd>
        <dt>Parse</dt>
        <dd>
          A second worker reads the jobs out of the saved pages and checks its count against the total the site reports.
          If they differ, the run stops there.{" "}
          <a href={decisionUrl("0003-workers-per-stage.md")}>Why a worker for each stage</a>
        </dd>
        <dt>Load</dt>
        <dd>
          A third compares the list with every job seen before, and records what was added, changed or removed. Only a
          complete run gets this far, so a failed one can&rsquo;t make jobs look closed.
        </dd>
        <dt>When a stage fails</dt>
        <dd>
          If the careers site doesn&rsquo;t answer, the stage is tried again after 1, 5 and 25 minutes. If that
          doesn&rsquo;t help, or the page can&rsquo;t be read, the run is set aside for a person to look at. The next
          morning starts fresh either way.
        </dd>
      </dl>
      <p>
        <a href={CODE_URL}>Read the code</a> or <a href={decisionUrl("README.md")}>every design decision</a>.
      </p>
    </details>
  );
}

/** /pipeline: the latest day stage by stage, the last 14 days' runs, and how it works. */
export default function PipelineView() {
  const { body, error, retry } = useJson<RunList>(RUNS_API);
  return (
    <div className={styles.stack}>
      {!body ? (
        <Waiting what="runs" error={error} retry={retry} />
      ) : (
        <>
          {body.summary && <PipelineRow summary={body.summary} today={body.today} />}
          <section className={styles.card} aria-labelledby="runs-heading">
            <h2 id="runs-heading" className={styles.cardTitle}>
              Last 14 days
            </h2>
            {body.runs.length === 0 ? (
              <p className={styles.empty}>No runs in the last 14 days.</p>
            ) : (
              <>
                <p className={styles.cardNote}>{count(body.runs.length, "run")}, one per company per day.</p>
                <Runs runs={body.runs} today={body.today} />
              </>
            )}
          </section>
        </>
      )}
      <HowItWorks />
    </div>
  );
}
