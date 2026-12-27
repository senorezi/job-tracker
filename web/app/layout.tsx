import type { Metadata } from "next";
import Link from "next/link";
import { OWNER } from "@/lib/profile";
import { CODE_URL, PORTFOLIO_URL, PRIVACY_PAGE } from "@/lib/routes";
import { AccountProvider } from "./_components/AccountProvider";
import styles from "./site.module.css";
import "./globals.css";

// Every page: a slim line back to the portfolio, the page, and the footer.
export const metadata: Metadata = {
  title: { default: "Job Tracker", template: "%s · Job Tracker" },
  description: "Which jobs companies opened and closed, checked on their careers sites every morning.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <a href="#content" className={styles.skip}>
          Skip to content
        </a>
        <p className={styles.byline}>
          A project by {OWNER.name} ·{" "}
          <a href={PORTFOLIO_URL} className={styles.bylineLink}>
            Portfolio <span aria-hidden="true">↗</span>
          </a>{" "}
          ·{" "}
          <a href={CODE_URL} className={styles.bylineLink}>
            Code <span aria-hidden="true">↗</span>
          </a>
        </p>
        <main id="content" tabIndex={-1} className={styles.main}>
          <AccountProvider>{children}</AccountProvider>
        </main>
        <footer className={styles.footer}>
          <p>
            Jobs as listed on each company&rsquo;s own careers site, once a day. The posting has the current details. Not
            affiliated with any company shown.{" "}
            <Link href={PRIVACY_PAGE} className={styles.footerLink}>
              Privacy
            </Link>
          </p>
        </footer>
      </body>
    </html>
  );
}
