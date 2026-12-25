# 0007. Fetch each company's whole job list; filter users' searches locally

Status: accepted, 2026-12-25

## Context

Users save searches ("Systems Engineer" at Airbnb). Each search could be sent to the company's site, or every job could be collected and searches applied here. On 2026-12-25 Airbnb's list with every filter emptied was 194 jobs on 20 pages; Dropbox's Greenhouse board returns all 82 jobs in one response.

## Decision

A run fetches a company's whole list once a day. Saved searches are filters over the collected jobs: every word of the query in the title, team or location, ignoring case and accents.

## Consequences

- One run per company a day serves every user; requests to a company don't grow with users (Airbnb: 20 requests, about 40 seconds at the polite 2-second gap).
- Users never cause requests to another site, which removes a way to abuse the server.
- A new search has results, and history, at once.
- Search matching is one rule we own and test, the same for every platform, instead of each site's own search (Airbnb's is loose: none of the 13 results for "Systems Engineer" had that title).
- A company too large to fetch whole would need a scope filter in its payload (one country, one department), set when you set it up.
