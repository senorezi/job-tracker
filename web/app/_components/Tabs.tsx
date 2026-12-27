"use client";

import Link from "next/link";
import { useAccount } from "./AccountProvider";
import styles from "./jobs.module.css";

/** The site's views. My searches comes last, and only once people can sign in, so no other tab moves. */
export default function Tabs({ tabs, current }: { tabs: { key: string; href: string; label: string }[]; current: string }) {
  const { me } = useAccount();
  const shown = tabs.filter((tab) => tab.key !== "searches" || tab.key === current || me?.signIn);
  return (
    <nav className={styles.tabs} aria-label="Views">
      {shown.map((tab) => (
        <Link key={tab.key} href={tab.href} aria-current={tab.key === current ? "page" : undefined}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
