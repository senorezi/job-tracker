import { useCallback, useEffect, useState } from "react";

/** An answer that isn't a success. Its message is the API's own, written for a reader. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => null);
  if (!res.ok || body === null) throw new ApiError(res.status, body?.error ?? "The site didn’t answer as expected.");
  return body as T;
}

/** What to tell a reader. The browser's own message for a lost connection ("Failed to fetch") helps nobody. */
const inWords = (err: Error) => (err instanceof ApiError ? err.message : "The site couldn’t be reached. Check your connection.");

export type Sent<T> = { body: T; error: null } | { body: null; error: string; status: number | null };

/** Sends a change to the site's API. Never throws: what went wrong is in the answer. */
export async function sendJson<T>(method: "POST" | "PUT" | "DELETE", url: string, body?: unknown): Promise<Sent<T>> {
  try {
    const init = body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
    return { body: await request<T>(url, { method, ...init }), error: null };
  } catch (err) {
    return { body: null, error: inWords(err as Error), status: err instanceof ApiError ? err.status : null };
  }
}

type State<T> = { url: string; attempt: number; body: T | null; error: string | null; status: number | null };

/**
 * GETs JSON from the site's API. While a new address loads, `body` is still the last one's
 * and `loading` is true, so a page can dim what it shows instead of emptying it.
 */
export function useJson<T>(url: string) {
  const [state, setState] = useState<State<T>>({ url: "", attempt: 0, body: null, error: null, status: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    request<T>(url, { signal: controller.signal }).then(
      (body) => setState({ url, attempt, body, error: null, status: 200 }),
      (err: Error) => {
        if (controller.signal.aborted) return;
        setState({ url, attempt, body: null, error: inWords(err), status: err instanceof ApiError ? err.status : null });
      },
    );
    return () => controller.abort();
  }, [url, attempt]);

  const loading = state.url !== url || state.attempt !== attempt;
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { body: state.body, error: loading ? null : state.error, status: loading ? null : state.status, loading, retry };
}
