"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { CompanyOption, JobRow } from "@/core/application/jobsUseCases";
import type { MySearches, SearchResult } from "@/core/application/searchUseCases";
import type { SearchInput } from "@/core/domain/accounts";
import { count, formatTimeOpen, newSinceVisit } from "@/lib/format";
import { MY_SEARCHES_API, mySearchApi, SEARCHES_PAGE } from "@/lib/routes";
import { companyIdOf, searchable } from "@/lib/search";
import { useAccount } from "./AccountProvider";
import { Day } from "./ChangeRows";
import styles from "./jobs.module.css";
import { JobTitle, Waiting } from "./parts";
import SearchForm from "./SearchForm";
import SignedIn from "./SignedIn";
import { sendJson, useJson } from "./useJson";

const names = new Intl.ListFormat("en-US", { type: "conjunction" });

function where(companyIds: number[], companies: CompanyOption[]): string {
  if (companyIds.length === 0) return "Every company";
  return names.format(companies.filter((c) => companyIds.includes(c.id)).map((c) => c.name));
}

function OpenJobs({ jobs }: { jobs: JobRow[] }) {
  return (
    <details className={styles.openJobs}>
      <summary>Show {jobs.length === 1 ? "the open job" : `all ${count(jobs.length, "open job")}`}</summary>
      <ul className={styles.entries}>
        {jobs.map((job) => (
          <li key={job.id} className={styles.jobRow}>
            <span className={styles.entryTitle}>
              <JobTitle title={job.title} url={job.url} />
            </span>
            <span className={styles.entryWhere}>
              {job.company}
              {job.location && ` · ${job.location}`}
              <span className={styles.entryOpen}>Open {formatTimeOpen(job.open)}</span>
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

type Change = (search: SearchInput) => Promise<string | null>;

function Search({
  search,
  mine,
  change,
  remove,
}: {
  search: SearchResult;
  mine: MySearches;
  change: Change;
  remove: () => Promise<string | null>;
}) {
  const [mode, setMode] = useState<"show" | "edit" | "remove">("show");
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const headingId = `search-${search.id}`;
  const fresh = newSinceVisit(search.added, mine.lastVisit, mine.today);

  /** Back to the buttons, with the keyboard where it was. */
  const done = () => {
    flushSync(() => setMode("show"));
    editButton.current?.focus();
  };

  return (
    <section className={styles.card} aria-labelledby={headingId}>
      <div className={styles.cardHead}>
        <div>
          <h2 id={headingId} className={styles.cardTitle}>
            {search.query}
          </h2>
          <p className={styles.cardNote}>{where(search.companyIds, mine.companies)}</p>
        </div>
        {mode === "show" && (
          <div className={styles.cardActions}>
            <button ref={editButton} type="button" className={styles.quietButton} aria-describedby={headingId} onClick={() => setMode("edit")}>
              Edit
            </button>
            <button type="button" className={styles.quietButton} aria-describedby={headingId} onClick={() => setMode("remove")}>
              Remove
            </button>
          </div>
        )}
      </div>

      {mode === "edit" && (
        <div className={styles.editing}>
          <SearchForm
            initial={search}
            companies={mine.companies}
            label="Save"
            cancel={done}
            save={async (input) => {
              const problem = await change(input);
              if (!problem) done();
              return problem;
            }}
          />
        </div>
      )}
      {mode === "remove" && (
        <div className={styles.problem} role="group" aria-label={`Remove ${search.query}?`}>
          <p>{error ?? "Remove this search?"}</p>
          <div className={styles.cardActions}>
            <button
              type="button"
              className={styles.button}
              autoFocus
              disabled={removing}
              onClick={async () => {
                setRemoving(true);
                setError(await remove());
                setRemoving(false);
              }}
            >
              {removing ? "Removing…" : "Remove"}
            </button>
            <button type="button" className={styles.quietButton} onClick={done}>
              Keep
            </button>
          </div>
        </div>
      )}

      <p className={styles.found}>
        {fresh && (
          <>
            <strong className={styles.warning}>{fresh}</strong>
            {" · "}
          </>
        )}
        {search.open.length === 0 ? "No open jobs match yet. They’ll show up here when they appear." : count(search.open.length, "open job")}
      </p>
      {search.days.length > 0 && (
        <div className={styles.days}>
          {search.days.map((day) => (
            <Day key={day.day} day={day} today={mine.today} list={headingId} />
          ))}
        </div>
      )}
      {search.days.length === 0 && search.open.length > 0 && <p className={styles.nothing}>No changes in the last 30 days.</p>}
      {search.open.length > 0 && <OpenJobs jobs={search.open} />}
    </section>
  );
}

function Mine() {
  const router = useRouter();
  const params = useSearchParams();
  const account = useAccount();
  const { body, error, retry } = useJson<MySearches>(MY_SEARCHES_API);
  /** The answer to the last change, newer than what was first loaded. */
  const [changed, setChanged] = useState<MySearches | null>(null);
  const [said, setSaid] = useState("");
  const saidLine = useRef<HTMLParagraphElement>(null);
  const mine = changed ?? body;
  if (!mine) return <Waiting what="your searches" error={error} retry={retry} />;

  // "Save this search" on the Jobs page comes here with the search in the address.
  const asked = searchable(params.get("q") ?? "");
  const askedCompany = companyIdOf(params.get("company"));
  const left = mine.limit - mine.searches.length;

  async function send(method: "POST" | "PUT" | "DELETE", url: string, done: string, input?: SearchInput): Promise<string | null> {
    const answer = await sendJson<MySearches>(method, url, input);
    if (answer.body) {
      flushSync(() => {
        setChanged(answer.body);
        setSaid(done);
      });
      return null;
    }
    if (answer.status === 401) account.reload(); // signed out meanwhile: the page asks to sign in
    return answer.error;
  }

  return (
    <div className={styles.stack}>
      <p ref={saidLine} className={said ? styles.said : styles.hidden} role="status" tabIndex={-1}>
        {said}
      </p>
      {mine.searches.map((search) => (
        <Search
          key={search.id}
          search={search}
          mine={mine}
          change={(input) => send("PUT", mySearchApi(search.id), "Saved.", input)}
          remove={async () => {
            const problem = await send("DELETE", mySearchApi(search.id), `Removed “${search.query}”.`);
            if (!problem) saidLine.current?.focus();
            return problem;
          }}
        />
      ))}
      <section className={styles.card} aria-labelledby="add-heading">
        <h2 id="add-heading" className={styles.cardTitle}>
          {mine.searches.length === 0 ? "Save your first search" : "Add a search"}
        </h2>
        {left > 0 ? (
          <>
            <p className={styles.cardNote}>
              {mine.searches.length === 0
                ? "Matching jobs show up here at once, and then whatever is added or removed each morning. Only you see your searches."
                : `You can save ${left} more.`}
            </p>
            <SearchForm
              // Empty again after each one saved, and filled in again for each one asked for.
              key={`${asked}|${askedCompany}|${mine.searches.map((s) => s.id).join()}`}
              initial={{ query: asked, companyIds: askedCompany ? [askedCompany] : [] }}
              companies={mine.companies}
              label="Save search"
              save={async (input) => {
                const problem = await send("POST", MY_SEARCHES_API, `Saved “${input.query.trim()}”.`, input);
                if (!problem) {
                  saidLine.current?.focus();
                  if (params.size > 0) router.replace(SEARCHES_PAGE, { scroll: false });
                }
                return problem;
              }}
            />
          </>
        ) : (
          <p className={styles.cardNote}>
            {mine.limit} searches is the limit for now. Remove one to add another
            {asked && `, such as “${asked}”`}.
          </p>
        )}
      </section>
    </div>
  );
}

/** /searches: each saved search, what's new in it, and a form to add one. */
export default function SearchesView() {
  return (
    <SignedIn why="Save up to 3 searches, and see which matching jobs were added or removed since your last visit.">
      {() => <Mine />}
    </SignedIn>
  );
}
