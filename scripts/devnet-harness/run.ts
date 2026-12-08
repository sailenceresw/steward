import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import {
  address, createKeyPairSignerFromBytes, createSolanaRpc, getBase64EncodedWireTransaction,
  getSignatureFromTransaction, getBase58Encoder, type Address, type TransactionSendingSigner,
} from '@solana/kit'
import { signTranche } from '@/features/desk/sign-tranche'
import { fetchTokenAccountRent, closeDust, createDemoDust, fetchMintDecimals, fetchTokenAccounts, parseDustAccount, type DustRow } from '@/features/desk/cleanup-tx'

// Devnet only. The harness refuses to run against any other cluster.
const RPC = 'https://api.devnet.solana.com'
const rpc = createSolanaRpc(RPC)
const client = { rpc } as any
const bytes = Uint8Array.from(JSON.parse(readFileSync(process.env.DEVNET_KEYPAIR ?? homedir() + '/secrets/devnet-test.json', 'utf8')))
const kp = await createKeyPairSignerFromBytes(bytes)
const owner = kp.address as Address
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// Stand-in for Mobile Wallet Adapter: signs with the test key and sends to devnet.
const getTransactionSigner = (addr: Address, _slot: bigint): TransactionSendingSigner => ({
  address: addr,
  async signAndSendTransactions(txs: any[]) {
    const out: any[] = []
    for (const tx of txs) {
      const [signed] = await kp.signTransactions([tx])
      const full = { ...tx, signatures: { ...tx.signatures, ...signed } }
      const wire = getBase64EncodedWireTransaction(full)
      try { await rpc.sendTransaction(wire, { encoding: "base64", preflightCommitment: "confirmed" }).send() } catch (e: any) { console.log("LOGS", JSON.stringify(e?.cause?.context?.logs ?? e?.context?.logs ?? null)); throw e }
      out.push(getBase58Encoder().encode(getSignatureFromTransaction(full)))
    }
    return out
  },
} as any)

async function confirm(sig: string) {
  for (let i = 0; i < 40; i++) {
    const { value } = await rpc.getSignatureStatuses([sig as any]).send()
    const s = value[0]
    if (s?.err) throw new Error('tx failed on-chain: ' + JSON.stringify(s.err, (_k, v) => typeof v === 'bigint' ? v.toString() : v))
    if (s && (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized')) return s.confirmationStatus
    await sleep(1000)
  }
  throw new Error('not confirmed')
}
const bal = async () => (await rpc.getBalance(owner, { commitment: 'confirmed' }).send()).value
const report: any[] = []
async function step(name: string, fn: () => Promise<string[] | string>) {
  const before = await bal()
  try {
    const sigs = [fn ? await fn() : ''].flat()
    const st: string[] = []
    for (const s of sigs) st.push(await confirm(s))
    const after = await bal()
    const metas: any[] = []
    for (const g of sigs) { const t: any = await rpc.getTransaction(g as any, { maxSupportedTransactionVersion: 0, encoding: 'json' }).send(); metas.push({ fee: Number(t.meta.fee), ownerDelta: Number(t.meta.postBalances[0] - t.meta.preBalances[0]), slot: Number(t.slot) }) }
    const row = { name, ok: true, sigs, status: st, deltaLamports: Number(after - before), metas }
    report.push(row); console.log(JSON.stringify(row))
    return sigs
  } catch (e: any) {
    const row = { name, ok: false, error: String(e?.message ?? e), cause: e?.cause?.message }
    report.push(row); console.log(JSON.stringify(row)); return []
  }
}

console.log('owner', owner, 'start balance', await bal())
const mode = process.argv[2] ?? 'all'

if (mode === 'all' || mode === 'memo') {
  await step('memo', () => signTranche({
    sign: { kind: 'devnet-memo', memo: 'Steward devnet test: sell tranche 1/3 of DEMO' } as any,
    owner, client, getTransactionSigner,
    signAndSendTransactions: async () => { throw new Error('not used') },
  }))
}
if (mode === 'all' || mode === 'dust') {
  for (let i = 0; i < 2; i++) await step('create-demo-dust#' + (i + 1), () => createDemoDust(client, owner, getTransactionSigner, RPC))
  await sleep(2000)
}
if (mode === 'all' || mode === 'close') {
  const accts = await fetchTokenAccounts(RPC, owner)
  const mints = accts.map((a) => parseDustAccount(a.pubkey, a.data, a.program, null, 0)!.mint)
  const dec = await fetchMintDecimals(RPC, mints)
  const rent165 = await fetchTokenAccountRent(RPC)
  const rows = accts.map((a) => {
    const m = parseDustAccount(a.pubkey, a.data, a.program, null, 0)!.mint
    return parseDustAccount(a.pubkey, a.data, a.program, null, dec[m] ?? 0, rent165)!
  })
  console.log('token accounts', rows.map((r) => ({ a: r.address, kind: r.kind, amt: String(r.amountRaw), rentSol: r.rentSol, reason: r.reason })))
  const sel = rows.filter((r) => r.kind !== 'skip')
  const rentBefore = (await rpc.getBalance(owner).send()).value
  await step('close-dust x' + sel.length, () => closeDust(client, owner, getTransactionSigner, sel))
  const left = await fetchTokenAccounts(RPC, owner)
  console.log('token accounts after', left.length)
}
if (mode === 'e2e') {
  const B = process.env.STEWARD_API ?? 'https://steward-api-avmj.onrender.com'
  const post = async (path: string, body: unknown) => (await fetch(B + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json() as Promise<any>
  const created = await post('/v1/runs', { wallet: owner, mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', mode: 'judge', cluster: 'devnet', rule: 'sell 50% of Bonk over 3 days, max impact 2%', positionUsd: 2500, balanceTokens: 100_000_000 })
  const rid = created.run.id as string
  const chk = await post(`/v1/runs/${rid}/tranches/0/check`, { acknowledgeHolder: true })
  console.log('memo from server:', chk.sign?.memo)
  const sigs = await step('e2e judge tranche 0 memo (server-issued)', () => signTranche({ sign: chk.sign, owner, client, getTransactionSigner, signAndSendTransactions: async () => { throw new Error('n/a') } }))
  const rec = await post(`/v1/runs/${rid}/tranches/0/record`, { signature: sigs[0] })
  console.log('record', rec.recorded, rec.run?.tranches?.[0]?.status)
}
console.log('end balance', await bal())
