import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { fetchToken } from '@/features/desk/api'
import { bps, days, taxPct, usd } from '@/features/desk/format'
import { explainDump } from '@steward-pocket/desk'
import { pinWatch, readWatch } from '@/features/desk/local-store'
import { PriceChart } from '@/features/desk/price-chart'
import { RiskBadges } from '@/features/desk/risk-badges'
import { Sourced, walletSaysSource } from '@/features/desk/source-sheet'
import { Attribution, DeskButton, ModeBanner, Stat, priceText } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import { useHolding } from '@/features/desk/use-holding'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

/** The size of the example sale shown for a token the wallet does not hold. */
const EXAMPLE_USD = 2000

export function TokenScreen({ mint }: { mint: string }) {
  const desk = useDesk()
  const router = useRouter()
  const holding = useHolding(mint)
  // Costed at what the wallet really holds. A token that is not held is costed as an example sale, and says so.
  const positionUsd = holding?.usd ? Math.round(holding.usd * 100) / 100 : EXAMPLE_USD
  const token = useQuery({
    // Token data needs no wallet, so a scanned or looked-up mint opens before connect. Plan and Sell still need one.
    enabled: !!mint,
    queryFn: () => fetchToken(desk.apiUrl, mint, desk.account?.address ?? '', desk.mode, positionUsd),
    queryKey: ['token', desk.apiUrl, mint, desk.account?.address, desk.mode, positionUsd],
    // A new balance keeps the old figures up while it loads. Another token never does.
    placeholderData: (previous, query) => (query?.queryKey[2] === mint ? previous : undefined),
  })
  const row = token.data?.row
  // The figures on screen are for the real holding only once they were costed at its size.
  const held = !!row && !!holding?.usd && Math.abs(row.quotedUsd / holding.usd - 1) < 0.05
  const [pinned, setPinned] = useState(() => readWatch().some((item) => item.mint === mint))

  return (
    <ShellUiPage contentContainerClassName="pb-8">
      {!desk.account ? (
        <Text className="text-sm leading-5 text-[#8D9BB5]">Read-only. Connect a wallet on the Portfolio tab to plan or sign a sale.</Text>
      ) : null}
      {token.isLoading ? <ActivityIndicator color="#5B9BFF" /> : null}
      {token.error ? <Text className="text-sm leading-5 text-[#F87171]">{token.error.message}</Text> : null}
      {token.data?.priced === false ? (
        <View className="gap-2 rounded-2xl bg-[#131C2E] px-4 py-4">
          <Text className="text-2xl font-bold text-[#EEF2FA]">No market data</Text>
          <Text className="text-sm leading-6 text-[#EEF2FA]">{token.data.reason}</Text>
          <Text className="text-xs text-[#8D9BB5]">{token.data.mint}</Text>
        </View>
      ) : null}
      {token.data && row ? (
        <>
          <ModeBanner label={token.data.label} note={token.data.source === 'fixture' ? 'Sample numbers, not a live CoinGecko response.' : undefined} />
          <View className="gap-1">
            <Text className="text-3xl font-bold text-[#EEF2FA]">{row.symbol}</Text>
            {row.name.toLowerCase() !== row.symbol.toLowerCase() ? <Text className="text-sm text-[#8D9BB5]">{row.name}</Text> : null}
            <Text selectable className="text-xs text-[#8D9BB5]">{row.mint}</Text>
          </View>
          {token.data.launch ? (
            <View className="gap-1 rounded-2xl border border-[#2563EB] px-4 py-3">
              <Text className="text-xs font-bold tracking-wide text-[#5B9BFF]">
                {token.data.launch.stage === 'curve' ? 'ON THE BONDING CURVE' : 'GRADUATED'} · {token.data.launch.launchpad.toUpperCase()}
              </Text>
              <Text className="text-sm leading-5 text-[#EEF2FA]">{token.data.launch.note}</Text>
            </View>
          ) : null}
          <PriceChart apiUrl={desk.apiUrl} key={row.mint} mint={row.mint} wallet={desk.account?.address ?? ''} />
          <View className="flex-row flex-wrap gap-2">
            <Stat label={held ? 'Wallet says' : 'Example sale'} source={walletSaysSource(row.sources?.price)} value={usd(row.quotedUsd)} />
            <Stat label="Cash out" source={row.sources?.cashOut} value={usd(row.realisableUsd)} />
            <Stat label="Exit cost" source={row.sources?.cashOut} value={bps(row.haircutBps)} />
            <Stat label="Time to exit" source={row.sources?.candles} value={days(row.daysToExit)} />
            <Stat label="Can sell / day" source={row.sources?.candles} value={usd(row.dailyCapacityUsd)} />
            <Stat label="Impact, full size" source={row.sources?.cashOut} value={bps(row.impactAtFullBps)} />
            <Stat label="Pool liquidity" source={row.sources?.liquidity} value={usd(row.reserveUsd)} />
            <Stat label="Volume, 1h" source={row.sources?.liquidity} value={usd(row.volumeH1Usd)} />
            <Stat label="Price" source={row.sources?.price} value={priceText(row.priceUsd)} />
          </View>
          <Text className="text-xs leading-5 text-[#8D9BB5]">
            {held ? '' : `These figures are for an example sale of ${usd(row.quotedUsd)}, not your balance. `}
            {row.impactSource === 'jupiter' ? 'Cash out is a live Jupiter quote.' : 'Cash out is estimated from the size of the pool.'} Hold any number to see where it came from.
          </Text>
          {desk.account ? (
            <View className="flex-row gap-2">
              <DeskButton compact label="Plan an exit" onPress={() => router.push({ pathname: '/plan', params: { mint: row.mint, symbol: row.symbol } })} />
              <DeskButton compact label="Sell in chunks" onPress={() => router.push({ pathname: '/sell/[mint]', params: { mint: row.mint, symbol: row.symbol, tokens: holding ? String(holding.tokens) : '' } })} tone="ghost" />
            </View>
          ) : null}
          <DeskButton
            disabled={pinned}
            label={pinned ? '★ On your watchlist' : '☆ Add to watchlist'}
            onPress={() => {
              pinWatch(row.mint, row.symbol)
              setPinned(true)
            }}
            tone="ghost"
          />
          {row.transferTaxBps ? (
            <Sourced className="gap-1 rounded-2xl border border-[#2563EB] px-4 py-3" label="Transfer tax" source={row.sources?.tax}>
              <Text className="text-xs font-bold tracking-wide text-[#FBBF24]">TRANSFER TAX {taxPct(row.transferTaxBps)}</Text>
              <Text className="text-sm leading-5 text-[#EEF2FA]">
                Transfer tax {taxPct(row.transferTaxBps)}. The token withholds it from every sale. Cash out already takes out {usd(row.transferTaxUsd)} for it.
              </Text>
            </Sourced>
          ) : null}
          <Sourced className="gap-2 rounded-2xl bg-[#131C2E] px-4 py-4" label="Holder race" source={row.sources?.holders}>
            <Text className="text-base font-bold text-[#EEF2FA]">Holder race</Text>
            {row.holder ? (
              <Text className="text-sm leading-5 text-[#EEF2FA]">
                Top holders outside the pool have {row.holder.shareNowPct.toFixed(1)}% now, {Math.abs(row.holder.deltaPp) < 0.05 ? 'no change' : `${row.holder.deltaPp > 0 ? 'up' : 'down'} ${Math.abs(row.holder.deltaPp).toFixed(1)} points`}. {row.holder.sellers} of {row.holder.considered} sold. {row.holder.flagged ? 'That trips the holder alarm, so a sale waits until you say go.' : 'No holder alarm.'}
              </Text>
            ) : (
              <Text className="text-sm leading-5 text-[#8D9BB5]">CoinGecko has no holder list for this token.</Text>
            )}
          </Sourced>
          <View className="gap-2 rounded-2xl bg-[#131C2E] px-4 py-4">
            <Text className="text-base font-bold text-[#EEF2FA]">Liquidity</Text>
            <Sourced label="LP removed, last hour" source={row.sources?.lp}>
            <Text className="text-sm leading-5 text-[#EEF2FA]">
              {row.lpRemovedPct === null
                ? 'No recent liquidity events to check for this pool. That does not block a sale by itself.'
                : `${row.lpRemovedPct.toFixed(1)}% of the pool was pulled out in the last hour, after counting what was added.`}
            </Text>
            </Sourced>
            <Sourced label="Mint, freeze and honeypot" source={row.sources?.security}>
              <RiskBadges security={token.data.security} />
            </Sourced>
          </View>
          <View className="gap-2 rounded-2xl bg-[#131C2E] px-4 py-4">
            <Text className="text-base font-bold text-[#EEF2FA]">Why it might be dumping</Text>
            {explainDump({
              holderSharePct: row.holder?.shareNowPct ?? null,
              largestTradeUsd: token.data.largestTradeUsd ?? null,
              lpRemovedPct: row.lpRemovedPct,
              priceChange1hPct: row.priceChange1hPct ?? null,
              priceChange24hPct: row.priceChange24hPct ?? null,
              reserveUsd: row.reserveUsd,
              volumeH1Usd: row.volumeH1Usd,
              volumeH24Usd: row.volumeH24Usd,
            }).reasons.map((reason) => (
              <View key={reason.text} className="gap-1">
                <Text className="text-sm font-semibold text-[#EEF2FA]">{reason.text}</Text>
                <Text className="text-xs leading-5 text-[#8D9BB5]">{reason.evidence}</Text>
              </View>
            ))}
          </View>
        </>
      ) : null}
      <Attribution />
    </ShellUiPage>
  )
}
