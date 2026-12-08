import nacl from "tweetnacl";
import bs58 from "bs58";
import { address, blockhash, createKeyPairSignerFromBytes, getBase64EncodedWireTransaction, getSignatureFromTransaction } from "@solana/kit";
import { describe, expect, it } from "vitest";
import { assertDevnet, buildDripTransaction, DEVNET_GENESIS, devnetDripper, parseSecret, transferData } from "./drip";

describe("drip helpers", () => {
  it("encodes a System Program transfer", () => {
    const data = transferData(10_000_000n);
    expect([...data.slice(0, 4)]).toEqual([2, 0, 0, 0]);
    expect(new DataView(data.buffer).getBigUint64(4, true)).toBe(10_000_000n);
  });

  it("reads a base58 secret and a solana-keygen JSON array to the same key", async () => {
    const kp = nacl.sign.keyPair();
    const fromBase58 = await createKeyPairSignerFromBytes(parseSecret(bs58.encode(kp.secretKey)));
    const fromJson = await createKeyPairSignerFromBytes(parseSecret(JSON.stringify([...kp.secretKey])));
    expect(fromBase58.address).toBe(bs58.encode(kp.publicKey));
    expect(fromJson.address).toBe(fromBase58.address);
  });

  it("refuses a secret of the wrong length", () => {
    expect(() => parseSecret(bs58.encode(new Uint8Array(32)))).toThrow(/64-byte/);
  });

  it("signs a transfer from the faucet offline", async () => {
    const kp = nacl.sign.keyPair();
    const signer = await createKeyPairSignerFromBytes(kp.secretKey);
    const to = address(bs58.encode(nacl.sign.keyPair().publicKey));
    const tx = await buildDripTransaction(signer, to, 10_000_000n, {
      blockhash: blockhash("EETubP5AKHgjPAhzPAFcb8BAY1hMH639CWCFTqi3hq1k"),
      lastValidBlockHeight: 100n,
    });
    expect(getSignatureFromTransaction(tx)).toMatch(/^[1-9A-HJ-NP-Za-km-z]{80,90}$/);
    expect(getBase64EncodedWireTransaction(tx).length).toBeGreaterThan(100);
  });

  it("refuses any cluster other than devnet", async () => {
    await expect(assertDevnet(async () => DEVNET_GENESIS)).resolves.toBeUndefined();
    // Mainnet beta genesis hash.
    await expect(assertDevnet(async () => "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d")).rejects.toThrow(/not devnet/);
  });

  it("stays off without a secret", async () => {
    expect(await devnetDripper("", "https://api.devnet.solana.com")).toBeNull();
  });
});
