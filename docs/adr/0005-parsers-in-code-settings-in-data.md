# 0005. Parsers in code, settings in data

Status: accepted, 2026-12-25

## Context

Adding a company should be a row, not a deploy. But careers sites differ: Airbnb's (FacetWP) returns HTML inside JSON, ten jobs a page; Dropbox's (Greenhouse) returns every job as JSON in one response.

## Decision

A **source kind** is code: one module per platform that builds the requests, reads the pages and returns jobs with the total the source reports. A **company** is data: its source kind, URL and payload. Adding a company on a known platform is a row; adding a platform is a module with tests.

Storing CSS selectors or JSON paths in rows was turned down: fragile, untestable, and a row that says what to parse is a row that can say what to fetch.

## Consequences

- Each platform's parser is tested against saved real responses.
- The workers enforce each kind's allowed hosts (https only, no IP addresses, ports or credentials) whatever a row says, so a bad row can't point the server at an internal address.
