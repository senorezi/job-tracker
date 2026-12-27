import type { Metadata } from "next";
import { Suspense } from "react";
import SignInCard from "../_components/SignInCard";
import styles from "../_components/jobs.module.css";
import SiteHeader from "../_components/SiteHeader";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default function Page() {
  return (
    <div className={styles.page}>
      <SiteHeader current="signIn" />
      <Suspense fallback={<p className={styles.empty}>Loading…</p>}>
        <SignInCard />
      </Suspense>
    </div>
  );
}
