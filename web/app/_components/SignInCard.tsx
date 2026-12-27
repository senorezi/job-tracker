"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PRIVACY_PAGE, returnPath, signInWithGoogle, type SignInProblem } from "@/lib/routes";
import { useAccount } from "./AccountProvider";
import styles from "./jobs.module.css";

const PROBLEM: Record<SignInProblem, string> = {
  cancelled: "You didn’t finish signing in. You can try again.",
  failed: "Signing in didn’t work. Please try again.",
  unavailable: "Signing in isn’t open yet. The rest of the site works without an account.",
};

/** /sign-in: one button to Google, and what went wrong last time. */
export default function SignInCard() {
  const params = useSearchParams();
  const { me } = useAccount();
  const next = returnPath(params.get("next"));
  const error = params.get("error");
  const problem = me?.signIn === false ? PROBLEM.unavailable : error && Object.hasOwn(PROBLEM, error) ? PROBLEM[error as SignInProblem] : null;

  return (
    <section className={`${styles.card} ${styles.narrow}`} aria-labelledby="sign-in-heading">
      <h2 id="sign-in-heading" className={styles.cardTitle}>
        {me?.user ? "You’re signed in" : "Sign in"}
      </h2>
      {me?.user ? (
        <>
          <p className={styles.cardText}>
            As <span className={styles.email}>{me.user.email}</span>.
          </p>
          <Link href={next} className={styles.linkButton}>
            Continue
          </Link>
        </>
      ) : (
        <>
          {problem && (
            <p className={styles.formProblem} role="alert">
              {problem}
            </p>
          )}
          <p className={styles.cardText}>
            With an account you can save up to 3 searches, see what’s new in them, and request companies. Anyone with a Google
            account can have one.
          </p>
          {me?.signIn !== false && (
            // A full page load, not <Link>: the API route redirects to Google.
            <a href={signInWithGoogle(next)} className={styles.linkButton}>
              Sign in with Google
            </a>
          )}
          <p className={styles.cardNote}>
            The site keeps your Google id, email and first name, and one cookie that keeps you signed in for 30 days.{" "}
            <Link href={PRIVACY_PAGE} className={styles.textLink}>
              Privacy
            </Link>
          </p>
        </>
      )}
    </section>
  );
}
