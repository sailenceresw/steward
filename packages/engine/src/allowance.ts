import {
  allowanceCapCheck,
  approveCheckedIx,
  checkDelegatedTranche,
  checkProceedsOwner,
  checkTokenTransaction,
  compileLegacyMessage,
  derive,
  executorMayAct,
  isPubkey,
  parseLegacyTransaction,
  remainingTokens,
  revokeIx,
  revokeNeededReason,
  toRawAmount,
  transferCheckedIx,
  unsignedTransaction,
  withSignature,
  type AllowanceCluster,
  type Ix,
  type RunState,
  type Sourced,
} from "@steward/core";
import { getAdapters, verifySolanaSignature, type Adapters } from "@steward/adapters";
import { appendLatest, loadRun } from "./run-store";

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const fromB64 = (s: string) => Uint8Array.from(Buffer.from(s, "base64"));

/** What the run page needs to show the preview. The executor's public key only; never the secret. */
export type AllowanceInfo = {
  enabled: boolean;
  cluster: AllowanceCluster;
  error: string | null;
  executor: string | null;
  maxUsd: Sourced<number>;
};

export function allowanceInfo(): AllowanceInfo {
  const a = getAdapters();
  const f = a.allowance.flags;
  let executor: string | null = null;
  let error = f.error;
  try {
    executor = a.allowance.executor()?.publicKey ?? null;
  } catch (err) {
    error ??= (err as Error).message;
  }
  if (f.enabled && !executor) error ??= "STEWARD_EXECUTOR_KEY is not set on this server";
  const maxUsd = derive("allowance.maxUsd", f.maxUsd, [], new Date().toISOString(), { unit: "usd", label: "Allowance cap (STEWARD_ALLOWANCE_MAX_USD)" });
  return { enabled: f.enabled, cluster: f.cluster, error, executor, maxUsd };
}

/** The executor for starting or using an allowance. Throws when the preview cannot run on this server. */
function readyExecutor(a: Adapters) {
  const f = a.allowance.flags;
  if (!f.enabled) throw new Error("The allowance preview is turned off on this server (STEWARD_ENABLE_ALLOWANCE)");
  if (f.error) throw new Error(f.error);
  const ex = a.allowance.executor();
  if (!ex) throw new Error("STEWARD_EXECUTOR_KEY is not set on this server");
  return ex;
}

type Approval = {
  cluster: AllowanceCluster;
  mint: string;
  programId: string;
  decimals: number;
  tokenAccount: string;
  delegate: string;
  amountRaw: bigint;
  ix: Ix;
  values: Sourced<unknown>[];
};

/**
 * Works out the one approveChecked for this run: the tokens left to sell, at the mint's decimals,
 * for the mint's own token program, with the executor as delegate. On devnet a test mint with the
 * same decimals can stand in for the token, since mainnet mints do not exist there.
 */
async function planApproval(a: Adapters, s: RunState, mintOverride?: string | null): Promise<Approval> {
  const ex = readyExecutor(a);
  const cluster = a.allowance.flags.cluster;
  if (!s.mandate || !s.context || !s.plan) throw new Error("This run has no plan");
  if (s.mandate.mode !== "paper") throw new Error("The allowance preview runs on paper runs only");
  if (s.finished) throw new Error("This run has finished");
  if (s.killSwitch) throw new Error("The kill switch is on");
  if (s.allowance && !s.allowance.revoked) throw new Error("This run already has an allowance. Revoke it first.");
  let mint = s.mandate.tokenMint;
  if (mintOverride && mintOverride !== mint) {
    if (cluster !== "devnet") throw new Error("Outside devnet the allowance must be for the run's own token");
    if (!isPubkey(mintOverride)) throw new Error("The devnet test mint is not a valid address");
    mint = mintOverride;
  }
  const info = await a.allowance.mintInfo(cluster, mint);
  if (!info) throw new Error(`This mint does not exist on ${cluster}`);
  if (!info.programId) throw new Error("This mint belongs to neither SPL Token nor Token-2022");
  if (info.decimals !== s.context.decimals) throw new Error(`The mint on ${cluster} has different decimals from the token`);
  const tokens = remainingTokens(s);
  const amountRaw = toRawAmount(tokens, info.decimals);
  if (amountRaw <= 0n) throw new Error("Nothing is left to sell");
  // The cap is checked at today's price, not only the price the plan was made at: a fresh Jupiter
  // quote for the full amount, else the Coingecko pool price. The higher value counts.
  const quote = await a.jupiter.quoteSell(s.mandate.tokenMint, tokens, s.context.decimals, "Jupiter quote, allowance amount").catch(() => null);
  const pools = quote ? [] : await a.coingecko.tokenPools(s.mandate.tokenMint).catch(() => []);
  const poolPrice = pools.find((x) => x.address === s.context!.poolAddress)?.tokenPriceUsd ?? null;
  const freshUsd = quote ? quote.value.outUsd : poolPrice ? tokens * poolPrice.value : null;
  if (freshUsd === null) throw new Error("Refused: no fresh price could be read to check the STEWARD_ALLOWANCE_MAX_USD cap");
  const valueUsd = Math.max(freshUsd, tokens * s.context.priceUsd);
  const cap = allowanceCapCheck(valueUsd, a.allowance.flags.maxUsd);
  if (cap) throw new Error(`Refused: ${cap}`);
  const tokenAccount = await a.allowance.tokenAccountFor(cluster, s.wallet, mint);
  if (!tokenAccount) throw new Error(`The wallet has no token account for this mint on ${cluster}`);
  const at = new Date().toISOString();
  const price = s.context.evidence.find((v) => v.unit === "price") ?? null;
  const amountV = derive("allowance.amount", tokens, [], at, { unit: "tokens", label: "Allowance amount (tokens left to sell)", key: s.runId });
  const values = [
    amountV,
    derive("allowance.valueUsd", valueUsd, [amountV, price, quote ?? poolPrice], at, { unit: "usd", label: "Allowance value (higher of today's and the plan price)", key: s.runId }),
    derive("allowance.maxUsd", a.allowance.flags.maxUsd, [], new Date().toISOString(), { unit: "usd", label: "Allowance cap (STEWARD_ALLOWANCE_MAX_USD)" }),
  ];
  const ix = approveCheckedIx({ programId: info.programId, source: tokenAccount, mint, delegate: ex.publicKey, owner: s.wallet, amountRaw, decimals: info.decimals });
  return { cluster, mint, programId: info.programId, decimals: info.decimals, tokenAccount, delegate: ex.publicKey, amountRaw, ix, values };
}

/** Step 1 of approving: the unsigned approveChecked for the wallet to sign. */
export async function prepareAllowance(runId: string, mint?: string | null) {
  const a = getAdapters();
  const s = await loadRun(runId);
  const p = await planApproval(a, s, mint);
  const blockhash = await a.allowance.latestBlockhash(p.cluster);
  const tx = unsignedTransaction(compileLegacyMessage(s.wallet, [p.ix], blockhash));
  return { transaction: b64(tx), cluster: p.cluster, mint: p.mint, programId: p.programId, decimals: p.decimals, amountRaw: p.amountRaw.toString(), delegate: p.delegate, tokenAccount: p.tokenAccount };
}

/** Refuses a signed transaction that is not exactly the instruction Steward built, signed by the run's wallet. */
function checkSigned(signed: string, expected: Ix, wallet: string) {
  let parsed;
  try {
    parsed = parseLegacyTransaction(fromB64(signed));
  } catch (err) {
    throw new Error(`Refused: ${(err as Error).message}`);
  }
  const problem = checkTokenTransaction(parsed, expected, wallet);
  if (problem) throw new Error(`Refused: ${problem}`);
  if (!verifySolanaSignature(wallet, parsed.message, parsed.signatures[0])) throw new Error("Refused: the wallet signature is not valid");
}

/** Step 2 of approving: checks the signed transaction, sends it to the cluster, and records the allowance once the chain shows it. */
export async function confirmAllowance(runId: string, signed: string, mint?: string | null): Promise<RunState> {
  const a = getAdapters();
  const s = await loadRun(runId);
  const p = await planApproval(a, s, mint);
  checkSigned(signed, p.ix, s.wallet);
  const signature = await a.allowance.send(p.cluster, signed);
  if (!(await a.allowance.confirm(p.cluster, signature))) throw new Error(`The approval did not confirm on ${p.cluster}. Nothing was recorded.`);
  const read = await a.allowance.tokenAccount(p.cluster, p.tokenAccount);
  if (!read || read.onchain.delegate !== p.delegate || read.onchain.delegatedRaw !== p.amountRaw) throw new Error("The approval confirmed, but the chain does not show the expected delegate and amount");
  const at = new Date().toISOString();
  return appendLatest(runId, "delegation_approved", (x) =>
    x.allowance && !x.allowance.revoked
      ? null
      : {
          at,
          cluster: p.cluster,
          mint: p.mint,
          programId: p.programId,
          tokenAccount: p.tokenAccount,
          delegate: p.delegate,
          decimals: p.decimals,
          amountRaw: p.amountRaw.toString(),
          signature,
          values: [...p.values, read.delegated],
        },
  );
}

function revokeFor(s: RunState): Ix {
  const al = s.allowance;
  if (!al || al.revoked) throw new Error("This run has no allowance to revoke");
  return revokeIx({ programId: al.programId, source: al.tokenAccount, owner: s.wallet });
}

/** Step 1 of revoking. Works whatever the flags say now, so an allowance can always be removed. */
export async function prepareRevoke(runId: string) {
  const a = getAdapters();
  const s = await loadRun(runId);
  const ix = revokeFor(s);
  const blockhash = await a.allowance.latestBlockhash(s.allowance!.cluster);
  return { transaction: b64(unsignedTransaction(compileLegacyMessage(s.wallet, [ix], blockhash))), cluster: s.allowance!.cluster };
}

/** Step 2 of revoking: sends the signed revoke and records it once the chain shows no delegate. */
export async function confirmRevoke(runId: string, signed: string): Promise<RunState> {
  const a = getAdapters();
  const s = await loadRun(runId);
  const ix = revokeFor(s);
  checkSigned(signed, ix, s.wallet);
  const al = s.allowance!;
  let signature: string | null = null;
  let sendError: string | null = null;
  try {
    signature = await a.allowance.send(al.cluster, signed);
    await a.allowance.confirm(al.cluster, signature);
  } catch (err) {
    sendError = (err as Error).message;
  }
  // A token account that no longer exists (closed after the sale) carries no delegation either.
  const read = await a.allowance.tokenAccount(al.cluster, al.tokenAccount);
  if (read && read.onchain.delegate === al.delegate) throw new Error(`The chain still shows the executor as delegate${sendError ? ` (${sendError})` : ""}. Try Revoke again.`);
  const at = new Date().toISOString();
  return appendLatest(runId, "delegation_revoked", (x) => (x.allowance?.revoked ? null : { at, signature }));
}

/**
 * The executor's part of one sale. Runs after every guard has passed. Refuses unless the run may still
 * use the allowance, the executor is still the delegate on chain, and the sale fits both the run's
 * remaining allowance and the delegated amount on chain. Then it signs a delegated transferChecked
 * whose output is the wallet's own token account and simulates it. Nothing is sent: on this preview
 * the sale itself stays a paper fill.
 */
export async function useAllowance(a: Adapters, s: RunState, trancheIndex: number, sizeTokens: number, now: string): Promise<{ ok: true; payload: Record<string, unknown> } | { ok: false; reason: string }> {
  const al = s.allowance!;
  const may = executorMayAct(s, now);
  if (!may.ok) return may;
  let ex;
  try {
    ex = readyExecutor(a);
  } catch (err) {
    return { ok: false, reason: (err as Error).message };
  }
  if (ex.publicKey !== al.delegate) return { ok: false, reason: "the executor key on this server is not the approved delegate" };
  const read = await a.allowance.tokenAccount(al.cluster, al.tokenAccount).catch(() => null);
  const trancheRaw = toRawAmount(sizeTokens, al.decimals);
  const check = checkDelegatedTranche({ trancheRaw, remainingRaw: BigInt(al.remainingRaw), onchain: read?.onchain ?? null, executor: ex.publicKey, wallet: s.wallet, mint: al.mint, decimals: al.decimals });
  if (!check.ok) return check;
  // The output account is the source account, which the check above confirmed the wallet owns.
  const proceeds = checkProceedsOwner(read!.onchain.owner, s.wallet);
  if (proceeds) return { ok: false, reason: proceeds };
  const ix = transferCheckedIx({ programId: al.programId, source: al.tokenAccount, mint: al.mint, destination: al.tokenAccount, authority: ex.publicKey, amountRaw: trancheRaw, decimals: al.decimals });
  let sim;
  try {
    const blockhash = await a.allowance.latestBlockhash(al.cluster);
    const message = compileLegacyMessage(s.wallet, [ix], blockhash);
    const tx = withSignature(unsignedTransaction(message), ex.publicKey, ex.sign(message));
    sim = await a.allowance.simulate(al.cluster, b64(tx));
  } catch (err) {
    return { ok: false, reason: `the delegated transfer could not be simulated: ${(err as Error).message}` };
  }
  if (sim.err) return { ok: false, reason: `the delegated transfer failed in simulation: ${JSON.stringify(sim.err)}` };
  const remainingRaw = BigInt(al.remainingRaw) - trancheRaw;
  const remaining = derive("allowance.remaining", Number(remainingRaw) / 10 ** al.decimals, [read!.delegated], now, { unit: "tokens", label: "Allowance left after this sale", key: `${s.runId}:${trancheIndex}` });
  return {
    ok: true,
    payload: { at: now, trancheIndex, amountRaw: trancheRaw.toString(), remainingRaw: remainingRaw.toString(), onchainDelegatedRaw: read!.onchain.delegatedRaw.toString(), simulated: true, values: [read!.delegated, remaining] },
  };
}

/** Writes delegation_revoke_needed once, when the run has stopped while its allowance is still in place. */
export async function flagRevokeNeeded(runId: string): Promise<RunState> {
  const now = new Date().toISOString();
  return appendLatest(runId, "delegation_revoke_needed", (s) => {
    const al = s.allowance;
    if (!al || al.revoked || al.revokeNeeded) return null;
    const reason = revokeNeededReason(s, now);
    return reason ? { at: now, reason } : null;
  });
}
