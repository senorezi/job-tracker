"use client";

import Link from "next/link";
import { useId, useState } from "react";
import type { MyRequests } from "@/core/application/searchUseCases";
import { ACCOUNT_PAGE, COMPANIES_PAGE, MY_REQUESTS_API, signInHref } from "@/lib/routes";
import { MAX_CAREERS_URL, MAX_COMPANY_NAME, MAX_NOTE } from "@/lib/search";
import { useAccount } from "./AccountProvider";
import styles from "./jobs.module.css";
import { sendJson } from "./useJson";

const EMPTY = { name: "", careersUrl: "", note: "" };

function RequestForm() {
  const { reload } = useAccount();
  const [input, setInput] = useState(EMPTY);
  const [sending, setSending] = useState(false);
  const [asked, setAsked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  const field = (key: keyof typeof EMPTY, max: number) => ({
    id: `${id}-${key}`,
    className: styles.input,
    value: input[key],
    maxLength: max,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setInput({ ...input, [key]: e.target.value }),
  });

  async function submit(event: React.SubmitEvent) {
    event.preventDefault();
    if (sending) return;
    setSending(true);
    setAsked(null);
    const answer = await sendJson<MyRequests>("POST", MY_REQUESTS_API, input);
    setSending(false);
    setError(answer.error);
    if (answer.body) {
      setAsked(input.name.trim());
      setInput(EMPTY);
    } else if (answer.status === 401) reload();
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <div className={styles.fields}>
        <div className={styles.field}>
          <label htmlFor={`${id}-name`} className={styles.fieldLabel}>
            Company
          </label>
          <input type="text" required autoComplete="off" {...field("name", MAX_COMPANY_NAME)} />
        </div>
        <div className={`${styles.field} ${styles.wide}`}>
          <label htmlFor={`${id}-careersUrl`} className={styles.fieldLabel}>
            Careers page
          </label>
          <input type="url" required placeholder="https://" autoComplete="off" {...field("careersUrl", MAX_CAREERS_URL)} />
        </div>
      </div>
      <div className={styles.field}>
        <label htmlFor={`${id}-note`} className={styles.fieldLabel}>
          Note (optional)
        </label>
        <textarea rows={2} {...field("note", MAX_NOTE)} className={`${styles.input} ${styles.textarea}`} />
      </div>
      <div className={styles.formActions}>
        <button type="submit" className={styles.primaryButton} disabled={sending}>
          {sending ? "Sending…" : "Send request"}
        </button>
      </div>
      {error && (
        <p className={styles.formProblem} role="alert">
          {error}
        </p>
      )}
      <p className={asked ? styles.said : styles.hidden} role="status">
        {asked && (
          <>
            Asked for {asked}. The answer will be on{" "}
            <Link href={ACCOUNT_PAGE} className={styles.textLink}>
              your account page
            </Link>
            .
          </>
        )}
      </p>
    </form>
  );
}

/** On Companies: ask for one that isn't followed. A person reads each request and sets the company up. */
export default function RequestCompany() {
  const { me } = useAccount();
  if (!me?.signIn) return null;
  return (
    <section className={styles.card} aria-labelledby="request-heading">
      <h2 id="request-heading" className={styles.cardTitle}>
        Request a company
      </h2>
      <p className={styles.cardNote}>
        Each careers site has to be set up by hand, so the site’s owner reads every request first.
        {!me.user && (
          <>
            {" "}
            <Link href={signInHref(COMPANIES_PAGE)} className={styles.textLink}>
              Sign in
            </Link>{" "}
            to send one.
          </>
        )}
      </p>
      {me.user && <RequestForm />}
    </section>
  );
}
