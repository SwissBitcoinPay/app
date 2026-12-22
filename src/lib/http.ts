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
