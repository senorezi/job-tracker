import type { Metadata } from "next";
import { Suspense } from "react";
import PipelineView from "../_components/PipelineView";
import styles from "../_components/jobs.module.css";
import SiteHeader from "../_components/SiteHeader";

export const metadata: Metadata = { title: "Pipeline" };

export default function PipelinePage() {
  return (
    <div className={styles.page}>
      <SiteHeader current="pipeline" />
      <Suspense fallback={<p className={styles.empty}>Loading pipeline…</p>}>
        <PipelineView />
      </Suspense>
    </div>
  );
}
