import type { Metadata } from "next";
import { Suspense } from "react";
import CompaniesView from "../_components/CompaniesView";
import styles from "../_components/jobs.module.css";
import SiteHeader from "../_components/SiteHeader";

export const metadata: Metadata = { title: "Companies" };

export default function CompaniesPage() {
  return (
    <div className={styles.page}>
      <SiteHeader current="companies" />
      <Suspense fallback={<p className={styles.empty}>Loading companies…</p>}>
        <CompaniesView />
      </Suspense>
    </div>
  );
}
