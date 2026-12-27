import { Suspense } from "react";
import ChangesView from "./_components/ChangesView";
import styles from "./_components/jobs.module.css";
import SiteHeader from "./_components/SiteHeader";

export default function ChangesPage() {
  return (
    <div className={styles.page}>
      <SiteHeader current="changes" />
      <Suspense fallback={<p className={styles.empty}>Loading changes…</p>}>
        <ChangesView />
      </Suspense>
    </div>
  );
}
