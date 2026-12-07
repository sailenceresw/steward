/** Cache-aside store with per-entry TTL and in-flight de-duplication. */
export class TtlCache {
  private entries = new Map<string, { at: number; ttl: number; value: unknown }>();
  private inflight = new Map<string, Promise<unknown>>();
  hits = 0;
  misses = 0;

  async getOrLoad<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<{ value: T; cachedAt: number }> {
    const hit = this.entries.get(key);
    // The stricter of the stored and the asked-for TTL wins, so a caller that needs fresh data never gets an older entry.
    if (hit && Date.now() - hit.at < Math.min(hit.ttl, ttlMs)) {
      this.hits++;
      return { value: hit.value as T, cachedAt: hit.at };
    }
    const pending = this.inflight.get(key);
    if (pending) {
      const value = (await pending) as T;
      return { value, cachedAt: this.entries.get(key)?.at ?? Date.now() };
    }
    this.misses++;
    const p = load();
    this.inflight.set(key, p);
    try {
      const value = await p;
      const at = Date.now();
      this.entries.set(key, { at, ttl: ttlMs, value });
      if (this.entries.size > 5000) this.prune();
      return { value, cachedAt: at };
    } finally {
      this.inflight.delete(key);
    }
  }

  private prune() {
    const now = Date.now();
    for (const [k, v] of this.entries) if (now - v.at >= v.ttl) this.entries.delete(k);
  }
}
