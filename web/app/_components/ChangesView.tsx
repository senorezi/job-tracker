"use client";

import { useRouter, useSearchParams } from "next/navigation";
import type { Changes } from "@/core/application/jobsUseCases";
import { formatRange, statusLine } from "@/lib/format";
import { changesApi, changesHref } from "@/lib/routes";
import { companyIdOf } from "@/lib/search";
import { Day } from "./ChangeRows";
import styles from "./jobs.module.css";
import { CompanySelect, Waiting } from "./parts";
import { useJson } from "./useJson";

/** /: how the latest check went, then the last 30 days, newest first. */
export default function ChangesView() {
  const router = useRouter();
  const companyId = companyIdOf(useSearchParams().get("company"));
  const { body, error, status, loading, retry } = useJson<Changes>(changesApi(companyId));
  const show = (id: number | null) => router.replace(changesHref(id), { scroll: false });
  // What the address asks for doesn't exist, so trying again won't help.
  if (!body && status === 404) return <Waiting what="changes" error={error} retry={() => show(null)} label="Show every company" />;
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
