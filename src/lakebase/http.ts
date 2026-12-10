/**
 * fetch with retries for the token and credential calls.
 *
 * Retries network errors, 408, 429 and 5xx (Lakebase and OIDC occasionally answer
 * 503 TEMPORARILY_UNAVAILABLE). Other failures, such as 401 or 403, are not transient and
 * throw immediately with the response body.
 */
export class HttpError extends Error {
  constructor(
    readonly operation: string,
    readonly status: number,
    readonly body: string,
  ) {
    super(`${operation} failed with ${status}: ${body}`);
  }
}

export type FetchFn = typeof fetch;

export const DEFAULT_RETRY_DELAYS_MS = [1000, 2000, 4000, 8000];

export async function fetchWithRetry(
  operation: string,
  url: string,
  init: RequestInit,
  options: { fetchFn?: FetchFn; retryDelaysMs?: number[]; timeoutMs?: number } = {},
): Promise<Response> {
  const fetchFn = options.fetchFn ?? fetch;
  const delays = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const timeoutMs = options.timeoutMs ?? 30_000;

  for (let attempt = 0; ; attempt++) {
    const canRetry = attempt < delays.length;
    let response: Response;
    try {
      response = await fetchFn(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      if (!canRetry) throw err;
      await sleep(delays[attempt]);
      continue;
    }
    if (response.ok) return response;
    const body = await response.text();
    if (canRetry && (response.status === 408 || response.status === 429 || response.status >= 500)) {
      await sleep(delays[attempt]);
      continue;
    }
    throw new HttpError(operation, response.status, body);
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A value with an expiry, refreshed `skewMs` before it expires. Concurrent callers share one refresh. */
export class CachedValue<T> {
  private value?: T;
  private expiresAt = 0;
  private inFlight?: Promise<T>;

  constructor(
    private readonly load: () => Promise<{ value: T; expiresAt: number }>,
    private readonly skewMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  async get(): Promise<T> {
    if (this.value !== undefined && this.now() < this.expiresAt - this.skewMs) return this.value;
    this.inFlight ??= this.load()
      .then(({ value, expiresAt }) => {
        this.value = value;
        this.expiresAt = expiresAt;
        return value;
      })
      .finally(() => {
        this.inFlight = undefined;
      });
    return this.inFlight;
  }

  invalidate(): void {
    this.value = undefined;
    this.expiresAt = 0;
  }
}
