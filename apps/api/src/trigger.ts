import { devSales, trailPeak, triggerDecision, type DevSale, type ExitTrigger, type TriggerKind, type TriggerObservation, type WalletTrade } from "@steward/core";

/** An armed run is checked this often. The tick itself runs every 30 seconds. */
export const TRIGGER_CHECK_MS = 5 * 60_000;
/** Size of the Jupiter quote that gives the second price, in dollars at the pool price. */
export const PROBE_USD = 20;

/** What the server keeps about an armed run between checks. Missing on runs with no trigger. */
export type WatchState = {
  armedAt: string;
  armPriceUsd: number;
  endsAt: string;
  /** Highest price since arming, for a trailing stop. */
  peakUsd: number | null;
  checkedAt: string | null;
  /** The last check's reason, in plain words. */
  note: string | null;
  marketPriceUsd: number | null;
  probePriceUsd: number | null;
  firedAt?: string;
  reason?: string;
  kind?: TriggerKind;
  endedAt?: string;
  endReason?: string;
};

export function armWatch(trigger: ExitTrigger, priceUsd: number, nowMs: number): WatchState {
  return {
    armedAt: new Date(nowMs).toISOString(),
    armPriceUsd: priceUsd,
    endsAt: new Date(nowMs + trigger.watchHours * 3_600_000).toISOString(),
    peakUsd: trigger.trailingPct && priceUsd > 0 ? priceUsd : null,
    checkedAt: null,
    note: null,
    marketPriceUsd: null,
    probePriceUsd: null,
  };
}

/** True while the run waits for its trigger: not fired, not ended. */
export function isWatching(w: WatchState | null | undefined): w is WatchState {
  return !!w && !w.firedAt && !w.endedAt;
}

/** True when the run is due another check. */
export function checkDue(w: WatchState, nowMs: number): boolean {
  return !w.checkedAt || nowMs - Date.parse(w.checkedAt) >= TRIGGER_CHECK_MS;
}

/** Hourly closes since an hour before arming, so the hour the run was armed in counts toward the high. */
export function closesSince(candles: Array<[number, number, number, number, number, number]>, armedAt: string): number[] {
  const from = Date.parse(armedAt) - 3_600_000;
  return candles.filter((c) => c[0] * 1000 >= from).map((c) => c[4]);
}

export type Seen = {
  marketPriceUsd: number | null;
  probePriceUsd: number | null;
  closes: number[];
  holderFlagged?: boolean | null;
  holderDeltaPp?: number | null;
  devSale: DevSale | null;
};

/** One decision on an armed run, from what was seen now and the high kept so far. */
export function decide(trigger: ExitTrigger, w: WatchState, seen: Seen) {
  const peakUsd = trigger.trailingPct ? trailPeak(w.peakUsd, w.armPriceUsd, seen.closes, seen.marketPriceUsd) : null;
  const obs: TriggerObservation = {
    marketPriceUsd: seen.marketPriceUsd,
    probePriceUsd: seen.probePriceUsd,
    holderFlagged: seen.holderFlagged ?? null,
    holderDeltaPp: seen.holderDeltaPp ?? null,
    peakUsd,
    devSale: seen.devSale,
  };
  return { ...triggerDecision(trigger, obs), peakUsd };
}

/** The token's creator wallet as CoinGecko names it in token info, or null. */
export function developerOf(json: any): string | null {
  const a = json?.data?.attributes?.developer_address;
  return typeof a === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a) ? a : null;
}

/** A wallet's DEX trades from CoinGecko's onchain wallet trades. Trades CoinGecko marks anomalous are left out. */
export function mapWalletTrades(json: any): WalletTrade[] {
  const n = (x: unknown) => (x === null || x === undefined || x === "" ? NaN : Number(x));
  return (json?.data ?? [])
    .map((t: any) => t?.attributes ?? {})
    .filter((a: any) => !a.is_anomalous)
    .map((a: any) => ({
      ts: Math.floor(Date.parse(a.block_timestamp) / 1000),
      txHash: String(a.tx_hash ?? ""),
      pool: String(a.pool_address ?? ""),
      dex: String(a.pool_dex ?? ""),
      fromMint: String(a.from_token_address ?? ""),
      toMint: String(a.to_token_address ?? ""),
      fromAmount: n(a.from_token_amount),
      toAmount: n(a.to_token_amount),
      priceFromUsd: n(a.price_from_in_usd),
      priceToUsd: n(a.price_to_in_usd),
      volumeUsd: n(a.volume_in_usd),
    }));
}

export function creatorSales(trades: WalletTrade[], mint: string, wallet: string, armedAt: string): DevSale {
  const from = Math.floor(Date.parse(armedAt) / 1000);
  return devSales(
    trades.filter((t) => t.ts >= from),
    mint,
    wallet,
  );
}
