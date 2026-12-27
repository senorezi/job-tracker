import type { Metadata } from "next";
import { Suspense } from "react";
import AccountView from "../_components/AccountView";
import styles from "../_components/jobs.module.css";
import SiteHeader from "../_components/SiteHeader";

export const metadata: Metadata = { title: "Your account", robots: { index: false } };

export default function Page() {
  return (
    <div className={styles.page}>
      <SiteHeader current="account" />
      <Suspense fallback={<p className={styles.empty}>Loading…</p>}>
        <AccountView />
      </Suspense>
    </div>
  );
}
