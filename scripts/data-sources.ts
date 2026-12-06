// Checks which Coingecko onchain sources the new guards can rely on, for three pools from the Results set.
// Usage: pnpm data-sources
// For each pool it reports how many trades /trades/range and /trades return for the last 1h and 24h,
// how many distinct trader addresses those trades hold, and what /liquidity_events returns for the last hour.
import "./_env";
import { getAdapters } from "@steward/adapters";
import { volumeConcentration } from "@steward/core";
import results from "../apps/web/data/results.json";

const NET = "solana";
const HOUR = 3_600_000;
const FRESH = 1_000; // cache for one second, so every run asks the API again
const MAX_PAGES = 10;
const cg = getAdapters().coingecko;
const unix = (ms: number) => Math.floor(ms / 1000);

// One pool with liquidity events in the last results run, one mid-cap and one large pool.
const picks = ["PANGEA", "ZEUS", "PNUT"];
const pools = picks.map((s) => results.rows.find((r) => r.symbol === s)).filter((r): r is (typeof results.rows)[number] => !!r);

type Trade = { attributes: { block_timestamp: string; tx_from_address: string } };
type Lev = { attributes: { block_timestamp: string; kind: string; volume_in_usd: string | null } };

const now = Date.now();
console.log(`Run at ${new Date(now).toISOString()}\n`);
for (const p of pools) {
  console.log(`${p.symbol} pool ${p.poolAddress}`);
  for (const [label, span] of [["1h", HOUR], ["24h", 24 * HOUR]] as const) {
    try {
      // Follow next_cursor up to MAX_PAGES pages of 300 trades.
      const list: Trade[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const r = await cg.get<{ data?: Trade[]; meta?: { next_cursor?: string | null } }>(
          `/onchain/networks/${NET}/pools/${p.poolAddress}/trades/range`,
          { from: unix(now - span), to: unix(now), token: p.mint, per_page: 300, cursor },
          FRESH,
        );
        list.push(...(r.json.data ?? []));
        cursor = r.json.meta?.next_cursor ?? undefined;
        pages++;
      } while (cursor && pages < MAX_PAGES);
      const ts = list.map((t) => Date.parse(t.attributes.block_timestamp)).sort((a, b) => a - b);
      const traders = new Set(list.map((t) => t.attributes.tx_from_address)).size;
      const covered = ts.length ? ((now - ts[0]) / HOUR).toFixed(1) : "0";
      console.log(
        `  trades/range ${label}: ${list.length} trades in ${pages} page(s), ${traders} unique traders, oldest returned ${covered}h ago${cursor ? `, stopped at ${MAX_PAGES} pages with more left` : ", complete"}`,
      );
    } catch (e) {
      console.log(`  trades/range ${label}: error ${(e as Error).message}`);
    }
  }
  try {
    const r = await cg.get<{ data?: Trade[] }>(`/onchain/networks/${NET}/pools/${p.poolAddress}/trades`, { token: p.mint }, FRESH);
    const list = r.json.data ?? [];
    const ts = list.map((t) => Date.parse(t.attributes.block_timestamp)).sort((a, b) => a - b);
    const lastHour = list.filter((t) => Date.parse(t.attributes.block_timestamp) >= now - HOUR);
    console.log(
      `  trades (latest): ${list.length} trades over ${ts.length ? ((now - ts[0]) / HOUR).toFixed(1) : 0}h, ${new Set(list.map((t) => t.attributes.tx_from_address)).size} unique traders; last hour ${lastHour.length} trades, ${new Set(lastHour.map((t) => t.attributes.tx_from_address)).size} unique`,
    );
  } catch (e) {
    console.log(`  trades (latest): error ${(e as Error).message}`);
  }
  try {
    const r = await cg.get<{ data?: Lev[]; meta?: { next_cursor?: string } }>(`/onchain/networks/${NET}/pools/${p.poolAddress}/liquidity_events`, { per_page: 50 }, FRESH);
    const list = r.json.data ?? [];
    const hour = list.filter((e) => Date.parse(e.attributes.block_timestamp) >= now - HOUR);
    const day = list.filter((e) => Date.parse(e.attributes.block_timestamp) >= now - 24 * HOUR);
    const count = (xs: Lev[], k: string) => xs.filter((e) => e.attributes.kind === k).length;
    const withAmount = list.filter((e) => e.attributes.volume_in_usd !== null && e.attributes.volume_in_usd !== undefined).length;
    const newest = list.length ? ((now - Date.parse(list[0].attributes.block_timestamp)) / HOUR).toFixed(1) : null;
    console.log(
      `  liquidity_events: ${list.length} on first page (${withAmount} with a USD amount), newest ${newest ?? "n/a"}h ago; last hour ${count(hour, "add")} add / ${count(hour, "remove")} remove; last 24h ${count(day, "add")} add / ${count(day, "remove")} remove; more pages: ${r.json.meta?.next_cursor ? "yes" : "no"}`,
    );
  } catch (e) {
    console.log(`  liquidity_events: error ${(e as Error).message}`);
  }
  try {
    const r = await cg.get<{ data?: { attributes: { reserve_in_usd: string; base_token_price_usd: string } } }>(`/onchain/networks/${NET}/pools/${p.poolAddress}`, {}, FRESH);
    const a = r.json.data?.attributes;
    console.log(`  pool snapshot: reserve_in_usd ${a?.reserve_in_usd ?? "missing"}, base_token_price_usd ${a?.base_token_price_usd ?? "missing"}`);
  } catch (e) {
    console.log(`  pool snapshot: error ${(e as Error).message}`);
  }
  try {
    // The volume concentration check as the runner computes it.
    const pool = (await cg.tokenPools(p.mint)).find((x) => x.address === p.poolAddress);
    if (!pool) console.log("  volume check: pool not in the token's pool list");
    else {
      const v = await cg.volumeHour(pool, p.mint, now);
      const t = v.hour.traders;
      console.log(
        `  volume check inputs: 1h volume ${v.hour.volumeH1Usd}, 24h median hour ${v.hour.medianHourlyVolumeUsd ?? "none"}, 1h unique traders ${t?.h1Traders ?? "none"}${t && !t.h1Complete ? " (partial)" : ""}, median traders per hour ${t?.medianHourlyTraders ?? "none"} over ${t?.coveredHours ?? 0} hours from ${t?.trades ?? 0} trades`,
      );
      console.log(`  volume check: ${volumeConcentration(v.hour).detail}`);
    }
  } catch (e) {
    console.log(`  volume check: error ${(e as Error).message}`);
  }
  console.log("");
}
console.log(`Coingecko calls made: ${cg.calls}`);
