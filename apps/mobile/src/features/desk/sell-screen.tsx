import { allowanceSentence, bedAndBreakfastWarning, compareLadder, disposeFromPool, estimateCgt, priceLadder, sameDayWarning, type CostPool } from '@steward-pocket/desk'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Text, TextInput, View } from 'react-native'
import { fetchPriceOn, fetchToken, sellChunk } from '@/features/desk/api'
import { tokenAmount } from '@/features/desk/format'
import { pushHistory, readGbpPerUsd, readGainsThisYear, readHistory, readPool, writeGbpPerUsd, writePool } from '@/features/desk/local-store'
import { signTranche } from '@/features/desk/sign-tranche'
import { Attribution, DeskButton, ModeBanner } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { ellipsify } from '@/features/wallet/util/ellipsify'

export function SellScreen({ mint, symbol, tokens }: { mint: string; symbol?: string; tokens?: string }) {
  const desk = useDesk()
  const token = useQuery({
    enabled: !!desk.account,
    queryFn: () => fetchToken(desk.apiUrl, mint, desk.account!.address, desk.mode, 100),
    queryKey: ['token', desk.apiUrl, mint, desk.account?.address, desk.mode, 'sell'],
  })
  const row = token.data?.row
  const [size, setSize] = useState(tokens && Number(tokens) > 0 ? tokens : '')
  // A notification can open this screen again with a new size. Copy it in when the params change.
  const [params, setParams] = useState(`${mint}|${tokens}`)
  if (params !== `${mint}|${tokens}`) {
    setParams(`${mint}|${tokens}`)
    if (tokens && Number(tokens) > 0) setSize(tokens)
  }
  const [parts, setParts] = useState('3')
  const [step, setStep] = useState('0')
  const [busy, setBusy] = useState<number | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [signed, setSigned] = useState<Record<number, string>>({})
  const [costTokens, setCostTokens] = useState(() => String(readPool(mint)?.tokens ?? ''))
  const [costGbp, setCostGbp] = useState(() => String(readPool(mint)?.costGbp ?? ''))
  const [fx, setFx] = useState(() => (readGbpPerUsd() ? String(readGbpPerUsd()) : ''))
  const [rate, setRate] = useState<'basic' | 'higher'>('higher')
  const [income, setIncome] = useState('0')
  const [date, setDate] = useState('')
  const [basisNote, setBasisNote] = useState<string | null>(null)

  const total = Number(size)
  const count = Math.max(2, Math.min(5, Math.round(Number(parts) || 2)))
  const price = row?.priceUsd ?? 0
  const reserve = row?.reserveUsd ?? 0
  let compared: ReturnType<typeof compareLadder> | null = null
  if (total > 0 && price > 0 && reserve > 0) {
    try {
      compared = compareLadder({
        priceUsd: price,
        reserveUsd: reserve,
        chunks: priceLadder(total, count, price, Number(step) || 0),
      })
    } catch {
      compared = null
    }
  }

  const gbpPerUsd = Number(fx)
  const pool: CostPool = { tokens: Number(costTokens) || 0, costGbp: Number(costGbp) || 0 }
  const chunkTokens = total > 0 ? total / count : 0
  const proceedsUsd = compared ? compared.chunks[0]?.outUsd ?? chunkTokens * price : chunkTokens * price
  const tax = gbpPerUsd > 0 && pool.tokens > 0 && chunkTokens > 0
    ? estimateCgt({
        gainsAlreadyGbp: readGainsThisYear(),
        pool,
        proceedsGbp: proceedsUsd * gbpPerUsd,
        rate,
        taxableIncomeGbp: rate === 'basic' ? Number(income) || 0 : 0,
        tokensSold: Math.min(chunkTokens, pool.tokens),
        warnings: [bedAndBreakfastWarning(), sameDayWarning(readHistory().filter((entry) => entry.mint === mint).map((entry) => ({ at: entry.at })), new Date().toISOString())].filter((line): line is string => !!line),
      })
    : null

  async function loadDatePrice() {
    if (!/^\d{2}-\d{2}-\d{4}$/.test(date)) {
      setBasisNote('Use dd-mm-yyyy, for example 07-12-2025.')
      return
    }
    try {
      const found = await fetchPriceOn(desk.apiUrl, mint, date)
      if (!found.priced || !found.priceUsd) {
        setBasisNote(found.reason ?? 'No price for that date.')
        return
      }
      if (!(gbpPerUsd > 0) || !(Number(costTokens) > 0)) {
        setBasisNote(`CoinGecko price that day was $${found.priceUsd}. Enter how many tokens and £ per $ to turn it into a cost.`)
        return
      }
      const cost = Number(costTokens) * found.priceUsd * gbpPerUsd
      setCostGbp(cost.toFixed(2))
      setBasisNote(`Cost set from the CoinGecko price on ${date}. It is an approximation of what a buy that day would have cost.`)
    } catch (err) {
      setBasisNote(err instanceof Error ? err.message : 'Could not load that date')
    }
  }

  async function signOne(index: number) {
    if (!desk.account || !compared) return
    const chunk = compared.chunks[index]
    if (!chunk || signed[index]) return
    setBusy(index)
    setNote(null)
    try {
      const prepared = await sellChunk(desk.apiUrl, {
        chunkIndex: index,
        cluster: desk.cluster,
        decimals: token.data?.decimals ?? 0,
        mint,
        mode: desk.mode,
        symbol: row?.symbol ?? symbol ?? 'TOKEN',
        tokens: chunk.tokens,
        wallet: desk.account.address,
      })
      const signature = await signTranche({
        client: desk.client,
        getTransactionSigner: desk.getTransactionSigner,
        owner: desk.account.address,
        sign: prepared.sign,
        signAndSendTransactions: desk.signAndSendTransactions,
      })
      const outUsd = prepared.sign.kind === 'jupiter-swap' ? prepared.sign.outUsd : chunk.outUsd
      let gain: number | null = null
      if (gbpPerUsd > 0 && pool.tokens > 0) {
        const sold = disposeFromPool(pool, chunk.tokens, outUsd * gbpPerUsd)
        gain = sold.gainGbp
        writePool({ mint, tokens: sold.remaining.tokens, costGbp: sold.remaining.costGbp, updatedAt: new Date().toISOString() })
        setCostTokens(String(sold.remaining.tokens))
        setCostGbp(String(sold.remaining.costGbp))
      }
      pushHistory({
        at: new Date().toISOString(),
        chunkIndex: index,
        chunks: compared.chunks.length,
        gainGbp: gain,
        id: signature,
        mint,
        paper: prepared.sign.kind === 'devnet-memo',
        savedUsd: compared.savedUsd / compared.chunks.length,
        signature,
        symbol: row?.symbol ?? symbol ?? 'TOKEN',
        tokens: chunk.tokens,
        usd: outUsd,
      })
      setSigned((current) => ({ ...current, [index]: signature }))
      setNote(prepared.sign.kind === 'devnet-memo' ? `Paper memo signed. ${ellipsify(signature, 8)}. The next chunk waits for you.` : `Swap submitted. ${ellipsify(signature, 8)}.`)
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'The chunk was not signed')
    } finally {
      setBusy(null)
    }
  }

  return (
    <ShellUiPage contentContainerClassName="pb-8">
      <ModeBanner
        label={desk.mode === 'judge' ? 'DEVNET SIGNS A MEMO' : 'MAINNET SIGNS A SWAP'}
        note={desk.mode === 'judge' ? 'Each chunk is a separate devnet memo. Nothing is signed until you tap that chunk. You can stop after any one.' : 'Each chunk is its own Jupiter transaction. Sign one, then decide on the next.'}
      />
      <Text className="text-3xl font-bold text-[#1C1916] dark:text-[#F4EFE6]">{row?.symbol ?? symbol ?? 'Sell'}</Text>
      <TextInput className="rounded-2xl bg-[#1C1916] px-4 py-3 text-base text-[#F4EFE6]" keyboardType="decimal-pad" onChangeText={setSize} placeholder="Tokens to sell" placeholderTextColor="#6F6558" value={size} />
      <View className="flex-row gap-2">
        <TextInput className="flex-1 rounded-2xl bg-[#1C1916] px-4 py-3 text-base text-[#F4EFE6]" keyboardType="number-pad" onChangeText={setParts} placeholder="Chunks 2-5" placeholderTextColor="#6F6558" value={parts} />
        <TextInput className="flex-1 rounded-2xl bg-[#1C1916] px-4 py-3 text-base text-[#F4EFE6]" keyboardType="decimal-pad" onChangeText={setStep} placeholder="Price step %" placeholderTextColor="#6F6558" value={step} />
      </View>
      {compared ? (
        <View className="gap-2 rounded-2xl bg-[#1C1916] px-4 py-4">
          <Text className="text-base font-bold text-[#F4EFE6]">One sale would clear about ${compared.singleOutUsd.toFixed(2)}</Text>
          <Text className="text-base text-[#F4EFE6]">Back to back, the chunks clear about ${compared.chunkOutUsd.toFixed(2)}. That is the same pool, with no refill between sales.</Text>
          <Text className="text-xs leading-5 text-[#A39888]">A fresh quote of one chunk, repeated {compared.chunks.length} times, would be about ${compared.refillRepeatUsd.toFixed(2)}. That counts only if the pool is refilled before each chunk. It is not a saving you are owed. Devnet uses the pool reserve. A mainnet sign still asks Jupiter for that chunk.</Text>
          {compared.chunks.map((chunk) => (
            <View key={chunk.index} className="gap-2 border-t border-[#3A332C] pt-3">
              <Text className="text-sm text-[#F4EFE6]">
                Chunk {chunk.index + 1} · {tokenAmount(chunk.tokens)} tokens · about ${chunk.outUsd.toFixed(2)} · impact {chunk.impactBps.toFixed(0)} bps
                {chunk.targetPriceUsd ? ` · target $${chunk.targetPriceUsd.toPrecision(4)}` : ''}
              </Text>
              {tax && chunk.index === 0 ? (
                <Text className="text-sm leading-5 text-[#F4EFE6]">
                  Gain £{tax.gainGbp.toFixed(0)}, est. tax £{tax.taxGbp.toFixed(0)}. {allowanceSentence(tax)} Estimate, not tax advice.
                </Text>
              ) : null}
              {signed[chunk.index] ? (
                <Text className="text-xs text-[#8FBF9F]">Signed {ellipsify(signed[chunk.index]!, 8)}</Text>
              ) : (
                <DeskButton disabled={busy !== null || !desk.account} label={busy === chunk.index ? 'Waiting for the wallet…' : desk.mode === 'judge' ? 'Sign this memo' : 'Sign this swap'} onPress={() => void signOne(chunk.index)} />
              )}
            </View>
          ))}
        </View>
      ) : (
        <Text className="text-sm leading-5 text-[#6F6558] dark:text-[#A39888]">Enter a size. A pool with depth is needed before the ladder can estimate impact.</Text>
      )}
      {note ? <Text className="text-sm leading-5 text-[#1C1916] dark:text-[#F4EFE6]">{note}</Text> : null}
      <View className="gap-2">
        <Text className="text-base font-bold text-[#1C1916] dark:text-[#F4EFE6]">UK capital gains preview</Text>
        <Text className="text-sm leading-5 text-[#6F6558] dark:text-[#A39888]">Section 104 pool, the £3,000 annual exempt amount, and 18% or 24%. Stored only on this phone. Same-day buys should be entered on their own. The 30-day rule is a warning: a buy you have not made yet cannot be matched. Estimate, not tax advice.</Text>
        <TextInput className="rounded-2xl bg-[#1C1916] px-4 py-3 text-[#F4EFE6]" keyboardType="decimal-pad" onChangeText={setCostTokens} placeholder="Tokens in the pool" placeholderTextColor="#6F6558" value={costTokens} />
        <TextInput className="rounded-2xl bg-[#1C1916] px-4 py-3 text-[#F4EFE6]" keyboardType="decimal-pad" onChangeText={setCostGbp} placeholder="Total cost £" placeholderTextColor="#6F6558" value={costGbp} />
        <TextInput className="rounded-2xl bg-[#1C1916] px-4 py-3 text-[#F4EFE6]" keyboardType="decimal-pad" onChangeText={(value) => { setFx(value); if (Number(value) > 0) writeGbpPerUsd(Number(value)) }} placeholder="£ per $" placeholderTextColor="#6F6558" value={fx} />
        <TextInput className="rounded-2xl bg-[#1C1916] px-4 py-3 text-[#F4EFE6]" onChangeText={setDate} placeholder="Buy date dd-mm-yyyy" placeholderTextColor="#6F6558" value={date} />
        <DeskButton label="Use CoinGecko price on that date" onPress={() => void loadDatePrice()} tone="ghost" />
        <DeskButton label={rate === 'higher' ? 'Using higher rate 24%' : 'Using basic rate 18%'} onPress={() => setRate(rate === 'higher' ? 'basic' : 'higher')} tone="ghost" />
        {rate === 'basic' ? <TextInput className="rounded-2xl bg-[#1C1916] px-4 py-3 text-[#F4EFE6]" keyboardType="decimal-pad" onChangeText={setIncome} placeholder="Taxable income £" placeholderTextColor="#6F6558" value={income} /> : null}
        <DeskButton
          label="Save this pool"
          onPress={() => {
            writePool({ costGbp: Number(costGbp) || 0, mint, tokens: Number(costTokens) || 0, updatedAt: new Date().toISOString() })
            setBasisNote('Pool saved on this phone.')
          }}
          tone="ghost"
        />
        {tax ? tax.warnings.map((warning) => <Text key={warning} className="text-xs leading-5 text-[#6F6558] dark:text-[#A39888]">{warning}</Text>) : null}
        {basisNote ? <Text className="text-sm leading-5 text-[#1C1916] dark:text-[#F4EFE6]">{basisNote}</Text> : null}
      </View>
      {!desk.account ? <Text className="text-sm text-[#E07A5F]">Connect a wallet on the Book tab before signing.</Text> : null}
      <Attribution />
    </ShellUiPage>
  )
}
