/** Every SPL and Token-2022 mint, plus native SOL. Listed coins come from the platform map; the rest use on-chain pools. */

export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const WSOL_MINT = "So11111111111111111111111111111111111111112";

export type ChainHolding = {
  mint: string;
  balance: number;
  decimals: number;
  program: "spl" | "token-2022" | "native";
};

export type UnpricedHolding = {
  priced: false;
  mint: string;
  symbol: string;
  name: string;
  balanceTokens: number;
  program: ChainHolding["program"];
  reason: string;
};

/** CoinGecko `/coins/list?include_platform=true` rows, kept only where Solana has a mint. */
export function indexSolanaPlatforms(coins: unknown): Map<string, string> {
  const map = new Map<string, string>();
  if (!Array.isArray(coins)) return map;
  for (const coin of coins) {
    if (!coin || typeof coin !== "object") continue;
    const id = (coin as { id?: unknown }).id;
    const platforms = (coin as { platforms?: unknown }).platforms;
    const mint = platforms && typeof platforms === "object" ? (platforms as { solana?: unknown }).solana : undefined;
    if (typeof id === "string" && id && typeof mint === "string" && mint) map.set(mint, id);
  }
  return map;
}

export class SolanaCoinIndex {
  private map: Map<string, string> | null = null;
  private loadedAt = 0;
  private pending: Promise<Map<string, string>> | null = null;

  constructor(private readonly ttlMs = 24 * 60 * 60_000) {}

  /** Null means the list has been loaded and this mint is not a listed coin. */
  async coinId(mint: string, load: () => Promise<Map<string, string>>, now = Date.now()): Promise<string | null> {
    if (!this.map || now - this.loadedAt > this.ttlMs) {
      this.pending ??= load()
        .then((map) => {
          this.map = map;
          this.loadedAt = now;
          return map;
        })
        .finally(() => {
          this.pending = null;
        });
      await this.pending;
    }
    return this.map?.get(mint) ?? null;
  }

  get loaded(): boolean {
    return this.map !== null;
  }

  private byId: { from: Map<string, string>; map: Map<string, string> } | null = null;

  /** CoinGecko coin id to Solana mint, from the same cached platform list. */
  async mintsById(load: () => Promise<Map<string, string>>, now = Date.now()): Promise<Map<string, string>> {
    await this.coinId("", load, now);
    const map = this.map ?? new Map<string, string>();
    if (this.byId?.from !== map) {
      const reverse = new Map<string, string>();
      for (const [mint, id] of map) if (!reverse.has(id)) reverse.set(id, mint);
      this.byId = { from: map, map: reverse };
    }
    return this.byId.map;
  }
}

export function parseTokenAccounts(body: any, program: ChainHolding["program"]): ChainHolding[] {
  const out: ChainHolding[] = [];
  for (const row of body?.result?.value ?? body?.value ?? []) {
    const info = row?.account?.data?.parsed?.info;
    const mint = info?.mint;
    const amount = info?.tokenAmount;
    const raw = amount?.uiAmountString ?? amount?.uiAmount;
    const balance = typeof raw === "number" ? raw : Number(raw);
    const decimals = Number(amount?.decimals);
    if (typeof mint !== "string" || !(balance > 0) || !Number.isFinite(decimals)) continue;
    out.push({ mint, balance, decimals, program });
  }
  return out;
}

export function nativeSol(lamports: number | string | bigint): ChainHolding | null {
  const n = typeof lamports === "bigint" ? Number(lamports) : Number(lamports);
  if (!Number.isFinite(n) || n <= 0) return null;
  return { mint: WSOL_MINT, balance: n / 1_000_000_000, decimals: 9, program: "native" };
}

export function unpriced(holding: ChainHolding, reason: string, symbol = "?", name = "Unknown token"): UnpricedHolding {
  return {
    priced: false,
    mint: holding.mint,
    symbol: holding.program === "native" ? "SOL" : symbol,
    name: holding.program === "native" ? "Solana" : name,
    balanceTokens: holding.balance,
    program: holding.program,
    reason,
  };
}
