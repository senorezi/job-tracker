import type { Metadata } from "next";
import Link from "next/link";
import { ACCOUNT_PAGE } from "@/lib/routes";
import styles from "../_components/jobs.module.css";
import SiteHeader from "../_components/SiteHeader";

export const metadata: Metadata = { title: "Privacy" };

// What's written here has to stay true: core/domain/accounts.ts and the migrations in
// pipeline/migrations/ say what's stored, scripts/backup.sh and the server's Caddy
// configuration how long copies and logs are kept.
export default function PrivacyPage() {
  return (
    <div className={styles.page}>
      <SiteHeader current="privacy" />
      <section className={`${styles.card} ${styles.prose}`} aria-labelledby="privacy-heading">
        <h2 id="privacy-heading" className={styles.cardTitle}>
          Privacy
        </h2>
        <p>
          You can read the whole site without an account. There are no ads and no analytics, and nothing about you is sold or
          shared.
        </p>

        <h3>If you sign in</h3>
        <p>Google confirms who you are. The site never sees your password, and keeps only what it needs:</p>
        <ul>
          <li>
            <strong>Your Google account’s id, email and first name,</strong> to recognize you when you come back.
          </li>
          <li>
            <strong>Your saved searches, and when you last opened them,</strong> to show what’s new. Other visitors can’t see
            them.
          </li>
          <li>
            <strong>The companies you ask for, with your note.</strong> The site’s owner reads these to decide what to follow.
          </li>
          <li>
            <strong>Each browser you’re signed in with,</strong> as a scrambled code and an end date. A sign-in ends after 30
            days, or when you sign out.
          </li>
        </ul>

        <h3>Cookies</h3>
        <p>
          None until you sign in. Then one keeps you signed in for up to 30 days, and another lasts at most 10 minutes while you
          go to Google and back. Neither is used to follow you anywhere.
        </p>

        <h3>Deleting your account</h3>
        <p>
          You can do it yourself on{" "}
          <Link href={ACCOUNT_PAGE} className={styles.textLink}>
            your account page
          </Link>
          . Your id, email, name, searches and sign-ins are deleted right away. Companies you asked for stay on the list, without
          your name or note. Nightly backups are kept for 7 days, so the last copy is gone about a week later.
        </p>

        <h3>Server logs</h3>
        <p>
          Like any website, the server and its network provider (Cloudflare) see your IP address and the pages you ask for. The
          server’s own log is used only to keep the site running and to stop abuse, and is deleted after about a week.
        </p>
      </section>
    </div>
  );
}
