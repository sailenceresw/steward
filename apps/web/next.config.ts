import type { NextConfig } from "next";
import path from "node:path";

// One .env at the repo root serves the app, the scripts and the evals.
try {
  process.loadEnvFile(path.resolve(process.cwd(), "../../.env"));
} catch {
  // No root .env: rely on the environment (for example on Vercel).
}

const config: NextConfig = {
  transpilePackages: ["@steward/core", "@steward/adapters", "@steward/agents", "@steward/engine"],
  outputFileTracingRoot: path.resolve(process.cwd(), "../.."),
  env: {
    NEXT_PUBLIC_SOLANA_RPC_URL: process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com",
  },
};

export default config;
