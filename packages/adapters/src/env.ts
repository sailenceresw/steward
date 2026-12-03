export type StewardConfig = {
  coingeckoApiKey: string | null;
  coingeckoBaseUrl: string;
  anthropicApiKey: string | null;
  model: string;
  jupiterApiKey: string | null;
  solanaRpcUrl: string;
  supabaseUrl: string | null;
  /** Service role key, server side only. The anon key is accepted for older setups. */
  supabaseKey: string | null;
  cronSecret: string | null;
  enableLive: boolean;
  dataDir: string | null;
  /** Telegram alerts. All three are needed; without them alerts stay off. */
  telegramBotToken: string | null;
  telegramBotUsername: string | null;
  telegramWebhookSecret: string | null;
  /** StonkFun public API base. Null turns the StonkFun lookups off (STONKFUN_ENABLED=false). */
  stonkfunBaseUrl: string | null;
};

function opt(name: string): string | null {
  const v = process.env[name]?.trim();
  return v ? v : null;
}

export function loadConfig(): StewardConfig {
  return {
    coingeckoApiKey: opt("COINGECKO_API_KEY"),
    coingeckoBaseUrl: opt("COINGECKO_BASE_URL") ?? "https://pro-api.coingecko.com/api/v3",
    anthropicApiKey: opt("ANTHROPIC_API_KEY"),
    model: opt("STEWARD_MODEL") ?? "claude-opus-5-5",
    jupiterApiKey: opt("JUPITER_API_KEY"),
    solanaRpcUrl: opt("SOLANA_RPC_URL") ?? "https://api.mainnet-beta.solana.com",
    supabaseUrl: opt("SUPABASE_URL"),
    supabaseKey: opt("SUPABASE_SERVICE_ROLE_KEY") ?? opt("SUPABASE_ANON_KEY"),
    cronSecret: opt("CRON_SECRET"),
    enableLive: opt("STEWARD_ENABLE_LIVE") === "true",
    dataDir: opt("STEWARD_DATA_DIR"),
    telegramBotToken: opt("TELEGRAM_BOT_TOKEN"),
    telegramBotUsername: opt("TELEGRAM_BOT_USERNAME")?.replace(/^@/, "") ?? null,
    telegramWebhookSecret: opt("TELEGRAM_WEBHOOK_SECRET"),
    stonkfunBaseUrl: opt("STONKFUN_ENABLED") === "false" ? null : (opt("STONKFUN_API_URL") ?? "https://www.stonkfun.xyz/api/public/v1"),
  };
}

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const NATIVE_SOL = "11111111111111111111111111111111";
export const STABLE_MINTS = new Set([USDC_MINT, USDT_MINT]);
