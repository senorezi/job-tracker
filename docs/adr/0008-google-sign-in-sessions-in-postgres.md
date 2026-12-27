# 0008. Sign in with Google; sessions in Postgres

Status: accepted, 2026-12-26

## Context

Anyone may have an account, to save searches and ask for companies. Something has to prove who they are, and something has to remember them between requests. The Dividend Tracker, a sibling project, signs in one owner and keeps the session in a signed cookie, with nothing stored.

## Decision

Google proves who someone is (the code flow with PKCE, a state and a nonce). A user is Google's id for the account, not an email address. A session is a row in `accounts.sessions`: the browser's cookie holds a random 32-byte token, and the row holds its SHA-256.

## Consequences

- There are no passwords to hash, reset or leak, and no email-sending service to run.
- People without a Google account can't have one here. The public pages don't need one.
- "Sign out everywhere" and deleting an account work at once, because the server can delete the rows. A signed cookie would stay valid until it ran out.
- Every request about a person costs one indexed lookup, which is nothing at this size.
- A copy of the database, such as a backup, can't sign anyone in. It does hold emails, so backups stay readable by one account only.
- The website, which only read until now, needs to write. Its database role may write the account, session, search and request tables and nothing the pipeline collected, and its connections stay read-only unless the code asks to write.
- Signing in needs Google's settings. Without them it's hidden, and the rest of the site works.
