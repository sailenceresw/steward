import { exitWindow, LAUNCH_STUDY_DEFAULTS, summarizeLaunchStudy, type ExitWindow, type ExitWindowParams, type LaunchStudySummary } from "@steward/core";
import { getAdapters, mapLimit, pickMainPool, type StonkLaunch } from "@steward/adapters";

export type LaunchStudyRow = {
  mint: string;
  symbol: string;
  createdAt: string;
  graduatedAt: string | null;
  quote: string | null;
  feeModel: string | null;
  transferFeeBps: number | null;
  peakMarketCapUsd: number | null;
  marketCapUsd: number | null;
  poolAddress: string;
  hours: number;
  window: ExitWindow;
};

export type LaunchStudy = {
  generatedAt: string;
  params: ExitWindowParams & { days: number; maxTokens: number };
  /** StonkFun launches in the window that graduated to a pool, before the token cap. */
  cohort: number;
  rows: LaunchStudyRow[];
  skipped: Array<{ mint: string; symbol: string; reason: string }>;
  summary: LaunchStudySummary;
};

/**
 * Graduated StonkFun launches from the last `days`, newest first. StonkFun gives the list and
 * launch terms only; the study's numbers come from Coingecko pool candles.
 */
async function cohort(days: number): Promise<StonkLaunch[]> {
  const sf = getAdapters().stonkfun;
  if (!sf) throw new Error("StonkFun lookups are turned off (STONKFUN_ENABLED=false)");
  const since = Date.now() - days * 86_400_000;
  const out: StonkLaunch[] = [];
  for (let page = 1; page <= 50; page++) {
    const r = await sf.tokens({ status: "graduated", sort: "newest", page, pageSize: 100 });
    let older = false;
    for (const t of r.value.items) {
      const created = t.createdAt ? Date.parse(t.createdAt) : NaN;
      if (!Number.isFinite(created)) continue;
      if (created < since) older = true;
      else out.push(t);
    }
    if (older || page >= r.value.totalPages) break;
  }
  return out;
}

/**
 * How long new StonkFun tokens kept a clean exit open. Follows each graduated launch from the
 * last `days` through its main pool's hourly candles on Coingecko and measures when a position of
 * `positionUsd` could last be sold inside `windowHours` at `participationPct` of volume.
 */
export async function runLaunchStudy(opts: Partial<ExitWindowParams> & { days?: number; maxTokens?: number; progress?: (m: string) => void } = {}): Promise<LaunchStudy> {
  const a = getAdapters();
  const params = { ...LAUNCH_STUDY_DEFAULTS, ...opts, days: opts.days ?? 30, maxTokens: opts.maxTokens ?? 60 };
  const log = opts.progress ?? (() => {});
  const all = await cohort(params.days);
  // Spread the sample across the window rather than taking only the newest launches.
  const step = Math.max(1, all.length / params.maxTokens);
  const chosen = all.length <= params.maxTokens ? all : Array.from({ length: params.maxTokens }, (_, i) => all[Math.floor(i * step)]);
  log(`${all.length} graduated StonkFun launches in ${params.days} days; studying ${chosen.length}`);
  const rows: LaunchStudyRow[] = [];
  const skipped: LaunchStudy["skipped"] = [];
  await mapLimit(chosen, 3, async (t) => {
    try {
      const main = pickMainPool(await a.coingecko.tokenPools(t.mint));
      if (!main) return void skipped.push({ mint: t.mint, symbol: t.symbol, reason: "no pool on Coingecko" });
      const hours = Math.min(1000, Math.ceil((Date.now() - Date.parse(t.createdAt!)) / 3_600_000) + 1);
      const candles = await a.coingecko.poolOhlcvHourly(main.address, t.mint, hours);
      const w = exitWindow(candles.value, params);
      if (!w) return void skipped.push({ mint: t.mint, symbol: t.symbol, reason: "no candles" });
      rows.push({
        mint: t.mint,
        symbol: t.symbol,
        createdAt: t.createdAt!,
        graduatedAt: t.graduatedAt,
        quote: t.quote?.symbol ?? null,
        feeModel: t.feeModel,
        transferFeeBps: t.transferFeeBps,
        peakMarketCapUsd: t.peakMarketCapUsd,
        marketCapUsd: t.marketCapUsd,
        poolAddress: main.address,
        hours: candles.value.length,
        window: w,
      });
      log(`${t.symbol.padEnd(10)} ${w.neverOpen ? "never open" : w.stillOpen ? "still open" : `closed after ${w.hoursOpen} h`}`);
    } catch (e) {
      skipped.push({ mint: t.mint, symbol: t.symbol, reason: (e as Error).message.slice(0, 160) });
    }
  });
  rows.sort((x, y) => y.createdAt.localeCompare(x.createdAt));
  return { generatedAt: new Date().toISOString(), params, cohort: all.length, rows, skipped, summary: summarizeLaunchStudy(rows.map((r) => r.window)) };
}
