# Job tracker: "Companies I Follow" (notes to pick up later)

Status: **planned** as **Job Tracker**, this repository (first called "Companies I Follow", a project inside `discount-tracker`'s site). The plan is [2026-12-25-job-tracker-plan.md](2026-12-25-job-tracker-plan.md), and it supersedes these notes where they differ. Written 2026-12-24 in `discount-tracker` at the end of the first conversation about it, with the design discussion of 2026-12-25 below; moved here 2026-12-25.

## The idea

A third portfolio project in `web/`, listed after the Dividend Calculator, called **"Companies I Follow"**. Once a day it asks company careers sites for the jobs that match a saved search, stores the results, and shows what changed since the last check: which jobs are new and which were taken down.

The first company is **Airbnb**, with this search:

- Search text: `Systems Engineer`
- Where you work: `united-states`
- Work flexibility: `live-and-work-anywhere`

Page in a browser: https://careers.airbnb.com/positions/?_search_input=Systems%20Engineer&_where_you_work=united-states&_workplace_type=live-and-work-anywhere

## The request (tested from the PC, it works)

The site runs WordPress with the FacetWP plugin. The page loads its job list by sending a JSON **POST to the page URL itself**:

```
POST https://careers.airbnb.com/positions/?_search_input=Systems%20Engineer&_where_you_work=united-states&_workplace_type=live-and-work-anywhere
Content-Type: application/json
User-Agent: Mozilla/5.0
```

Body:

```json
{"action":"facetwp_refresh","data":{"facets":{"jobs_total":[],"search_input":"Systems Engineer","departments":[],"where_you_work":["united-states"],"workplace_type":["live-and-work-anywhere"],"jobs_pager":[],"jobs_sort":[],"jobs_pagination":[]},"frozen_facets":{"search_input":"soft"},"http_params":{"get":{"_search_input":"Systems%20Engineer","_where_you_work":"united-states","_workplace_type":"live-and-work-anywhere"},"uri":"positions","url_vars":[],"lang":"en"},"template":"wp","extras":{"sort":"default"},"soft_refresh":0,"is_bfcache":1,"first_load":0,"paged":1}}
```

What we found:

- **Use the page URL, not the REST endpoint.** `POST https://careers.airbnb.com/wp-json/facetwp/v1/refresh` with the same body returns `{"template":"FacetWP was unable to auto-detect the post listing"}`. The page uses FacetWP's `wp` template, and for that template the request has to go to the page itself.
- **No cookies, nonce or sign-in needed.** A plain POST got HTTP 200 and about 49 KB of JSON.
- **Results come 10 per page.** `settings.pager` in the response gives `{"page":1,"per_page":10,"total_rows":13,"total_pages":2}`. To get everything, repeat the request with `"paged":2`, and so on up to `total_pages`.
- **The jobs are HTML inside the JSON.** `template` holds the rendered page. Each job is an `<li class="inner-grid ...">` with:
  - a link `https://careers.airbnb.com/positions/<ID>/` whose text is the job title
  - spans for the team (for example `Engineering`), the work flexibility (`Live and Work Anywhere`) and the location (`United States`)
- **Each job has a stable numeric ID** in its link. Comparing today's set of IDs with yesterday's shows which jobs are new and which were removed.
- **The search is loose.** `"frozen_facets":{"search_input":"soft"}` gives fuzzy matching: none of the 13 results is actually titled "Systems Engineer". If only exact title matches matter, filter after fetching.
- Titles contain HTML entities (`&#038;`, `&#8211;`) that need unescaping.

## What came back on 2026-12-24 (13 jobs)

Useful as a first snapshot and as test data.

| ID | Title | Team | Location |
|---|---|---|---|
| 8262769 | Staff Software Engineer, iOS Platform | Engineering | United States |
| 8129371 | Staff Machine Learning Engineer, Traffic Intelligence | Engineering | United States |
| 6757302 | Senior Staff Machine Learning Engineer, Data & Eval | Engineering | United States |
| 8238592 | Senior Staff Engineer, Guest & Host (Host Listings & Quality) | Engineering | United States |
| 8262812 | Senior Software Engineer, iOS Platform | Engineering | United States |
| 8411254 | Senior Machine Learning Engineer, Assistance Foundations | Engineering | United States |
| 8351417 | Senior Machine Learning Engineer, Relevance | Engineering | United States |
| 8065789 | Senior Machine Learning Engineer, Query Intelligence | Engineering | United States |
| 7955579 | Principal Machine Learning Engineer- LLM Fine-tuning and Optimization | Engineering | United States |
| 8238604 | Engineering Manager, Guest & Host – Insights Platform | Engineering | United States |
| 8438204 | Senior Manager, Global Investigations | Trust | San Francisco, United States |
| 8383877 | Senior Connectivity Partner Manager | Sales & Partnerships | United States |
| 8211765 | Lead Platform Manager, Tech Foundations | Product | United States |

## The test parser

The script used for the test, kept here because the temporary folder it ran from may be cleared. It reads saved responses and prints one line per job.

```python
import json, re, html, sys
for f in sys.argv[1:]:
    d = json.load(open(f, encoding="utf-8"))
    print(f, d["settings"]["pager"])
    for m in re.finditer(r'<li class="inner-grid.*?</li>', d["template"], re.S):
        li = m.group(0)
        a = re.search(r'href="([^"]+/positions/(\d+)/)"[^>]*>(.*?)</a>', li)
        spans = [html.unescape(s.strip()) for s in re.findall(r'<span[^>]*>\s*([^<]*?)\s*</span>', li)
                 if s.strip() and s.strip() != "&#x2022;"]
        print(f"  {a.group(2)} | {html.unescape(a.group(3))} | {spans}")
```

## Things to watch for

- **The page can change.** Parsing HTML breaks if Airbnb redesigns the page. If a run finds no jobs, or the response has no `settings.pager`, treat that as an error and log it. It must not be recorded as "every job was removed".
- **Be polite to the site.** One run a day, a few requests (one per page), no hammering.
- **Other companies will work differently.** Many use Greenhouse, Lever or Workday, which have their own (often cleaner, JSON) APIs. The design should allow one adapter per site rather than hard-coding FacetWP.

## Open questions for the planning session

1. **Where the code lives.** Probably like the Dividend Calculator: its own database (for example `jobs.db`, private and gitignored), a daily systemd timer on the server (like `dividend-refresh.timer`), and a page under the portfolio in `web/`. Or should the fetch live in `ingest/` (Python) instead?
2. **Public or private.** Should the page be public on pastdiscounts.com, or behind the existing Google sign-in like the holdings?
3. **What the page shows.** Current open jobs, a history of added and removed jobs per day, how long each job stayed open?
4. **Notifications.** Is seeing changes on the page enough, or should a new job also send an email or other alert?
5. **Saved searches.** Should searches (company, search text, filters) be editable on the site, or kept in a config file to start with?
6. **Exact match.** Keep Airbnb's loose matches, or only keep titles that contain "Systems Engineer"?

## Design discussion (2026-12-24 to 2026-12-25)

What we settled on in conversation, before the formal plan. The plan in `docs/updates/` supersedes this where they differ.

### Settings in the database, parsing in code

Dropbox shows why: its jobs are on Greenhouse, where a plain `GET https://boards-api.greenhouse.io/v1/boards/dropbox/jobs` returns clean JSON (82 jobs on 2026-12-24, all at once, no paging, no server-side search). Airbnb needs a FacetWP POST, pages of 10, and HTML inside JSON. So:

- **Code holds a few "source kinds"**, one per careers platform: `facetwp` (Airbnb), `greenhouse` (Dropbox), later Lever, Ashby, Workday. Each kind knows how to request, page and parse.
- **The database holds the settings**: which kind, URL, payload, filters. A new company on a known platform is a new row; a new platform is one new kind in code.
- **Review before a search runs daily**: `draft` → test (fetch and parse, save nothing, show the jobs) → `active`. A search that fails or suddenly finds 0 jobs goes to `broken` instead of recording every job as removed. The first active run is the starting point, not "13 new jobs".
- **Locked down**: only the owner (Google sign-in) can add or test searches, each kind accepts only its own hosts, and only `https`, so the server can't be pointed at arbitrary URLs.

### An ETL pipeline with a status per run

| Stage | Table | One row per |
|---|---|---|
| Schedule | `runs` | search per day: status, attempts, errors, counts |
| Extract | `raw_responses` | page fetched: body, HTTP code, time, hash |
| Transform | `run_jobs` | job seen in that run, parsed |
| Load | `jobs` | job ever seen: first seen, last seen, removed on |

Run status: `queued → fetched → parsed → loaded`, with `fetch_failed`, `parse_failed`, and `dead_letter` after N attempts. No "error-insert": a load is one transaction. Only fully successful runs can mark jobs removed. One run per search per day. Raw responses kept 90 days, so a fixed parser can re-read old days.

### Enterprise patterns on purpose (it's a portfolio)

The portfolio exists to show enterprise skills, so the design shows real patterns at the right size, with the trade-offs written down. Résumé-driven overkill (Kafka, Kubernetes on one VPS) counts against you with senior reviewers.

- **Postgres** for this project (migrations, JSONB, row locking). Past Discounts and the Dividend Calculator stay on SQLite. Check the VPS's memory first: Postgres wants roughly 100–200 MB.
- **Separate workers, with the queue in Postgres**: a scheduler (timer) adds `queued` runs; fetcher, parser and loader are separate services that claim work with `SELECT … FOR UPDATE SKIP LOCKED`, wake each other with `LISTEN/NOTIFY`, retry with backoff and send repeated failures to `dead_letter`. Each deploys and restarts on its own. No message broker.
- **Observability**: structured logs, a health check per worker, `runs` as the audit trail.
- **ADRs** (architecture decision records) for the main choices, and a page about how it's built, showing live run status.
- **Privacy**: a public list of which companies you're watching tells your current employer you're looking. Possibly make the pipeline public and keep the searches private.

### Reuse for later ETL projects

Asked 2026-12-25: another project may want its own ETL pipeline. Split the generic part (queue, claim, retry, dead letter, notify, run log, worker loop) from the job-specific part (sources, parsers, jobs tables), so a second pipeline reuses the engine and adds only its own stages. One Postgres server with **one database per project** (separate roles, separate backups, dropped independently) rather than a server per project; a separate server only if a project needs isolation or scale.

## How to resume

Open a new Claude Code session in this repo, point it at this file (`docs/job-tracker.md`), and run `/cc-feature` to plan "Companies I Follow".
