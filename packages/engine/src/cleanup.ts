import { cleanupPlan, derive, LAMPORTS_PER_SOL, type Source, type Sourced, type TokenAccountRecord } from "@steward/core";
import { getAdapters, WSOL_MINT } from "@steward/adapters";

export type CleanupPreview = {
  wallet: string;
  builtAt: string;
  close: Array<Pick<TokenAccountRecord, "address" | "mint" | "programId" | "lamports">>;
  skipped: Array<{ address: string; mint: string; lamports: number; reason: string }>;
  /** Accounts that still hold tokens. Left alone. */
  holding: number;
  /** Close transactions needed, twenty accounts each. */
  transactions: number;
  values: { sol: Sourced<number>; usd: Sourced<number> | null; solPrice: Sourced<number> | null };
  sources: Source[];
};

/**
 * What a wallet gets back by closing its empty token accounts: the lamports those accounts hold on
 * chain now, and that amount in dollars at the Coingecko SOL price. Nothing is signed or sent.
 */
export async function previewCleanup(wallet: string): Promise<CleanupPreview> {
  const a = getAdapters();
  const builtAt = new Date().toISOString();
  const accounts = await a.solana.tokenAccounts(wallet);
  const plan = cleanupPlan(accounts.value, wallet);
  const sol = derive("lamportsToSol", plan.lamports / LAMPORTS_PER_SOL, [accounts], builtAt, { unit: "tokens", label: "SOL locked in empty token accounts" });
  const solPrice = await a.coingecko.onchainPriceUsd(WSOL_MINT, "SOL price").catch(() => null);
  const usd = solPrice ? derive("solToUsd", sol.value * solPrice.value, [sol, solPrice], builtAt, { unit: "usd", label: "Reclaimable, in dollars" }) : null;
  return {
    wallet,
    builtAt,
    close: plan.close.map(({ address, mint, programId, lamports }) => ({ address, mint, programId, lamports })),
    skipped: plan.skipped,
    holding: plan.holding,
    transactions: plan.batches.length,
    values: { sol, usd, solPrice },
    sources: [accounts.source, ...(solPrice ? [solPrice.source] : [])],
  };
}

/** The wallet's closable accounts in transaction batches, read fresh from chain. */
export async function cleanupBatches(wallet: string): Promise<TokenAccountRecord[][]> {
  const accounts = await getAdapters().solana.tokenAccounts(wallet);
  return cleanupPlan(accounts.value, wallet).batches;
}
