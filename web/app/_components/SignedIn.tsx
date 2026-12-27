"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { Me } from "@/app/api/me/route";
import { signInHref } from "@/lib/routes";
import { useHere } from "./AccountLinks";
import { useAccount } from "./AccountProvider";
import styles from "./jobs.module.css";
import { Waiting } from "./parts";

/** What a page shows only to the person it's about. Anyone else gets `why` and a way to sign in. */
export default function SignedIn({ why, children }: { why: string; children: (user: NonNullable<Me["user"]>) => ReactNode }) {
  const { me, error, reload } = useAccount();
  const here = useHere();
  if (!me) return <Waiting what="your account" error={error} retry={reload} />;
  if (me.user) return children(me.user);
  return (
    <section className={`${styles.card} ${styles.narrow}`} aria-labelledby="sign-in-heading">
      <h2 id="sign-in-heading" className={styles.cardTitle}>
        {me.signIn ? "Sign in to see this page" : "Signing in isn’t open yet"}
      </h2>
      <p className={styles.cardText}>{me.signIn ? why : "The rest of the site works without an account."}</p>
      {me.signIn && (
        <Link href={signInHref(here)} className={styles.linkButton}>
          Sign in
        </Link>
      )}
    </section>
  );
}
