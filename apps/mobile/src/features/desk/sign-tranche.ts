import { getAddMemoInstruction } from '@solana-program/memo'
import {
  address,
  appendTransactionMessageInstruction,
  assertIsTransactionMessageWithSingleSendingSigner,
  compileTransactionMessage,
  createTransactionMessage,
  getBase58Decoder,
  getBase64Decoder,
  getBase64Encoder,
  getCompiledTransactionMessageEncoder,
  getTransactionDecoder,
  lamports,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signAndSendTransactionMessageWithSigners,
  type Address,
  type Lamports,
  type Transaction,
  type TransactionMessageBytesBase64,
  type TransactionSendingSigner,
} from '@solana/kit'
import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'

type PocketClient = { rpc: SolanaClient['rpc'] }
import { assertCanPayTransactionFee } from '@/features/wallet/util/assert-can-pay-transaction-fee'
import type { SignRequest } from '@/features/desk/types'

/**
 * Judge mode signs a devnet memo through the same Mobile Wallet Adapter
 * sign-and-send path as the official template. A mainnet tranche signs the
 * Jupiter swap transaction the proxy built after the guards passed.
 */
export async function signTranche({
  sign,
  owner,
  client,
  getTransactionSigner,
  signAndSendTransactions,
}: {
  sign: SignRequest
  owner: Address
  client: PocketClient
  getTransactionSigner: (address: Address, minContextSlot: bigint) => TransactionSendingSigner
  signAndSendTransactions: (transaction: Transaction, minContextSlot: bigint) => Promise<unknown>
}): Promise<string> {
  if (sign.kind === 'devnet-memo') {
    return signMemo({ client, getTransactionSigner, owner, text: sign.memo })
  }
  const {
    context: { slot },
  } = await client.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send()
  const tx = getTransactionDecoder().decode(getBase64Encoder().encode(sign.transaction))
  const signed = await signAndSendTransactions(tx, slot)
  return signatureText(signed)
}

async function signMemo({
  client,
  getTransactionSigner,
  owner,
  text,
}: {
  client: PocketClient
  getTransactionSigner: (address: Address, minContextSlot: bigint) => TransactionSendingSigner
  owner: Address
  text: string
}) {
  const {
    context: { slot: minContextSlot },
    value: latestBlockhash,
  } = await client.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send()
  const transactionSigner = getTransactionSigner(owner, minContextSlot)
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (tx) => setTransactionMessageFeePayerSigner(transactionSigner, tx),
    (tx) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, tx),
    (tx) => appendTransactionMessageInstruction(getAddMemoInstruction({ memo: text }), tx),
  )
  assertIsTransactionMessageWithSingleSendingSigner(message)
  const encoded = getCompiledTransactionMessageEncoder().encode(compileTransactionMessage(message))
  const [{ value: balance }, { value: fee }] = await Promise.all([
    client.rpc.getBalance(transactionSigner.address, { commitment: 'confirmed' }).send(),
    client.rpc
      .getFeeForMessage(getBase64Decoder().decode(encoded) as TransactionMessageBytesBase64, {
        commitment: 'confirmed',
      })
      .send(),
  ])
  assertCanPayTransactionFee({ balance, fee })
  const signatureBytes = await signAndSendTransactionMessageWithSigners(message)
  return getBase58Decoder().decode(signatureBytes)
}

const DEVNET_AIRDROP_RPCS = [
  'https://api.devnet.solana.com',
  'https://devnet.solana.publicnode.com',
  'https://rpc.ankr.com/solana_devnet',
  'https://solana-devnet.drpc.org',
]

/** Tries public devnet RPC faucets. No login, no key. Throws when every endpoint refuses. */
export async function airdropDevnetSol(
  client: { rpc: { requestAirdrop(owner: Address, amount: Lamports): { send(): Promise<string> } } },
  owner: Address,
) {
  const errors: string[] = []
  try {
    return await client.rpc.requestAirdrop(address(owner), lamports(1_000_000_000n)).send()
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'cluster airdrop failed')
  }
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'requestAirdrop', params: [owner, 1_000_000_000] })
  for (const url of DEVNET_AIRDROP_RPCS) {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
      const json = (await res.json()) as { result?: string; error?: { message?: string } }
      if (typeof json.result === 'string' && json.result.length > 0) return json.result
      errors.push(json.error?.message ?? `HTTP ${res.status}`)
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'request failed')
    }
  }
  const closed = errors.some((line) => line.includes('410') || /faucet is closed/i.test(line))
  throw new Error(
    closed
      ? 'Public devnet faucets refused the airdrop (HTTP 410). Request 1 SOL at https://faucet.solana.com for the address on this screen, then tap the sign button once.'
      : `Airdrop failed. ${errors[0] ?? 'No public endpoint responded.'}`,
  )
}

function signatureText(value: unknown): string {
  if (typeof value === 'string') return value
  if (value instanceof Uint8Array) return getBase58Decoder().decode(value)
  throw new Error('The wallet submitted the transaction but returned no signature.')
}
