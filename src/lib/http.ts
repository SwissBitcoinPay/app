/** A request given up past its time (withTimeout). Its `cause`: the platform's own error. */
export class TimeoutError extends Error {
  constructor(cause: unknown) {
    super("No answer in time", { cause });
    this.name = "TimeoutError";
  }
}

/**
 * `request`, given the signal that aborts it past `timeoutMs`: it then rejects with a TimeoutError,
 * never the platform's own error of an abort. Its other failures reject as they are.
 */
export async function withTimeout<T>(
  timeoutMs: number,
  request: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await request(controller.signal);
  } catch (error) {
    throw late ? new TimeoutError(error) : error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * An answer that is an HTTP error. `code` its status, a number the journal keeps
 * (describeError); `retryAfterMs` how long it asked to wait before the next request (its
 * `Retry-After`: parseRetryAfter), null when it did not say. Its message, its status only.
 */
export class HttpStatusError extends Error {
  readonly code: number;
  readonly retryAfterMs: number | null;

  constructor(status: number, retryAfterMs: number | null = null) {
    super(`HTTP ${status}`);
    this.name = "HttpStatusError";
    this.code = status;
    this.retryAfterMs = retryAfterMs;
  }
}

/** An HTTP-date (RFC 9110, IMF-fixdate): "Sun, 06 Nov 1994 08:49:37 GMT". */
const HTTP_DATE = /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/;

/**
 * How long a `Retry-After` header asks to wait, in ms from `now`: whole seconds, or an HTTP-date.
 * Null when there is none, or it is out of shape, or past. Untrusted: the caller bounds it.
 */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | null {
  if (value === null) return null;
  const text = value.trim();
  if (/^\d{1,9}$/.test(text)) return Number(text) * 1000;
  if (!HTTP_DATE.test(text)) return null;
  const at = Date.parse(text);
  return Number.isNaN(at) || at < now ? null : at - now;
}

/**
 * The HttpStatusError of `response` (its status, its `Retry-After`), to throw when it is not a
 * success.
 */
export function httpStatusError(response: Response): HttpStatusError {
  return new HttpStatusError(
    response.status,
    parseRetryAfter(response.headers?.get("Retry-After") ?? null)
  );
}

/** Options of a GET (getWithTimeout). */
export type GetOptions = {
  /**
   * Refuse to follow a redirect: the answer must come from `url` itself. Asked of fetch
   * (`redirect: "error"`: browsers and expo/fetch, the app's fetch on iOS and Android, honour it),
   * and checked on the response (`redirected`) for a fetch that followed it all the same.
   */
  noRedirect?: boolean;
  /** The `Accept` header: JSON when not said. */
  accept?: string;
};

/**
 * GET `url` asking for JSON (or `accept`), then `read` the response. Past `timeoutMs` the request is aborted and
 * the call rejects (TimeoutError): the timeout also covers the body, which `read` reads (awaited
 * here).
 */
export async function getWithTimeout<T>(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  read: (response: Response) => Promise<T>,
  { noRedirect = false, accept = "application/json" }: GetOptions = {}
): Promise<T> {
  return withTimeout(timeoutMs, async (signal) => {
    const response = await fetchImpl(url, {
      headers: { Accept: accept },
      signal,
      ...(noRedirect ? { redirect: "error" as const } : {})
    });
    if (noRedirect && response.redirected === true) throw new Error("Redirected");
    return read(response);
  });
}
