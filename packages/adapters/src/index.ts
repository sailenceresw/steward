export * from "./env";
export * from "./http";
export * from "./cache";
export * from "./coingecko";
export * from "./jupiter";
export * from "./solana";
export * from "./store";

import { CoingeckoGateway } from "./coingecko";
import { loadConfig, type StewardConfig } from "./env";
import { JupiterClient } from "./jupiter";
import { SolanaRpc } from "./solana";
import { createStore, type EventStore } from "./store";

export type Adapters = {
  config: StewardConfig;
  coingecko: CoingeckoGateway;
  jupiter: JupiterClient;
  solana: SolanaRpc;
  store: EventStore;
};

const g = globalThis as unknown as { __stewardAdapters?: Adapters };

/** One set of adapters per process so the cache and rate limiters are shared. */
export function getAdapters(): Adapters {
  if (g.__stewardAdapters) return g.__stewardAdapters;
  const config = loadConfig();
  if (!config.coingeckoApiKey) throw new Error("COINGECKO_API_KEY is not set. Copy .env.example to .env and add your key.");
  g.__stewardAdapters = {
    config,
    coingecko: new CoingeckoGateway(config.coingeckoApiKey, config.coingeckoBaseUrl),
    jupiter: new JupiterClient(config.jupiterApiKey),
    solana: new SolanaRpc(config.solanaRpcUrl),
    store: createStore(config),
  };
  return g.__stewardAdapters;
}
