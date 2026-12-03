/** A token account as read from chain, with only what the close rules need. */
export type TokenAccountRecord = {
  address: string;
  /** The token program that owns the account: classic Token or Token-2022. */
  programId: string;
  mint: string;
  owner: string;
  /** Raw token amount, as the integer string the chain returns. */
  amountRaw: string;
  /** SOL held by the account, in lamports. This is what closing it returns. */
  lamports: number;
  closeAuthority: string | null;
  isNative: boolean;
  /** Token-2022 transfer fees withheld in the account, raw. Null when the account has no such extension. */
  withheldRaw: string | null;
  /** True when the account carries a Token-2022 confidential-transfer extension. */
  confidential: boolean;
};

export type CloseCheck = { ok: true } | { ok: false; reason: string };

export const LAMPORTS_PER_SOL = 1_000_000_000;
/** Closes per transaction. Each close adds one account key and a short instruction, so twenty stay well under the size limit. */
export const CLOSES_PER_TX = 20;

const isZero = (raw: string | null) => raw === null || /^0+$/.test(raw.trim());

/**
 * Whether the wallet alone can close an empty account. Mirrors the token programs' CloseAccount:
 * the token amount must be zero, and the signer is the close authority when one is set, otherwise
 * the owner. Token-2022 accounts with withheld fees or confidential balances are skipped, because
 * those must be cleared first. Accounts that still hold tokens are not empty and are not checked.
 */
export function closeCheck(a: TokenAccountRecord, wallet: string): CloseCheck {
  if (a.owner !== wallet) return { ok: false, reason: "not owned by this wallet" };
  if (a.closeAuthority && a.closeAuthority !== wallet) return { ok: false, reason: "another wallet holds the close authority" };
  if (!isZero(a.withheldRaw)) return { ok: false, reason: "still holds withheld transfer fees, which must be harvested to the mint first" };
  if (a.confidential) return { ok: false, reason: "has a confidential-transfer extension, which must be emptied first" };
  if (!(a.lamports > 0)) return { ok: false, reason: "holds no SOL to reclaim" };
  return { ok: true };
}

export type CleanupPlan = {
  wallet: string;
  close: TokenAccountRecord[];
  skipped: Array<{ address: string; mint: string; lamports: number; reason: string }>;
  /** Account addresses per transaction, in order. */
  batches: TokenAccountRecord[][];
  lamports: number;
  /** Token accounts that still hold tokens. They are left alone. */
  holding: number;
};

/** Splits a wallet's token accounts into the empty ones it can close, the empty ones it cannot, and the rest. */
export function cleanupPlan(accounts: TokenAccountRecord[], wallet: string, perTx = CLOSES_PER_TX): CleanupPlan {
  const close: TokenAccountRecord[] = [];
  const skipped: CleanupPlan["skipped"] = [];
  let holding = 0;
  for (const a of accounts) {
    if (!isZero(a.amountRaw)) {
      holding++;
      continue;
    }
    const c = closeCheck(a, wallet);
    if (c.ok) close.push(a);
    else skipped.push({ address: a.address, mint: a.mint, lamports: a.lamports, reason: c.reason });
  }
  // Largest deposits first, so a wallet that signs only the first transaction gets the most back.
  close.sort((x, y) => y.lamports - x.lamports || x.address.localeCompare(y.address));
  const batches: TokenAccountRecord[][] = [];
  for (let i = 0; i < close.length; i += perTx) batches.push(close.slice(i, i + perTx));
  return { wallet, close, skipped, batches, lamports: close.reduce((s, a) => s + a.lamports, 0), holding };
}
