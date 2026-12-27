"use client";

import Link from "next/link";
import { useState } from "react";
import type { Me } from "@/app/api/me/route";
import type { MyRequests } from "@/core/application/searchUseCases";
import { formatDay, requestStatus } from "@/lib/format";
import { COMPANIES_PAGE, HOME, ME_API, MY_REQUESTS_API, PRIVACY_PAGE, SIGN_OUT_EVERYWHERE } from "@/lib/routes";
import styles from "./jobs.module.css";
import { Waiting } from "./parts";
import SignedIn from "./SignedIn";
import { sendJson, useJson } from "./useJson";

function Requests() {
  const { body, error, retry } = useJson<MyRequests>(MY_REQUESTS_API);
  if (!body) return <Waiting what="your requests" error={error} retry={retry} />;
  if (body.requests.length === 0) {
    return (
      <p className={styles.cardText}>
        None yet. You can ask for one on{" "}
        <Link href={COMPANIES_PAGE} className={styles.textLink}>
          Companies
        </Link>
        .
      </p>
    );
  }
  return (
    <div className={styles.tableWrap} tabIndex={0} role="region" aria-labelledby="requests-heading">
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">Company</th>
            <th scope="col">Asked on</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {body.requests.map((r) => (
            <tr key={r.id}>
              <th scope="row" className={styles.titleCell}>
                {r.name}
              </th>
              <td>{formatDay(r.askedOn, body.today)}</td>
              <td className={styles.wordsCell}>{requestStatus(r, body.today)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DeleteAccount() {
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setDeleting(true);
    const answer = await sendJson("DELETE", ME_API);
    // A full page load, so nothing of the account is left on the screen.
    if (answer.body) window.location.assign(HOME);
    else {
      setError(answer.error);
      setDeleting(false);
    }
  }

  if (!asking) {
    return (
      <button type="button" className={styles.button} onClick={() => setAsking(true)}>
        Delete account
      </button>
    );
  }
  return (
    <div className={styles.problem} role="group" aria-label="Delete your account?">
      <p>{error ?? "Delete your account and searches for good?"}</p>
      <div className={styles.cardActions}>
        <button type="button" className={styles.button} disabled={deleting} onClick={remove}>
          {deleting ? "Deleting…" : "Delete for good"}
        </button>
        <button type="button" className={styles.quietButton} autoFocus onClick={() => setAsking(false)}>
          Keep
        </button>
      </div>
    </div>
  );
}

function Account({ user }: { user: NonNullable<Me["user"]> }) {
  return (
    <div className={styles.stack}>
      <section className={styles.card} aria-labelledby="account-heading">
        <h2 id="account-heading" className={styles.cardTitle}>
          Your account
        </h2>
        <p className={styles.cardText}>
          Signed in with Google as <span className={styles.email}>{user.email}</span>. A sign-in lasts 30 days.
        </p>
        <form action={SIGN_OUT_EVERYWHERE} method="post" className={styles.cardForm}>
          <button type="submit" className={styles.button}>
            Sign out everywhere
          </button>
        </form>
      </section>
      <section className={styles.card} aria-labelledby="requests-heading">
        <h2 id="requests-heading" className={styles.cardTitle}>
          Companies you asked for
        </h2>
        <Requests />
      </section>
      <section className={styles.card} aria-labelledby="delete-heading">
        <h2 id="delete-heading" className={styles.cardTitle}>
          Delete your account
        </h2>
        <p className={styles.cardText}>
          Removes your email, name and searches right away. Companies you asked for stay on the list, without your name or
          note.{" "}
          <Link href={PRIVACY_PAGE} className={styles.textLink}>
            What’s kept, and for how long
          </Link>
        </p>
        <div className={styles.cardForm}>
          <DeleteAccount />
        </div>
      </section>
    </div>
  );
}

/** /account: who you're signed in as, what came of your requests, and the way out. */
export default function AccountView() {
  return <SignedIn why="It shows your email, the companies you asked for, and how to delete your account.">{(user) => <Account user={user} />}</SignedIn>;
}
