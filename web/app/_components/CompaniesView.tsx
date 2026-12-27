"use client";

import Link from "next/link";
import type { CompanyList, CompanyRow } from "@/core/application/jobsUseCases";
import type { CompanyStatus } from "@/core/domain/jobs";
import { count, formatDay } from "@/lib/format";
import { COMPANIES_API, jobsHref } from "@/lib/routes";
import styles from "./jobs.module.css";
import { Waiting } from "./parts";
import RequestCompany from "./RequestCompany";
import { useJson } from "./useJson";

/** Why a company isn't checked at the moment. */
const NOT_CHECKED: Record<Exclude<CompanyStatus, "active">, string> = {
  paused: "Paused, so it isn’t being checked",
  broken: "Stopped: its careers site changed, and reading it needs a fix",
};

function LastCheck({ company, today }: { company: CompanyRow; today: string }) {
  if (company.status !== "active") return <span className={styles.warning}>{NOT_CHECKED[company.status]}</span>;
  if (!company.lastRun) return <>Not checked yet</>;
  const { day, outcome } = company.lastRun;
  return (
    <span className={outcome.kind === "failed" ? styles.warning : undefined}>
      {day === today ? "Today" : formatDay(day, today)}: {outcome.text}
    </span>
  );
}

/** /companies: who's followed, and how each one's latest check went. */
export default function CompaniesView() {
  const { body, error, retry } = useJson<CompanyList>(COMPANIES_API);
  if (!body) return <Waiting what="companies" error={error} retry={retry} />;
  return (
    <div className={styles.stack}>
      <section className={styles.card} aria-labelledby="companies-heading">
        <h2 id="companies-heading" className={styles.cardTitle}>
          {count(body.companies.length, "company", "companies")} followed
        </h2>
        {body.companies.length === 0 ? (
          <p className={styles.empty}>No company is followed yet.</p>
        ) : (
          <div className={styles.tableWrap} tabIndex={0} role="region" aria-labelledby="companies-heading">
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Company</th>
                  <th scope="col" className={styles.number}>
                    Open jobs
                  </th>
                  <th scope="col" className={styles.number}>
                    Followed since
                  </th>
                  <th scope="col">Latest check</th>
                  <th scope="col">Source</th>
                </tr>
              </thead>
              <tbody>
                {body.companies.map((c) => (
                  <tr key={c.id}>
                    <th scope="row">{c.name}</th>
                    <td className={styles.number}>
                      <Link
                        href={jobsHref({ companyId: c.id })}
                        className={styles.textLink}
                        aria-label={`${count(c.openJobs, "open job")} at ${c.name}`}
                      >
                        {c.openJobs.toLocaleString("en-US")}
                      </Link>
                    </td>
                    <td className={styles.number}>{c.followingSince ? formatDay(c.followingSince, body.today) : "—"}</td>
                    <td className={styles.wordsCell}>
                      <LastCheck company={c} today={body.today} />
                    </td>
                    <td>
                      {c.careersUrl ? (
                        <a href={c.careersUrl} className={styles.textLink} rel="noreferrer" aria-label={`${c.name}’s careers site`}>
                          Careers site
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <RequestCompany />
    </div>
  );
}
