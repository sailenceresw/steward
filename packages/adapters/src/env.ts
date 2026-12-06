import { allowanceFlags, type AllowanceFlags } from "@steward/core";

export type StewardConfig = {
  coingeckoApiKey: string | null;
  coingeckoBaseUrl: string;
  anthropicApiKey: string | null;
  model: string;
  /** Vercel AI Gateway key. Not needed on a Vercel deployment, which signs in with its OIDC token. */
  aiGatewayApiKey: string | null;
  /**
   * How the agents reach a model, first match wins: an Anthropic key, an AI Gateway key, or the
   * deployment's own Vercel OIDC token. Null means the rule-based fallbacks run.
   */
  ai: { route: "anthropic" | "gateway-key" | "gateway-oidc"; model: string } | null;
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
  /** Key for the schedule obfuscation seeds. Server side only, never logged. Null turns obfuscation off. */
  scheduleSecret: string | null;
  /** Scoped allowance preview flags. The executor key is not here: only the allowance gateway reads it. */
  allowance: AllowanceFlags;
  /** RPC for the allowance cluster when it is devnet. Mainnet-beta uses SOLANA_RPC_URL. */
  allowanceRpcUrl: string | null;
};

function opt(name: string): string | null {
  const v = process.env[name]?.trim();
  return v ? v : null;
}

/** Default model through the AI Gateway: Sonnet makes the free monthly credit go further. */
export const GATEWAY_DEFAULT_MODEL = "anthropic/claude-sonnet-5";

function aiRoute(): StewardConfig["ai"] {
  const model = opt("STEWARD_MODEL");
  if (opt("ANTHROPIC_API_KEY")) return { route: "anthropic", model: model ?? "claude-opus-5-5" };
  // Gateway model ids carry the provider: "anthropic/claude-sonnet-5".
  const gatewayModel = model?.includes("/") ? model : (opt("STEWARD_GATEWAY_MODEL") ?? GATEWAY_DEFAULT_MODEL);
  if (opt("AI_GATEWAY_API_KEY")) return { route: "gateway-key", model: gatewayModel };
  if (opt("VERCEL") && opt("STEWARD_AI_GATEWAY") !== "off") return { route: "gateway-oidc", model: gatewayModel };
  return null;
}

export function loadConfig(): StewardConfig {
  const ai = aiRoute();
  return {
    coingeckoApiKey: opt("COINGECKO_API_KEY"),
    coingeckoBaseUrl: opt("COINGECKO_BASE_URL") ?? "https://pro-api.coingecko.com/api/v3",
    anthropicApiKey: opt("ANTHROPIC_API_KEY"),
    model: ai?.model ?? opt("STEWARD_MODEL") ?? "claude-opus-5-5",
    aiGatewayApiKey: opt("AI_GATEWAY_API_KEY"),
    ai,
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
    scheduleSecret: opt("STEWARD_SCHEDULE_SECRET"),
    allowance: allowanceFlags({ enable: opt("STEWARD_ENABLE_ALLOWANCE"), cluster: opt("STEWARD_ALLOWANCE_CLUSTER"), maxUsd: opt("STEWARD_ALLOWANCE_MAX_USD") }),
    allowanceRpcUrl: opt("STEWARD_ALLOWANCE_RPC_URL"),
    stonkfunBaseUrl: opt("STONKFUN_ENABLED") === "false" ? null : (opt("STONKFUN_API_URL") ?? "https://www.stonkfun.xyz/api/public/v1"),
  };
}

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const NATIVE_SOL = "11111111111111111111111111111111";
export const STABLE_MINTS = new Set([USDC_MINT, USDT_MINT]);
