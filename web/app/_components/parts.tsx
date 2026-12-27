// Small pieces the views share.
import type { CompanyOption } from "@/core/application/jobsUseCases";
import styles from "./jobs.module.css";

/** Before the first answer: loading, or what went wrong and the way out of it. */
export function Waiting({
  what,
  error,
  retry,
  label = "Try again",
}: {
  what: string;
  error: string | null;
  retry: () => void;
  label?: string;
}) {
  if (!error) return <p className={styles.empty}>Loading {what}…</p>;
  return (
    <div className={styles.problem} role="alert">
      <p>
        Couldn&rsquo;t load {what}. {error}
      </p>
      <button type="button" className={styles.button} onClick={retry}>
        {label}
      </button>
    </div>
  );
}

/** Narrows a view to one company. Nothing to choose with one company, so then it isn't there. */
export function CompanySelect({
  companies,
  value,
  onChange,
}: {
  companies: CompanyOption[];
  value: number | null;
  onChange: (companyId: number | null) => void;
}) {
  if (companies.length < 2 && value === null) return null;
  return (
    <label className={styles.selectLabel}>
      Company
      <select
        className={styles.select}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
      >
        <option value="">Every company</option>
        {companies.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** A link from a careers site, or just its text when there's no safe address. */
export function JobTitle({ title, url }: { title: string; url: string | null }) {
  if (!url) return <>{title}</>;
  return (
    <a href={url} className={styles.jobLink} rel="noreferrer">
      {title}
    </a>
  );
}
