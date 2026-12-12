import { allowanceSentence, bedAndBreakfastWarning, compareLadder, disposeFromPool, estimateCgt, priceLadder, sameDayWarning, type CostPool } from '@steward-pocket/desk'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { fetchPriceOn, fetchToken, sellChunk } from '@/features/desk/api'
import { bps, price as priceText, tokenAmount, usd } from '@/features/desk/format'
import { pushHistory, readGbpPerUsd, readGainsThisYear, readHistory, readPool, writeGbpPerUsd, writePool } from '@/features/desk/local-store'
import { awaitSwap } from '@/features/desk/settle-sale'
import { signTranche } from '@/features/desk/sign-tranche'
import { Attribution, DeskButton, Field, ModeBanner } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import { useHolding } from '@/features/desk/use-holding'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { ellipsify } from '@/features/wallet/util/ellipsify'

/** A share of a balance as text. A large part is whole tokens, since a fraction of one is noise. All stays exact. */
function shareOf(tokens: number, share: number): string {
  const part = (tokens * share) / 100
  return String(share < 100 && part >= 1000 ? Math.floor(part) : part)
}

export function SellScreen({ mint, symbol, tokens }: { mint: string; symbol?: string; tokens?: string }) {
  const desk = useDesk()
  const token = useQuery({
    enabled: !!desk.account,
    queryFn: () => fetchToken(desk.apiUrl, mint, desk.account!.address, desk.mode, 100),
    queryKey: ['token', desk.apiUrl, mint, desk.account?.address, desk.mode, 'sell'],
  })
  const row = token.data?.row
  const holding = useHolding(mint)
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
  // Open at once when there is a saved cost to show, folded away otherwise.
  const [taxOpen, setTaxOpen] = useState(() => !!readPool(mint)?.tokens)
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
        setBasisNote(`CoinGecko price that day was ${priceText(found.priceUsd)}. Enter how many tokens and £ per $ to turn it into a cost.`)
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
      const short = ellipsify(signature, 8)
      let confirmed = true
      // Signed is signed: the button goes at once, and comes back only if the swap did not go through.
      setSigned((current) => ({ ...current, [index]: signature }))
      if (prepared.sign.kind === 'jupiter-swap') {
        setNote('Signed. Waiting for Solana to confirm the swap.')
        const verdict = await awaitSwap(desk.client.rpc, signature, new Date().toISOString())
        if (verdict === 'failed' || verdict === 'dropped') {
          setSigned((current) => Object.fromEntries(Object.entries(current).filter(([key]) => Number(key) !== index)))
          setNote(`Solana rejected the swap, so nothing was sold. ${short}. You can sign it again.`)
          return
        }
        confirmed = verdict === 'landed'
      }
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
      setNote(
        prepared.sign.kind === 'devnet-memo'
          ? `Paper memo signed. ${short}. The next chunk waits for you.`
          : confirmed
            ? `Swap confirmed. ${short}.`
            : `Swap sent. Solana has not confirmed it yet. ${short}. Check your wallet before you sign more.`,
      )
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
      <Text className="text-3xl font-bold text-[#EEF2FA]">{row?.symbol ?? symbol ?? 'Sell'}</Text>
      <View className="gap-2">
        <Field label={holding ? `Tokens to sell, of ${tokenAmount(holding.tokens)}` : 'Tokens to sell'} onChangeText={setSize} placeholder="0" value={size} />
        {holding ? (
          <View className="flex-row gap-2">
            {[25, 50, 100].map((share) => (
              <DeskButton compact key={share} label={share === 100 ? 'All' : `${share}%`} onPress={() => setSize(shareOf(holding.tokens, share))} tone="ghost" />
            ))}
          </View>
        ) : null}
      </View>
      <View className="flex-row gap-2">
        <Field className="flex-1" keyboardType="number-pad" label="Split into (2 to 5)" onChangeText={setParts} value={parts} />
        <Field className="flex-1" label="Lower target each time, %" onChangeText={setStep} value={step} />
      </View>
      {compared ? (
        <View className="gap-2 rounded-2xl bg-[#131C2E] px-4 py-4">
          <Text className="text-base font-bold text-[#EEF2FA]">One sale would clear about {usd(compared.singleOutUsd)}</Text>
          <Text className="text-base text-[#EEF2FA]">Back to back, the chunks clear about {usd(compared.chunkOutUsd)}. That is the same pool, with nobody buying in between.</Text>
          <Text className="text-xs leading-5 text-[#8D9BB5]">A fresh quote of one chunk, repeated {compared.chunks.length} times, would be about {usd(compared.refillRepeatUsd)}. That counts only if the pool is refilled before each chunk. It is not a saving you are owed. Devnet uses the pool reserve. A mainnet sign still asks Jupiter for that chunk.</Text>
          {compared.chunks.map((chunk) => (
            <View key={chunk.index} className="gap-2 border-t border-[#2A3852] pt-3">
              <Text className="text-sm text-[#EEF2FA]">
                Chunk {chunk.index + 1} · {tokenAmount(chunk.tokens)} tokens · about {usd(chunk.outUsd)} · impact {bps(chunk.impactBps)}
                {chunk.targetPriceUsd ? ` · target ${priceText(chunk.targetPriceUsd)}` : ''}
              </Text>
              {tax && chunk.index === 0 ? (
                <Text className="text-sm leading-5 text-[#EEF2FA]">
                  Gain £{tax.gainGbp.toFixed(0)}, est. tax £{tax.taxGbp.toFixed(0)}. {allowanceSentence(tax)} Estimate, not tax advice.
                </Text>
              ) : null}
              {signed[chunk.index] ? (
                <Text className="text-xs text-[#34D399]">Signed {ellipsify(signed[chunk.index]!, 8)}</Text>
              ) : (
                <DeskButton disabled={busy !== null || !desk.account} label={busy === chunk.index ? 'Waiting for the wallet…' : desk.mode === 'judge' ? 'Sign this memo' : 'Sign this swap'} onPress={() => void signOne(chunk.index)} />
              )}
            </View>
          ))}
        </View>
      ) : (
        <Text className="text-sm leading-5 text-[#8D9BB5]">{token.isLoading ? 'Reading the pool' : total > 0 ? 'This token has no pool size to estimate from, so Steward cannot split the sale.' : 'Enter how many tokens to sell. Steward shows what each chunk should bring before you sign anything.'}</Text>
      )}
      {note ? <Text className="text-sm leading-5 text-[#EEF2FA]">{note}</Text> : null}
      <View className="gap-2">
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: taxOpen }} className="min-h-14 flex-row items-center justify-between gap-3 rounded-2xl bg-[#131C2E] px-4 py-3" onPress={() => setTaxOpen((open) => !open)}>
          <View className="flex-1">
            <Text className="text-base font-bold text-[#EEF2FA]">UK capital gains preview</Text>
            <Text className="text-sm text-[#8D9BB5]">Optional. An estimate, not tax advice.</Text>
          </View>
          <Text className="text-base font-semibold text-[#5B9BFF]">{taxOpen ? 'Hide' : 'Show'}</Text>
        </Pressable>
        {taxOpen ? (
          <View className="gap-3">
            <Text className="text-sm leading-5 text-[#8D9BB5]">Section 104 pool, the £3,000 annual exempt amount, and 18% or 24%. Stored only on this phone. Same-day buys should be entered on their own. The 30-day rule is a warning: a buy you have not made yet cannot be matched.</Text>
            <Field label="Tokens you bought (your Section 104 pool)" onChangeText={setCostTokens} value={costTokens} />
            <Field label="What they cost in total, £" onChangeText={setCostGbp} value={costGbp} />
            <Field label="£ for one $" onChangeText={(value) => { setFx(value); if (Number(value) > 0) writeGbpPerUsd(Number(value)) }} placeholder="for example 0.75" value={fx} />
            <Field keyboardType="default" label="Date you bought, if you do not know the cost" onChangeText={setDate} placeholder="dd-mm-yyyy" value={date} />
            <DeskButton label="Use CoinGecko price on that date" onPress={() => void loadDatePrice()} tone="ghost" />
            <DeskButton label={rate === 'higher' ? 'Using higher rate 24%' : 'Using basic rate 18%'} onPress={() => setRate(rate === 'higher' ? 'basic' : 'higher')} tone="ghost" />
            {rate === 'basic' ? <Field label="Taxable income, £" onChangeText={setIncome} value={income} /> : null}
            <DeskButton
              label="Save on this phone"
              onPress={() => {
                writePool({ costGbp: Number(costGbp) || 0, mint, tokens: Number(costTokens) || 0, updatedAt: new Date().toISOString() })
                setBasisNote('Saved on this phone.')
              }}
              tone="ghost"
            />
            {tax ? tax.warnings.map((warning) => <Text key={warning} className="text-xs leading-5 text-[#8D9BB5]">{warning}</Text>) : null}
            {basisNote ? <Text className="text-sm leading-5 text-[#EEF2FA]">{basisNote}</Text> : null}
          </View>
        ) : null}
      </View>
      {!desk.account ? <Text className="text-sm text-[#F87171]">Connect a wallet on the Portfolio tab before signing.</Text> : null}
      <Attribution />
    </ShellUiPage>
  )
}
