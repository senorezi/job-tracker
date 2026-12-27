"use client";

import { useId, useState } from "react";
import type { CompanyOption } from "@/core/application/jobsUseCases";
import type { SearchInput } from "@/core/domain/accounts";
import { MAX_QUERY, MIN_QUERY } from "@/lib/search";
import styles from "./jobs.module.css";

/**
 * Adds or edits a search. `save` answers with what went wrong, or null. With one company
 * followed there's nothing to choose, so the companies aren't shown.
 */
export default function SearchForm({
  initial = { query: "", companyIds: [] },
  companies,
  label,
  save,
  cancel,
}: {
  initial?: SearchInput;
  companies: CompanyOption[];
  label: string;
  save: (search: SearchInput) => Promise<string | null>;
  cancel?: () => void;
}) {
  const [query, setQuery] = useState(initial.query);
  const [chosen, setChosen] = useState(() => initial.companyIds.filter((id) => companies.some((c) => c.id === id)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  async function submit(event: React.SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(await save({ query, companyIds: chosen }));
    setSaving(false);
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <div className={styles.field}>
        <label htmlFor={`${id}-query`} className={styles.fieldLabel}>
          Words in the job title
        </label>
        <input
          id={`${id}-query`}
          type="text"
          className={styles.input}
          value={query}
          required
          minLength={MIN_QUERY}
          maxLength={MAX_QUERY}
          placeholder="software engineer"
          autoComplete="off"
          autoFocus={cancel !== undefined}
          aria-describedby={`${id}-hint`}
          onChange={(e) => setQuery(e.target.value)}
        />
        <p id={`${id}-hint`} className={styles.fieldHint}>
          Every word has to be there, in any order. “engineer” also finds “Engineering”.
        </p>
      </div>
      {(companies.length > 1 || chosen.length > 0) && (
        <fieldset className={styles.choices}>
          <legend className={styles.fieldLabel}>Companies (choose none for every company)</legend>
          {companies.map((c) => (
            <label key={c.id} className={styles.choice}>
              <input
                type="checkbox"
                checked={chosen.includes(c.id)}
                onChange={(e) => setChosen(e.target.checked ? [...chosen, c.id] : chosen.filter((other) => other !== c.id))}
              />
              {c.name}
            </label>
          ))}
        </fieldset>
      )}
      <div className={styles.formActions}>
        <button type="submit" className={styles.primaryButton} disabled={saving}>
          {saving ? "Saving…" : label}
        </button>
        {cancel && (
          <button type="button" className={styles.quietButton} onClick={cancel}>
            Cancel
          </button>
        )}
      </div>
      {error && (
        <p className={styles.formProblem} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
