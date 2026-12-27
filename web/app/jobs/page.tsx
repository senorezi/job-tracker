import type { Metadata } from "next";
import { Suspense } from "react";
import JobsView from "../_components/JobsView";
import styles from "../_components/jobs.module.css";
import SiteHeader from "../_components/SiteHeader";

export const metadata: Metadata = { title: "Jobs" };

export default function JobsPage() {
  return (
    <div className={styles.page}>
      <SiteHeader current="jobs" />
      <Suspense fallback={<p className={styles.empty}>Loading jobs…</p>}>
        <JobsView />
      </Suspense>
    </div>
  );
}
