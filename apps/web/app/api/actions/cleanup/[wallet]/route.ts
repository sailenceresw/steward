import { formatValue } from "@steward/core";
import { cleanupBatches, previewCleanup } from "@steward/engine";
import { ApiError, rateLimit, SOLANA_ADDRESS } from "@/lib/api";
import { actionJson, actionOptions, handleAction, originOf } from "@/lib/actions";
import { prepareCleanup } from "@/lib/cleanup-tx";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ wallet: string }> };

export const OPTIONS = actionOptions;

async function walletOf(ctx: Ctx) {
  const { wallet } = await ctx.params;
  if (!SOLANA_ADDRESS.test(wallet)) throw new ApiError(400, "That is not a Solana address");
  return wallet;
}

/** The Blink card: how much SOL the wallet's empty token accounts hold, and a button to take it back. */
export const GET = handleAction(async (req: Request, ctx: Ctx) => {
  await rateLimit(req, "cleanup", 20, 10 * 60_000);
  const wallet = await walletOf(ctx);
  const p = await previewCleanup(wallet);
  const usd = p.values.usd ? ` (about ${formatValue(p.values.usd.value, "usd")} at the Coingecko SOL price)` : "";
  const n = p.close.length;
  return actionJson({
    type: "action",
    icon: `${originOf(req)}/icon.svg`,
    title: "Reclaim rent · Steward",
    description: n
      ? `${n} empty token ${n === 1 ? "account holds" : "accounts hold"} ${formatValue(p.values.sol.value, "tokens")} SOL${usd}. Closing them sends it back to the wallet. The transaction only closes empty accounts and is simulated first.`
      : "This wallet has no empty token accounts it can close.",
    label: n ? `Close ${Math.min(n, 20)} ${Math.min(n, 20) === 1 ? "account" : "accounts"}` : "Nothing to close",
    disabled: n === 0,
  });
});

/** Builds the first close transaction for the wallet itself to sign. */
export const POST = handleAction(async (req: Request, ctx: Ctx) => {
  await rateLimit(req, "blink", 10, 60_000);
  const wallet = await walletOf(ctx);
  const { account } = await req.json().catch(() => ({}));
  if (account !== wallet) throw new ApiError(403, `This card closes accounts of ${wallet.slice(0, 4)}…${wallet.slice(-4)}. Connect that wallet.`);
  const batches = await cleanupBatches(wallet);
  if (batches.length === 0) throw new ApiError(422, "No empty token accounts left to close.");
  const [tx] = await prepareCleanup(wallet, batches.slice(0, 1));
  if (!tx.simulation.ok) throw new ApiError(422, `The chain rejected this cleanup in simulation: ${tx.simulation.error}`);
  return actionJson({
    type: "transaction",
    transaction: tx.transaction,
    message: `Closes ${tx.accounts.length} empty token ${tx.accounts.length === 1 ? "account" : "accounts"} and returns ${formatValue(tx.lamports / 1e9, "tokens")} SOL.${batches.length > 1 ? " Open the card again for the next batch." : ""}`,
  });
});
