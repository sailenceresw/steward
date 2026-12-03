import { describe, expect, it } from "vitest";
import { Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { TOKEN_2022, TOKEN_PROGRAM } from "@steward/adapters";
import type { TokenAccountRecord } from "@steward/core";
import { assertCleanupTransaction, closeInstruction } from "../lib/cleanup-tx";

const owner = Keypair.generate();
const W = owner.publicKey.toBase58();
const acc = (programId: string): TokenAccountRecord => ({
  address: Keypair.generate().publicKey.toBase58(),
  programId,
  mint: "M",
  owner: W,
  amountRaw: "0",
  lamports: 1_488_440,
  closeAuthority: null,
  isNative: false,
  withheldRaw: null,
  confidential: false,
});
const blockhash = "11111111111111111111111111111111";

function signed(instructions: ReturnType<typeof closeInstruction>[], payer = owner) {
  const msg = new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: blockhash, instructions }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  tx.sign([payer]);
  return Buffer.from(tx.serialize()).toString("base64");
}

describe("cleanup transactions", () => {
  it("builds CloseAccount as instruction 9 with the account, the wallet as destination and the wallet as signer", () => {
    const a = acc(TOKEN_2022);
    const ix = closeInstruction(a, owner.publicKey);
    expect(ix.programId.toBase58()).toBe(TOKEN_2022);
    expect([...ix.data]).toEqual([9]);
    expect(ix.keys.map((k) => [k.pubkey.toBase58(), k.isSigner, k.isWritable])).toEqual([
      [a.address, false, true],
      [W, false, true],
      [W, true, false],
    ]);
  });

  it("relays only signed close transactions that pay the signing wallet", () => {
    const good = signed([closeInstruction(acc(TOKEN_PROGRAM), owner.publicKey), closeInstruction(acc(TOKEN_2022), owner.publicKey)]);
    expect(() => assertCleanupTransaction(good, W)).not.toThrow();

    // A transfer hidden next to a close is refused.
    const transfer = SystemProgram.transfer({ fromPubkey: owner.publicKey, toPubkey: Keypair.generate().publicKey, lamports: 1 });
    expect(() => assertCleanupTransaction(signed([closeInstruction(acc(TOKEN_PROGRAM), owner.publicKey), transfer as any]), W)).toThrow(/Only token-program/);

    // Rent sent to someone else is refused.
    const thief = Keypair.generate().publicKey;
    const ix = closeInstruction(acc(TOKEN_PROGRAM), owner.publicKey);
    ix.keys[1] = { pubkey: thief, isSigner: false, isWritable: true };
    expect(() => assertCleanupTransaction(signed([ix]), W)).toThrow(/rent must go back/);

    // Another wallet's transaction is refused.
    expect(() => assertCleanupTransaction(good, new PublicKey(Keypair.generate().publicKey).toBase58())).toThrow(/pay for its own/);

    // An unsigned one is refused.
    const msg = new TransactionMessage({ payerKey: owner.publicKey, recentBlockhash: blockhash, instructions: [closeInstruction(acc(TOKEN_PROGRAM), owner.publicKey)] }).compileToV0Message();
    expect(() => assertCleanupTransaction(Buffer.from(new VersionedTransaction(msg).serialize()).toString("base64"), W)).toThrow(/not signed/);
  });
});
