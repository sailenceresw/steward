// StonkFun launch records for the phone server. The parsing follows packages/adapters/src/stonkfun.ts,
// which the website uses. StonkFun coins launch through Raydium LaunchLab, so CoinGecko's pool ids do
// not say StonkFun; only StonkFun's own API knows a coin came from it and when it graduated.
import type { FetchLike, LaunchStage } from "./coingecko";

export const STONKFUN_API = "https://stonkfun.xyz/api/public/v1";

export type StonkLaunch = {
  mint: string;
  /** "new" and "aboutToGraduate" are still on the bonding curve; "graduated" trades in a pool. */
  status: string;
  graduatedAt: string | null;
  /** Transfer tax in bps as StonkFun lists it. The chain read is what the numbers use. */
  transferFeeBps: number | null;
};

/** `known: false` means StonkFun did not answer: whether the coin is a StonkFun launch is unknown. */
export type LaunchRead = { launch: StonkLaunch | null; known: boolean };

const str = (x: unknown): string | null => (typeof x === "string" && x ? x : null);
const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : typeof x === "string" && x !== "" && Number.isFinite(Number(x)) ? Number(x) : null);

/** One token from `/tokens/{mint}` (`data.token`) or the list (`data.tokens[]`). */
export function parseStonkToken(t: any): StonkLaunch | null {
  const mint = str(t?.mint);
  if (!mint) return null;
  return { mint, status: str(t.status) ?? "unknown", graduatedAt: str(t.graduatedAt), transferFeeBps: num(t.transferFee?.bps) };
}

export function onBondingCurve(l: Pick<StonkLaunch, "status">): boolean {
  return l.status === "new" || l.status === "aboutToGraduate";
}

/**
 * Read-only client for StonkFun's public API. No key. The documented limit is 60 requests a minute
 * per IP, so answers are cached: a graduated coin for a day (its graduation time does not move), a
 * coin on the curve for two minutes (it can graduate any time), and "not a StonkFun coin" for an hour.
 */
export class StonkFun {
  private readonly cache = new Map<string, { at: number; ttl: number; read: LaunchRead }>();

  constructor(
    private readonly fetch: FetchLike,
    private readonly base: string = STONKFUN_API,
    private readonly now: () => number = Date.now,
  ) {}

  async launch(mint: string): Promise<LaunchRead> {
    const hit = this.cache.get(mint);
    if (hit && this.now() - hit.at < hit.ttl) return hit.read;
    let read: LaunchRead;
    let ttl: number;
    try {
      const res = await this.fetch(`${this.base}/tokens/${mint}`, { headers: { accept: "application/json" } });
      if (res.status === 404 || res.status === 400) {
        read = { launch: null, known: true };
        ttl = 60 * 60_000;
      } else if (res.status >= 400) {
        throw new Error(`StonkFun ${res.status}`);
      } else {
        const d = (res.body as any)?.data;
        const launch = parseStonkToken(d?.token ?? d);
        if (!launch) throw new Error("StonkFun answer had no token");
        read = { launch, known: true };
        ttl = launch.graduatedAt ? 24 * 60 * 60_000 : 2 * 60_000;
      }
    } catch {
      read = { launch: null, known: false };
      ttl = 5 * 60_000;
    }
    this.cache.set(mint, { at: this.now(), ttl, read });
    return read;
  }
}

/**
 * The launch stage with StonkFun's record laid over the one read from CoinGecko's pool ids (PR #126).
 * A StonkFun record names the launchpad and, once graduated, the graduation time the cooldown needs.
 * Without one, CoinGecko's stage stands as it was.
 */
export function withStonkLaunch(stage: LaunchStage | null, read: LaunchRead, venue: string): LaunchStage | null {
  const l = read.launch;
  if (!read.known || !l) return stage;
  const where = stage?.venue || venue;
  if (onBondingCurve(l) || !l.graduatedAt) {
    return {
      stage: "curve",
      launchpad: "StonkFun",
      venue: where,
      note: "Still on StonkFun's bonding curve. A sale is priced by the curve until the coin graduates to a DEX pool.",
      graduatedAt: null,
    };
  }
  const at = new Date(l.graduatedAt);
  const when = Number.isFinite(at.getTime()) ? ` on ${at.toISOString().slice(0, 10)} at ${at.toISOString().slice(11, 16)} UTC` : "";
  return {
    stage: "graduated",
    launchpad: "StonkFun",
    venue: where,
    note: `Launched on StonkFun and graduated${when}. It now trades in ${where ? `a ${where} pool` : "a DEX pool"}.`,
    graduatedAt: l.graduatedAt,
  };
}
