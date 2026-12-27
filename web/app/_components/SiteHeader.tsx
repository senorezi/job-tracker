import { Suspense } from "react";
import { COMPANIES_PAGE, HOME, JOBS_PAGE, PIPELINE_PAGE, SEARCHES_PAGE } from "@/lib/routes";
import AccountLinks from "./AccountLinks";
import styles from "./jobs.module.css";
import Tabs from "./Tabs";

const TABS = [
  {
    key: "changes",
    href: HOME,
    label: "Changes",
    subtitle: "Which jobs companies opened and closed, checked on their careers sites every morning.",
  },
  {
    key: "jobs",
    href: JOBS_PAGE,
    label: "Jobs",
    subtitle: "Every job the companies list, and how long each has been open.",
  },
  {
    key: "companies",
    href: COMPANIES_PAGE,
    label: "Companies",
    subtitle: "The companies followed, and how their latest check went.",
  },
  {
    key: "pipeline",
    href: PIPELINE_PAGE,
    label: "Pipeline",
    subtitle: "How the jobs get here: every run, how long each stage took, and what failed.",
  },
  {
    key: "searches",
    href: SEARCHES_PAGE,
    label: "My searches",
    subtitle: "What’s new in the searches you saved.",
  },
] as const;

/** Pages that aren't tabs. */
const OTHERS = {
  account: "Your sign-in, and the companies you asked for.",
  signIn: "Save searches and see what’s new in them.",
  privacy: "What the site keeps about you, and for how long.",
} as const;

type Current = (typeof TABS)[number]["key"] | keyof typeof OTHERS;

/** The site's title and who's signed in, the page's one-line purpose, and the tabs. */
export default function SiteHeader({ current }: { current: Current }) {
  const subtitle = TABS.find((t) => t.key === current)?.subtitle ?? OTHERS[current as keyof typeof OTHERS];
  return (
    <header className={styles.header}>
      <div className={styles.titleRow}>
        <h1 className={styles.title}>Job Tracker</h1>
        <div className={styles.account}>
          <Suspense fallback={null}>
            <AccountLinks />
          </Suspense>
        </div>
      </div>
      <p className={styles.subtitle}>{subtitle}</p>
      <Tabs tabs={TABS.map(({ key, href, label }) => ({ key, href, label }))} current={current} />
    </header>
  );
}
