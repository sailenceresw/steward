import { PublicKey, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import type { TokenAccountRecord } from "@steward/core";
import { getAdapters, TOKEN_2022, TOKEN_PROGRAM } from "@steward/adapters";

/** CloseAccount is instruction 9 in both token programs, with no other data. */
const CLOSE_ACCOUNT = 9;
const TOKEN_PROGRAMS = new Set([TOKEN_PROGRAM, TOKEN_2022]);

/**
 * CloseAccount for one empty token account, rent back to the wallet. Accounts, in the order the
 * programs expect: the account to close (writable), the destination (writable), the owner (signer).
 */
export function closeInstruction(account: TokenAccountRecord, wallet: PublicKey): TransactionInstruction {
  if (!TOKEN_PROGRAMS.has(account.programId)) throw new Error(`Not a token program: ${account.programId}`);
  return new TransactionInstruction({
    programId: new PublicKey(account.programId),
    keys: [
      { pubkey: new PublicKey(account.address), isSigner: false, isWritable: true },
      { pubkey: wallet, isSigner: false, isWritable: true },
      { pubkey: wallet, isSigner: true, isWritable: false },
    ],
    data: Buffer.from([CLOSE_ACCOUNT]),
  });
}

export type PreparedCleanupTx = {
  transaction: string;
  accounts: string[];
  lamports: number;
  simulation: { ok: boolean; error: string | null; unitsConsumed: number | null };
};

/** Unsigned close transactions with a fresh blockhash, each simulated on the current chain before it is handed out. */
export async function prepareCleanup(wallet: string, batches: TokenAccountRecord[][]): Promise<PreparedCleanupTx[]> {
  const rpc = getAdapters().solana;
  const payer = new PublicKey(wallet);
  const { blockhash } = await rpc.latestBlockhash();
  const out: PreparedCleanupTx[] = [];
  for (const batch of batches) {
    const message = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: batch.map((a) => closeInstruction(a, payer)) }).compileToV0Message();
    const transaction = Buffer.from(new VersionedTransaction(message).serialize()).toString("base64");
    const sim = await rpc.simulate(transaction).catch((e: Error) => ({ err: e.message, logs: [] as string[], unitsConsumed: null }));
    out.push({
      transaction,
      accounts: batch.map((a) => a.address),
      lamports: batch.reduce((s, a) => s + a.lamports, 0),
      simulation: { ok: sim.err === null, error: sim.err === null ? null : typeof sim.err === "string" ? sim.err : JSON.stringify(sim.err), unitsConsumed: sim.unitsConsumed },
    });
  }
  return out;
}

/**
 * Checks a signed transaction before relaying it: the wallet pays and signed, and every
 * instruction is a token-program CloseAccount that sends the rent to that wallet. Anything else is
 * refused, so this route cannot be used to relay other transactions.
 */
export function assertCleanupTransaction(base64: string, wallet: string): VersionedTransaction {
  const tx = VersionedTransaction.deserialize(Buffer.from(base64, "base64"));
  const msg = tx.message;
  const keys = msg.staticAccountKeys.map((k) => k.toBase58());
  if (msg.addressTableLookups.length) throw new Error("Cleanup transactions do not use lookup tables");
  if (keys[0] !== wallet) throw new Error("The wallet must pay for its own cleanup");
  if (!tx.signatures[0] || tx.signatures[0].every((b) => b === 0)) throw new Error("The transaction is not signed");
  if (msg.compiledInstructions.length === 0) throw new Error("The transaction has no instructions");
  for (const ix of msg.compiledInstructions) {
    const program = keys[ix.programIdIndex];
    if (!TOKEN_PROGRAMS.has(program)) throw new Error("Only token-program CloseAccount instructions are allowed");
    if (ix.data.length !== 1 || ix.data[0] !== CLOSE_ACCOUNT) throw new Error("Only CloseAccount instructions are allowed");
    if (ix.accountKeyIndexes.length !== 3) throw new Error("A CloseAccount instruction takes three accounts");
    if (keys[ix.accountKeyIndexes[1]] !== wallet || keys[ix.accountKeyIndexes[2]] !== wallet) throw new Error("The rent must go back to the wallet that signs");
  }
  return tx;
}
