# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Engineers who interview** (hiring managers, senior engineers), coming from the portfolio. They want to see a real system doing real work, and how it's built.
- **Job seekers**, with an account and saved searches. Every few days they glance at what's new for them.
- **The owner**, who reviews company requests and sets companies up (phase 6).

## Product Purpose

Job Tracker (https://jobs.carlcastillo.dev) records every job on companies' careers sites once a day, and shows what appeared and what was taken down. Success: a job seeker sees what's new in five seconds, and a visitor understands within a minute that a scheduled, retried, multi-stage pipeline produced every row.

## Positioning

A careers page shows today's openings. This shows what changed since yesterday, and shows its own workings: every run, how long each stage took, and what failed.

## Operating Context

- Four public pages: **Changes** (`/`), **Jobs** (`/jobs`), **Companies** (`/companies`), **Pipeline** (`/pipeline`).
- With an account (Google sign-in): **My searches** (`/searches`), **Account** (`/account`), and asking for a company on Companies. **Privacy** (`/privacy`) is public.
- The pipeline runs at 7:30 AM Eastern. One company is followed, Airbnb (194 open jobs on 2026-12-26).
- Ranges to design for: 1 to 20 companies, 10 to 300 open jobs each, 0 to 20 changes a day, 0 to 3 searches a person.

## Capabilities and Constraints

- A company's first day is its starting point: those jobs are open, not "added", and how long they've been open is a minimum ("5+").
- A day without a check is "Not checked", never "No changes". A failed run can't make jobs look closed.
- Searching matches job titles only: every word must start a word of the title, ignoring case and accents.
- A removed job isn't linked, because its posting is gone.
- "New" in a saved search means since the last visit, not since yesterday.
- A company request is read by the owner. The site never fetches what a visitor typed.
- Failures are shown in words chosen for the page. What the server recorded isn't published.

## Brand Commitments

- Name: **Job Tracker**. One line at the top leads back to Carl Castillo's portfolio.
- It looks like the other portfolio sites ("The Price Ledger", `DESIGN.md`).
- Voice: plain, factual, candid about limits. Not affiliated with any company shown.

## Evidence on Hand

Real companies, real runs, real durations. No sample data, user counts or testimonials.

## Product Principles

1. **What changed comes first.**
2. **Say what isn't known.** A missed check, a minimum, a failure: each is said where it matters.
3. **The pipeline is part of the product.** Its failures are as public as its successes.
4. **Searches are private; job postings are public.** The site asks for an account only where it needs one, and deleting it is one button and one confirmation.

## Accessibility & Inclusion

WCAG 2.2 AA. Everything works by keyboard and on a phone, nothing is conveyed by color alone, and light and dark follow the system.
