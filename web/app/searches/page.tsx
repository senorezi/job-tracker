import type { Metadata } from "next";
import { Suspense } from "react";
import SearchesView from "../_components/SearchesView";
import styles from "../_components/jobs.module.css";
import SiteHeader from "../_components/SiteHeader";

export const metadata: Metadata = { title: "My searches", robots: { index: false } };

export default function Page() {
  return (
    <div className={styles.page}>
      <SiteHeader current="searches" />
      <Suspense fallback={<p className={styles.empty}>Loading…</p>}>
        <SearchesView />
      </Suspense>
    </div>
  );
}
