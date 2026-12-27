import Link from "next/link";
import { COMPANIES_PAGE, HOME, JOBS_PAGE, PIPELINE_PAGE } from "@/lib/routes";
import styles from "./jobs.module.css";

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
] as const;

/** The site's title, the current tab's one-line purpose, and the tabs. */
export default function SiteHeader({ current }: { current: (typeof TABS)[number]["key"] }) {
  return (
    <header className={styles.header}>
      <h1 className={styles.title}>Job Tracker</h1>
      <p className={styles.subtitle}>{TABS.find((t) => t.key === current)!.subtitle}</p>
      <nav className={styles.tabs} aria-label="Views">
        {TABS.map((tab) => (
          <Link key={tab.key} href={tab.href} aria-current={tab.key === current ? "page" : undefined}>
            {tab.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
