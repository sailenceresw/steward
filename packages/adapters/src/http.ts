/** Sliding-window rate limiter shared by every call to one provider. */
export class RateLimiter {
  private stamps: number[] = [];
  private queue: Promise<void> = Promise.resolve();
  private pauseUntil = 0;

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /** Makes every caller wait until this time, used when a provider says to back off. */
  backoffUntil(t: number) {
    this.pauseUntil = Math.max(this.pauseUntil, t);
  }

  acquire(): Promise<void> {
    const next = this.queue.then(async () => {
      for (;;) {
        const now = Date.now();
        if (now < this.pauseUntil) {
          await sleep(this.pauseUntil - now);
          continue;
        }
        this.stamps = this.stamps.filter((t) => now - t < this.windowMs);
        if (this.stamps.length < this.max) {
          this.stamps.push(now);
          return;
        }
        await sleep(this.windowMs - (now - this.stamps[0]) + 5);
      }
    });
    this.queue = next.catch(() => undefined);
    return next;
  }
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, Math.max(0, ms)));
}

/** Hides keys that ride in a URL: query keys and the Telegram bot token in the path. */
export function redactUrl(url: string) {
  return url.replace(/([?&](x_cg_pro_api_key|api-key)=)[^&]+/, "$1***").replace(/\/bot[^/]+\//, "/bot***/");
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
    readonly url: string,
  ) {
    super(`HTTP ${status} from ${redactUrl(url)}: ${body.slice(0, 300)}`);
  }
}

export async function fetchJson<T>(
  url: string,
  init: RequestInit & { limiter?: RateLimiter; retries?: number; timeoutMs?: number } = {},
): Promise<T> {
  const retries = init.retries ?? 4;
  let attempt = 0;
  for (;;) {
    await init.limiter?.acquire();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 20_000);
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: ctrl.signal });
    } catch (err) {
      clearTimeout(timer);
      if (attempt++ < retries) {
        await sleep(500 * 2 ** attempt);
        continue;
      }
      throw err;
    }
    clearTimeout(timer);
    if (res.ok) return (await res.json()) as T;
    const body = await res.text();
    const retryable = res.status === 429 || res.status >= 500;
    if (retryable && attempt++ < retries) {
      const reset = Number(res.headers.get("x-ratelimit-reset"));
      const retryAfter = Number(res.headers.get("retry-after"));
      let wait = 1000 * 2 ** attempt;
      if (res.status === 429 && reset > 1e9) wait = Math.max(wait, reset * 1000 - Date.now() + 250);
      else if (retryAfter > 0) wait = Math.max(wait, retryAfter * 1000);
      wait = Math.min(wait, 65_000);
      if (res.status === 429) init.limiter?.backoffUntil(Date.now() + wait);
      await sleep(wait);
      continue;
    }
    throw new HttpError(res.status, body, url);
  }
}

/** Runs async work over a list with a fixed number in flight. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}
