import { address, createSolanaRpc } from "@solana/kit";
import { getSeekerGenesisTokens } from "@solana-mobile/skr-genesis-token";

export type GenesisResult = { holds: boolean; mints: string[]; reason?: string };

/**
 * Mainnet-only. A devnet Fake Wallet does not hold a Seeker Genesis Token;
 * callers treat `holds: false` as "no perk", not as a crash.
 */
export async function checkGenesis(wallet: string, rpcUrl: string): Promise<GenesisResult> {
  try {
    const rpc = createSolanaRpc(rpcUrl);
    const tokens = await getSeekerGenesisTokens(rpc, address(wallet));
    const mints = tokens.map((t) => String(t.mint));
    return { holds: mints.length > 0, mints };
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Seeker Genesis Token check failed";
    return { holds: false, mints: [], reason };
  }
}
