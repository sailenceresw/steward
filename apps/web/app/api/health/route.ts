import { getAdapters, loadConfig } from "@steward/adapters";
import { handle, ok } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const c = loadConfig();
  const a = c.coingeckoApiKey ? getAdapters() : null;
  return ok({
    coingecko: !!c.coingeckoApiKey,
    anthropic: !!c.ai,
    ai: c.ai ? { route: c.ai.route, model: c.ai.model } : null,
    model: c.model,
    jupiterKey: !!c.jupiterApiKey,
    store: a?.store.kind ?? null,
    liveEnabled: c.enableLive,
    cacheHits: a?.coingecko.cache.hits ?? 0,
    coingeckoCalls: a?.coingecko.calls ?? 0,
  });
});
