// Where each page and API route lives. Pages and the browser's fetches build their
// links from here; tests/lib/links.test.ts fails on a path written by hand.

/** Changes: what each day added and removed. */
export const HOME = "/";
export const JOBS_PAGE = "/jobs";
export const COMPANIES_PAGE = "/companies";
export const PIPELINE_PAGE = "/pipeline";
/** Your saved searches. Signed out, it asks you to sign in. */
export const SEARCHES_PAGE = "/searches";
export const ACCOUNT_PAGE = "/account";
export const SIGN_IN_PAGE = "/sign-in";
export const PRIVACY_PAGE = "/privacy";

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

/** My searches, with the form filled in from a search on the Jobs page. */
export const searchesHref = ({ query, companyId }: JobsView) => withQuery(SEARCHES_PAGE, jobsParams({ query, companyId }));

/** The sign-in page, then back to `next`, one of this site's pages. */
export const signInHref = (next: string) => withQuery(SIGN_IN_PAGE, { next });

/** Why a sign-in didn't work: the sign-in page says it in words. */
export type SignInProblem = "cancelled" | "failed" | "unavailable";
export const signInFailedHref = (error: SignInProblem, next: string | null = null) => withQuery(SIGN_IN_PAGE, { error, next });

const RETURN_PAGES = new Set([HOME, JOBS_PAGE, COMPANIES_PAGE, PIPELINE_PAGE, SEARCHES_PAGE, ACCOUNT_PAGE, PRIVACY_PAGE]);
const NO_SITE = "https://site.invalid";
const MAX_RETURN = 500;

/**
 * Where to go after signing in: the path asked for if it's one of this site's pages, else
 * My searches. It comes from an address anyone can write, so it must never lead elsewhere.
 */
export function returnPath(asked: string | null): string {
  if (!asked?.startsWith("/") || asked.length > MAX_RETURN || !URL.canParse(asked, NO_SITE)) return SEARCHES_PAGE;
  const { origin, pathname, search } = new URL(asked, NO_SITE);
  return origin === NO_SITE && RETURN_PAGES.has(pathname) ? pathname + search : SEARCHES_PAGE;
}

/** GET: the last 30 days, and how the latest check went. */
export const changesApi = (companyId: number | null) => withQuery("/api/changes", { company: companyId });
/** GET: open or removed jobs that match. */
export const jobsApi = (view: JobsView) => withQuery("/api/jobs", jobsParams(view));
/** GET: every company followed. */
export const COMPANIES_API = "/api/companies";
/** GET: the pipeline's latest day and its recent runs. */
export const RUNS_API = "/api/runs";

/** GET: sends the browser to Google, then back to `next`. */
export const SIGN_IN_WITH_GOOGLE = "/api/auth/google";
export const signInWithGoogle = (next: string) => withQuery(SIGN_IN_WITH_GOOGLE, { next });
/** Where Google sends the browser back; under SIGN_IN_WITH_GOOGLE, so the sign-in cookie reaches it. */
export const GOOGLE_CALLBACK = "/api/auth/google/callback";
/** POST, from a form: signs this browser out, or every one. */
export const SIGN_OUT = "/api/auth/sign-out";
export const SIGN_OUT_EVERYWHERE = "/api/auth/sign-out?everywhere=1";

/** GET: who's signed in. DELETE: deletes the account. */
export const ME_API = "/api/me";
/** GET: your searches and what they match. POST: saves one. */
export const MY_SEARCHES_API = "/api/me/searches";
/** PUT: changes one of your searches. DELETE: removes it. */
export const mySearchApi = (id: number) => withQuery(MY_SEARCHES_API, { id });
/** GET: the companies you've asked for. POST: asks for one. */
export const MY_REQUESTS_API = "/api/me/requests";
