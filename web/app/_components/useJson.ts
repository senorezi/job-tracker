import { useCallback, useEffect, useState } from "react";

/** The API's 404: what the address asks for doesn't exist, so trying again won't help. */
class Missing extends Error {}

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  const body = await res.json().catch(() => null);
  if (res.status === 404 && body?.error) throw new Missing(body.error);
  if (!res.ok || body === null) throw new Error(body?.error ?? "The site didn’t answer as expected.");
  return body as T;
}

type State<T> = { url: string; attempt: number; body: T | null; error: string | null; missing: boolean };

/**
 * GETs JSON from the site's API. While a new address loads, `body` is still the last one's
 * and `loading` is true, so a page can dim what it shows instead of emptying it.
 */
export function useJson<T>(url: string) {
  const [state, setState] = useState<State<T>>({ url: "", attempt: 0, body: null, error: null, missing: false });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getJson<T>(url, controller.signal).then(
      (body) => setState({ url, attempt, body, error: null, missing: false }),
      (err: Error) => {
        if (controller.signal.aborted) return;
        // The browser's own message for a lost connection ("Failed to fetch") helps nobody.
        const error = err instanceof TypeError ? "The site couldn’t be reached. Check your connection." : err.message;
        setState({ url, attempt, body: null, error, missing: err instanceof Missing });
      },
    );
    return () => controller.abort();
  }, [url, attempt]);

  const loading = state.url !== url || state.attempt !== attempt;
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { body: state.body, error: loading ? null : state.error, missing: state.missing, loading, retry };
}
