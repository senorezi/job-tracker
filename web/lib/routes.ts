// Where each page and API route lives. Pages and the browser's fetches build their
// links from here; tests/lib/links.test.ts fails on a path written by hand.

/** Changes: what each day added and removed. */
export const HOME = "/";
export const JOBS_PAGE = "/jobs";
export const COMPANIES_PAGE = "/companies";
export const PIPELINE_PAGE = "/pipeline";

/** The portfolio site this project belongs to; the slim line at the top links to it. */
export const PORTFOLIO_URL = "https://carlcastillo.dev";

export const CODE_URL = "https://github.com/senorezi/job-tracker";

/** A decision record, by file name. tests/lib/routes.test.ts checks that each one linked exists. */
export const decisionUrl = (file: string) => `${CODE_URL}/blob/main/docs/adr/${file}`;

const withQuery = (path: string, params: Record<string, string | number | null | undefined>) => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== "") query.set(key, String(value));
  }
  return query.size > 0 ? `${path}?${query}` : path;
};

/** Which jobs the Jobs page shows. The page's address and the API take the same parameters. */
export type JobsView = { query?: string; companyId?: number | null; removed?: boolean };

const jobsParams = ({ query, companyId, removed }: JobsView) => ({
  q: query?.trim(),
  company: companyId,
  removed: removed ? 1 : null,
});

export const changesHref = (companyId: number | null) => withQuery(HOME, { company: companyId });
export const jobsHref = (view: JobsView) => withQuery(JOBS_PAGE, jobsParams(view));

/** GET: the last 30 days, and how the latest check went. */
export const changesApi = (companyId: number | null) => withQuery("/api/changes", { company: companyId });
/** GET: open or removed jobs that match. */
export const jobsApi = (view: JobsView) => withQuery("/api/jobs", jobsParams(view));
/** GET: every company followed. */
export const COMPANIES_API = "/api/companies";
/** GET: the pipeline's latest day and its recent runs. */
export const RUNS_API = "/api/runs";
