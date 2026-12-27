"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ACCOUNT_PAGE, SIGN_IN_PAGE, SIGN_OUT, signInHref } from "@/lib/routes";
import { useAccount } from "./AccountProvider";
import styles from "./jobs.module.css";

/** This page's address with its filters, to come back to after signing in. */
export function useHere(): string {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  return query ? `${pathname}?${query}` : pathname;
}

/** Beside the site's title: Sign in, or your name and Sign out. Nothing until that's known. */
export default function AccountLinks() {
  const { me } = useAccount();
  const here = useHere();
  if (!me?.signIn) return null;
  if (!me.user) {
    if (here.startsWith(SIGN_IN_PAGE)) return null;
    return (
      <Link href={signInHref(here)} className={styles.action}>
        Sign in
      </Link>
    );
  }
  return (
    <>
      <Link href={ACCOUNT_PAGE} className={styles.action}>
        {me.user.name ? `${me.user.name}’s account` : "Your account"}
      </Link>
      <form action={SIGN_OUT} method="post">
        <button type="submit" className={styles.action}>
          Sign out
        </button>
      </form>
    </>
  );
}
