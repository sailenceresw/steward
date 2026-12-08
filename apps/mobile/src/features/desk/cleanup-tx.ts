import {
  AccountRole,
  address,
  appendTransactionMessageInstruction,
  assertIsTransactionMessageWithSingleSendingSigner,
  compileTransactionMessage,
  createTransactionMessage,
  generateKeyPairSigner,
  getAddressDecoder,
  getAddressEncoder,
  getBase58Decoder,
  getBase64Decoder,
  getCompiledTransactionMessageEncoder,
  getProgramDerivedAddress,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signAndSendTransactionMessageWithSigners,
  type Address,
  type Instruction,
  type TransactionMessageBytesBase64,
  type TransactionSendingSigner,
} from '@solana/kit'
import { classifyAccount, readTokenAccount } from '@steward-pocket/desk'
import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { assertCanPayTransactionFee } from '@/features/wallet/util/assert-can-pay-transaction-fee'

export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
export const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
const SYSTEM = '11111111111111111111111111111111'
const ATA = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'

export type DustRow = {
  address: string
  mint: string
  program: 'spl' | 'token-2022'
  amountRaw: bigint
  decimals: number
  priceUsd: number | null
  kind: 'empty' | 'dust' | 'valued' | 'skip'
  valueUsd: number | null
  reason: string
  rentSol: number
}

type PocketClient = { rpc: SolanaClient['rpc'] }
type WalletSigner = (address: Address, minContextSlot: bigint) => TransactionSendingSigner

function u64(n: bigint): Uint8Array {
  const out = new Uint8Array(8)
  new DataView(out.buffer).setBigUint64(0, n, true)
  return out
}

function ix(program: string, accounts: Instruction['accounts'], data: Uint8Array) {
  return { programAddress: address(program), accounts, data }
}

/** Rent for a 165-byte token account on mainnet. Devnet's is lower, so the screen asks the RPC (fetchTokenAccountRent). */
const DEFAULT_RENT_165_LAMPORTS = 2_039_280

export async function fetchTokenAccountRent(rpcUrl: string): Promise<number> {
  try {
    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getMinimumBalanceForRentExemption', params: [165] }),
    })
    const json = (await res.json()) as { result?: number }
    return typeof json.result === 'number' && json.result > 0 ? json.result : DEFAULT_RENT_165_LAMPORTS
  } catch {
    return DEFAULT_RENT_165_LAMPORTS
  }
}

export function parseDustAccount(pubkey: string, data: Uint8Array, program: 'spl' | 'token-2022', priceUsd: number | null, decimals: number, rent165Lamports = DEFAULT_RENT_165_LAMPORTS): DustRow | null {
  const fields = readTokenAccount(data)
  if (!fields) return null
  const mint = getAddressDecoder().decode(data.subarray(0, 32))
  const classified = classifyAccount({
    amountRaw: fields.amountRaw,
    decimals,
    priceUsd,
    dataLength: fields.dataLength,
    frozen: fields.frozen,
  })
  return {
    address: pubkey,
    mint,
    program,
    amountRaw: fields.amountRaw,
    decimals,
    priceUsd,
    kind: classified.kind,
    valueUsd: classified.valueUsd,
    reason: classified.reason,
    rentSol: ((fields.dataLength / 165) * rent165Lamports) / 1_000_000_000,
  }
}

export async function fetchMintDecimals(rpcUrl: string, mints: string[]): Promise<Record<string, number>> {
  const unique = [...new Set(mints)].slice(0, 40)
  if (!unique.length) return {}
  const res = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getMultipleAccounts', params: [unique, { encoding: 'base64' }] }),
  })
  const json = (await res.json()) as { result?: { value?: Array<{ data?: [string, string] } | null> } }
  const out: Record<string, number> = {}
  unique.forEach((mint, index) => {
    const encoded = json.result?.value?.[index]?.data?.[0]
    if (!encoded) return
    const raw = globalThis.atob(encoded)
    if (raw.length > 44) out[mint] = raw.charCodeAt(44)
  })
  return out
}

export async function fetchTokenAccounts(rpcUrl: string, owner: string) {
  const rows: Array<{ pubkey: string; data: Uint8Array; program: 'spl' | 'token-2022' }> = []
  for (const [program, id] of [
    ['spl', TOKEN_PROGRAM],
    ['token-2022', TOKEN_2022],
  ] as const) {
    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getTokenAccountsByOwner',
        params: [owner, { programId: id }, { encoding: 'base64' }],
      }),
    })
    const json = (await res.json()) as {
      result?: { value?: Array<{ pubkey: string; account: { data: [string, string] } }> }
      error?: { message?: string }
    }
    if (json.error) throw new Error(json.error.message ?? 'Could not read token accounts')
    for (const row of json.result?.value ?? []) {
      const raw = globalThis.atob(row.account.data[0] ?? '')
      rows.push({ pubkey: row.pubkey, data: Uint8Array.from(raw, (char) => char.charCodeAt(0)), program })
    }
  }
  return rows
}

async function sendMessage(client: PocketClient, owner: Address, getTransactionSigner: WalletSigner, instructions: Array<ReturnType<typeof ix> | Instruction>) {
  const { context, value: latestBlockhash } = await client.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send()
  const signer = getTransactionSigner(owner, context.slot)
  let message: any = pipe(
    createTransactionMessage({ version: 0 }),
    (tx) => setTransactionMessageFeePayerSigner(signer, tx),
    (tx) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, tx),
  )
  for (const instruction of instructions) message = appendTransactionMessageInstruction(instruction as Instruction, message)
  assertIsTransactionMessageWithSingleSendingSigner(message)
  const encoded = getCompiledTransactionMessageEncoder().encode(compileTransactionMessage(message))
  const [{ value: balance }, { value: fee }] = await Promise.all([
    client.rpc.getBalance(signer.address, { commitment: 'confirmed' }).send(),
    client.rpc.getFeeForMessage(getBase64Decoder().decode(encoded) as TransactionMessageBytesBase64, { commitment: 'confirmed' }).send(),
  ])
  assertCanPayTransactionFee({ balance, fee })
  return getBase58Decoder().decode(await signAndSendTransactionMessageWithSigners(message))
}

function burnAndClose(row: DustRow, owner: Address): Instruction[] {
  const program = row.program === 'token-2022' ? TOKEN_2022 : TOKEN_PROGRAM
  const account = address(row.address)
  const mint = address(row.mint)
  const out: Instruction[] = []
  if (row.amountRaw > 0n) {
    const data = new Uint8Array(9)
    data[0] = 8
    data.set(u64(row.amountRaw), 1)
    out.push(ix(program, [
      { address: account, role: AccountRole.WRITABLE },
      { address: mint, role: AccountRole.WRITABLE },
      { address: owner, role: AccountRole.READONLY_SIGNER },
    ], data))
  }
  out.push(ix(program, [
    { address: account, role: AccountRole.WRITABLE },
    { address: owner, role: AccountRole.WRITABLE },
    { address: owner, role: AccountRole.READONLY_SIGNER },
  ], Uint8Array.of(9)))
  return out
}

export async function closeDust(client: PocketClient, owner: Address, getTransactionSigner: WalletSigner, rows: DustRow[]) {
  const signatures: string[] = []
  for (let i = 0; i < rows.length; i += 4) {
    const instructions = rows.slice(i, i + 4).flatMap((row) => burnAndClose(row, owner))
    signatures.push(await sendMessage(client, owner, getTransactionSigner, instructions))
  }
  return signatures
}

async function associated(owner: Address, mint: Address): Promise<Address> {
  const encoder = getAddressEncoder()
  const [ata] = await getProgramDerivedAddress({
    programAddress: address(ATA),
    seeds: [encoder.encode(owner), encoder.encode(address(TOKEN_PROGRAM)), encoder.encode(mint)],
  })
  return ata
}

/**
 * Devnet helper. Creates a new mint and a 1-raw-unit account owned by the wallet,
 * so Close can reclaim the rent. The mint key signs on the phone; the wallet signs the fee.
 */
export async function createDemoDust(client: PocketClient, owner: Address, getTransactionSigner: WalletSigner, rpcUrl: string) {
  const mint = await generateKeyPairSigner()
  const rentRes = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getMinimumBalanceForRentExemption', params: [82] }),
  })
  const rentJson = (await rentRes.json()) as { result?: number; error?: { message?: string } }
  if (!rentJson.result) throw new Error(rentJson.error?.message ?? 'Could not read the rent for a new mint')
  const create = new Uint8Array(52)
  create.set(u64(BigInt(rentJson.result)), 4)
  create.set(u64(82n), 12)
  create.set(getAddressEncoder().encode(address(TOKEN_PROGRAM)), 20)
  const init = new Uint8Array(35) // InitializeMint2: opcode, decimals, mint authority, then a 0 byte for "no freeze authority"
  init[0] = 20
  init[1] = 9 // 9 decimals, so the 1 raw unit is dust and Close needs no value confirmation
  init.set(getAddressEncoder().encode(owner), 2)
  const mintTo = new Uint8Array(9)
  mintTo[0] = 7
  mintTo.set(u64(1n), 1)
  const ata = await associated(owner, mint.address)
  const mintAccount = { address: mint.address, role: AccountRole.WRITABLE_SIGNER as const, signer: mint }
  const instructions = [
    ix(SYSTEM, [
      { address: owner, role: AccountRole.WRITABLE_SIGNER },
      mintAccount,
    ], create),
    ix(TOKEN_PROGRAM, [{ address: mint.address, role: AccountRole.WRITABLE }], init),
    ix(ATA, [
      { address: owner, role: AccountRole.WRITABLE_SIGNER },
      { address: ata, role: AccountRole.WRITABLE },
      { address: owner, role: AccountRole.READONLY },
      { address: mint.address, role: AccountRole.READONLY },
      { address: address(SYSTEM), role: AccountRole.READONLY },
      { address: address(TOKEN_PROGRAM), role: AccountRole.READONLY },
    ], Uint8Array.of(1)),
    ix(TOKEN_PROGRAM, [
      { address: mint.address, role: AccountRole.WRITABLE },
      { address: ata, role: AccountRole.WRITABLE },
      { address: owner, role: AccountRole.READONLY_SIGNER },
    ], mintTo),
  ]
  return sendMessage(client, owner, getTransactionSigner, instructions)
}
