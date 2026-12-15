export type Env = {
  apiKey: string;
  apiBase: string;
  keyHeader: string;
  dailyBudget: number;
  port: number;
  dataFile: string;
  mainnetRpc: string;
  devnetRpc: string;
  expoAccessToken: string;
  jupiterQuoteUrl: string;
  jupiterSwapUrl: string;
  jupiterApiKey: string;
  /** Jupiter Swap API v2 order endpoint. Quote and assembled transaction come from the same call. */
  pollMs: number;
  /** Devnet-only keypair for the judge drip. Empty turns the drip off. */
  devnetFaucetSecret: string;
  /** Most drips the whole server sends per UTC day. */
  dripDailyCap: number;
  /** StonkFun public API, for launch records and the launch cooldown. Null turns it off (STONKFUN_ENABLED=false). */
  stonkfunBase: string | null;
  /**
   * The server asks for this URL every keepAwakeMs so a free Render instance does not sleep. A sleeping
   * instance restarts with an empty store and armed exits are lost. Empty turns it off: local runs, or KEEP_AWAKE=false.
   */
  keepAwakeUrl: string;
  keepAwakeMs: number;
};

export function readEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return {
    apiKey: source.COINGECKO_API_KEY?.trim() ?? "",
    apiBase: (source.COINGECKO_API_BASE?.trim() || "https://pro-api.coingecko.com/api/v3").replace(/\/$/, ""),
    keyHeader: source.COINGECKO_KEY_HEADER?.trim() || "x-cg-pro-api-key",
    dailyBudget: Number(source.POCKET_DAILY_BUDGET ?? 3000) || 3000,
    port: Number(source.PORT ?? 8787) || 8787,
    // Render's free disk is wiped on sleep and restart. /tmp is the ephemeral path the blueprint uses.
    dataFile: source.POCKET_DATA?.trim() || (source.RENDER ? "/tmp/steward-pocket.json" : "./data/pocket.json"),
    mainnetRpc: source.MAINNET_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com",
    devnetRpc: source.DEVNET_RPC_URL?.trim() || "https://api.devnet.solana.com",
    expoAccessToken: source.EXPO_ACCESS_TOKEN?.trim() ?? "",
    jupiterQuoteUrl: source.JUPITER_ORDER_URL?.trim() || source.JUPITER_QUOTE_URL?.trim() || "https://api.jup.ag/swap/v2/order",
    jupiterSwapUrl: source.JUPITER_SWAP_URL?.trim() || "https://api.jup.ag/swap/v2/execute",
    jupiterApiKey: source.JUPITER_API_KEY?.trim() ?? "",
    pollMs: Number(source.POCKET_POLL_MS ?? 30_000),
    devnetFaucetSecret: source.DEVNET_FAUCET_SECRET?.trim() ?? "",
    dripDailyCap: Number(source.DRIP_DAILY_CAP ?? 100) || 100,
    keepAwakeUrl: keepAwakeUrl(source),
    keepAwakeMs: Number(source.KEEP_AWAKE_MS ?? 480_000) || 480_000,
    stonkfunBase: source.STONKFUN_ENABLED?.trim() === "false" ? null : (source.STONKFUN_API_URL?.trim() || "https://stonkfun.xyz/api/public/v1").replace(/\/$/, ""),
  };
}

/** Render sets RENDER_EXTERNAL_URL on a web service. Free instances sleep after 15 minutes with no visits. */
function keepAwakeUrl(source: NodeJS.ProcessEnv): string {
  if (source.KEEP_AWAKE?.trim() === "false") return "";
  const own = source.KEEP_AWAKE_URL?.trim();
  if (own) return own;
  const external = source.RENDER_EXTERNAL_URL?.trim();
  return external ? `${external.replace(/\/$/, "")}/health` : "";
}
