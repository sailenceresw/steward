import {
  AccountRole,
  address,
  appendTransactionMessageInstruction,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Address,
} from "@solana/kit";
import bs58 from "bs58";

/**
 * Devnet drip for the judge path.
 *
 * Public devnet faucets refused airdrops on 7 Dec 2026, so a judge with a fresh
 * Fake Wallet had no fee to sign the guarded memo. The proxy holds a devnet-only
 * keypair and sends a small transfer instead. Devnet SOL has no value; this key
 * must never hold mainnet funds.
 */

/** 0.01 SOL. A memo costs 5,000 lamports, so this covers about 2,000 tranches. */
export const DRIP_LAMPORTS = 10_000_000n;
/** A wallet at or above this balance can already pay for a memo, so it gets no drip. */
export const ENOUGH_LAMPORTS = 1_000_000n;

const SYSTEM_PROGRAM = address("11111111111111111111111111111111");
/** Genesis hash of Solana devnet. The drip refuses to start on any other cluster. */
export const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

/** Throws unless the RPC is devnet, so a mixed-up URL can never make this route spend mainnet SOL. */
export async function assertDevnet(getGenesisHash: () => Promise<string>): Promise<void> {
  const hash = await getGenesisHash();
  if (hash !== DEVNET_GENESIS) throw new Error(`DEVNET_RPC_URL is not devnet (genesis ${hash}). The drip stays off.`);
}

export type Dripper = {
  /** Public key of the faucet, so the docs and the error text can name it. */
  faucet: string;
  balance(owner: string): Promise<bigint>;
  send(owner: string, lamports: bigint): Promise<string>;
};

/** System Program transfer: instruction index 2 (u32 LE), then lamports (u64 LE). */
export function transferData(lamports: bigint): Uint8Array {
  const data = new Uint8Array(12);
  const view = new DataView(data.buffer);
  view.setUint32(0, 2, true);
  view.setBigUint64(4, lamports, true);
  return data;
}

/** Accepts a base58 secret (64 bytes) or the JSON byte array that `solana-keygen` writes. */
export function parseSecret(raw: string): Uint8Array {
  const text = raw.trim();
  const bytes = text.startsWith("[") ? Uint8Array.from(JSON.parse(text) as number[]) : bs58.decode(text);
  if (bytes.length !== 64) throw new Error("DEVNET_FAUCET_SECRET must be a 64-byte secret key");
  return bytes;
}

type BlockhashLifetime = Parameters<typeof setTransactionMessageLifetimeUsingBlockhash>[0];

/** Builds and signs the transfer. Split out so a test can sign one offline. */
export async function buildDripTransaction(
  signer: Awaited<ReturnType<typeof createKeyPairSignerFromBytes>>,
  to: Address,
  lamports: bigint,
  blockhash: BlockhashLifetime,
) {
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(signer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) =>
      appendTransactionMessageInstruction(
        {
          programAddress: SYSTEM_PROGRAM,
          accounts: [
            { address: signer.address, role: AccountRole.WRITABLE_SIGNER, signer },
            { address: to, role: AccountRole.WRITABLE },
          ],
          data: transferData(lamports),
        },
        m,
      ),
  );
  return signTransactionMessageWithSigners(message);
}

/** Returns null when no secret is set, so the route can answer 503 with a reason. */
export async function devnetDripper(secret: string, rpcUrl: string): Promise<Dripper | null> {
  if (!secret.trim()) return null;
  const signer = await createKeyPairSignerFromBytes(parseSecret(secret));
  const rpc = createSolanaRpc(rpcUrl);
  await assertDevnet(async () => String(await rpc.getGenesisHash().send()));
  return {
    faucet: signer.address,
    async balance(owner) {
      const { value } = await rpc.getBalance(address(owner)).send();
      return BigInt(value);
    },
    async send(owner, lamports) {
      const { value: blockhash } = await rpc.getLatestBlockhash().send();
      const signed = await buildDripTransaction(signer, address(owner), lamports, blockhash);
      await rpc.sendTransaction(getBase64EncodedWireTransaction(signed), { encoding: "base64", preflightCommitment: "confirmed" }).send();
      return getSignatureFromTransaction(signed);
    },
  };
}
