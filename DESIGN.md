---
name: Job Tracker
description: Which jobs companies opened and closed, checked every morning.
colors:
  page: "#f9f9f9"
  surface: "#ffffff"
  ink: "#191919"
  ink-muted: "#666666"
  gridline: "#e7e7e7"
  hairline: "rgba(11, 11, 11, 0.1)"
  wash: "rgba(11, 11, 11, 0.05)"
  ledger-blue: "#257de0"
  page-dark: "#0b0b0b"
  surface-dark: "#191919"
  ink-dark: "#efefef"
  ink-muted-dark: "#9c9c9c"
  gridline-dark: "#303030"
  hairline-dark: "rgba(255, 255, 255, 0.1)"
  wash-dark: "rgba(255, 255, 255, 0.06)"
  ledger-blue-dark: "#338ced"
typography:
  headline: { fontFamily: "system-ui, -apple-system, \"Segoe UI\", sans-serif", fontSize: "24px", fontWeight: 600 }
  title: { fontFamily: "system-ui, -apple-system, \"Segoe UI\", sans-serif", fontSize: "16px", fontWeight: 600 }
  body: { fontFamily: "system-ui, -apple-system, \"Segoe UI\", sans-serif", fontSize: "14px", fontWeight: 400 }
  label: { fontFamily: "system-ui, -apple-system, \"Segoe UI\", sans-serif", fontSize: "13px", fontWeight: 400 }
  caption: { fontFamily: "system-ui, -apple-system, \"Segoe UI\", sans-serif", fontSize: "12px", fontWeight: 400 }
rounded: { sm: "6px", md: "8px", lg: "12px", full: "999px" }
spacing: { xs: "4px", sm: "8px", md: "12px", lg: "16px", xl: "24px", 2xl: "40px" }
---

# Design System: Job Tracker

The portfolio's sites share one look, **"The Price Ledger"**: gray paper, thin rules, the device's own font, almost no color. Its full reference is [Dividend Tracker's DESIGN.md](https://github.com/senorezi/dividend-tracker/blob/main/DESIGN.md). This file records what applies here and the components this site adds. The styles are in `web/app/_components/jobs.module.css` and `web/app/globals.css`.

## Rules

- **No color for data.** The other sites have charts and series colors; this one has rows. Ledger Blue marks keyboard focus and nothing else.
- **No status colors.** A failure is said in words, in Ink at weight 500. No red and no green.
- **What's new is strong, what's gone steps back.** Added jobs are Ink at 500. Removed ones are Pencil Gray at 400, and not links.
- **Links in text** are Ink with a Pencil Gray underline, because Ledger Blue is under 4.5:1 as small text. A job's title reads as text and underlines on hover.
- **Flat.** Cards have a hairline and no shadow. Only the pressed side of the segmented toggle has one.
- **Tabular figures** wherever numbers line up. Sizes stay between 12 and 16px, apart from the 24px page title.
- **Every color has a dark pair**, and the system setting picks.

## Layout

The byline, then a column of at most 1120px from the window's left edge, with 24px side padding and 40px above. Header, tabs, an optional filter row, then cards 16px apart. Under 720px, columns stack; tables scroll sideways with their first column fixed.

## Components

### Tabs
Links under the title, so every view has an address. 14px; the current one is Ink at 600 over a 2px rule.

### Change row
A day is one ledger row: its date in the margin (168px), what happened beside it. Each change is a tag (**Added**, **Reopened**, **Changed**, **Removed**), the title, then the company and location in 13px Pencil Gray. A removed job adds how long it was open, and a changed one what it said before. Days without changes collapse into one quiet line ("Dec 15–16 · No changes"), and so do days nobody checked ("Not checked"). Over 20 changes in a day, the rest wait behind **Show N more**.

### Pipeline row (signature)
Schedule → Fetch → Parse → Load as one row of four, joined by thin drawn arrows: the stage in 13px Pencil Gray, its time in 16px/600, what it handled in 13px. A failed stage says "Failed", and a stage never reached shows a dash and "not reached". On a phone the four stack, with the arrows pointing down. It never moves.

### Sortable table
Each heading is a button; the sorted one turns Ink with a drawn 8px triangle on its outer side, and carries `aria-sort`. Missing values are a dash and sort last. Titles wrap, never cut off.

### Filters
Search field, Open / Removed toggle and company select, 36px tall with a 1px Pencil Gray border and 8px corners. The company select appears once there are two companies. The address follows the filters.

### Quiet button
Card White, 1px Pencil Gray border, 8px corners, 36px, Wash on hover: **Show all**, **Clear the filters**, **Try again**.

### Filled button
Ink with Card White text, 36px, 8px corners: the one action that finishes a form (**Save search**, **Send request**). At most one in a form. Everything else is a quiet button.

### Form
At most 640px wide, fields 16px apart, each under its 13px Pencil Gray label. Fields share a row while each has 200px. What went wrong is a problem line under the button, and what worked is one sentence in Ink at 500, announced to screen readers.

### Saved search
A card per search: its words as the title, its companies in 13px Pencil Gray, **Edit** and **Remove** at the right. Then "**2 new** since your last visit", the days with changes as change rows, and the open jobs behind **Show all N open jobs**. Editing, and the question before removing, happen inside the card, never in a dialog.

### Account links
At the right of the page title: **Sign in**, or "Ada's account" and **Sign out**. The My searches tab comes last, so no other tab moves when it appears.

### Reading page
Privacy: one card of at most 760px, lines of at most 62ch, 14px at 1.6.

### Problem line
A failed load: Ink on a Wash tint with a hairline, what went wrong, and the button that gets you out of it.

### Method disclosure
"How it works": a hairline-bordered `<details>`, closed by default, each stage with one link to the decision behind it.
