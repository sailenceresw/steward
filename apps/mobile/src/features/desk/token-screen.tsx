import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { ActivityIndicator, Text, View } from 'react-native'
import { fetchToken } from '@/features/desk/api'
import { bps, days, taxPct, usd } from '@/features/desk/format'
import { explainDump } from '@steward-pocket/desk'
import { pinWatch } from '@/features/desk/local-store'
import { RiskBadges } from '@/features/desk/risk-badges'
import { Sourced, walletSaysSource } from '@/features/desk/source-sheet'
import { Attribution, DeskButton, ModeBanner, Stat, priceText } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

export function TokenScreen({ mint }: { mint: string }) {
  const desk = useDesk()
  const router = useRouter()
  const token = useQuery({
    // Token data needs no wallet, so a scanned or looked-up mint opens before connect. Plan and Sell still need one.
    enabled: !!mint,
    queryFn: () => fetchToken(desk.apiUrl, mint, desk.account?.address ?? '', desk.mode),
    queryKey: ['token', desk.apiUrl, mint, desk.account?.address, desk.mode],
  })
  const row = token.data?.row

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
            <Text className="text-sm text-[#8D9BB5]">{row.name}</Text>
            <Text className="text-xs text-[#8D9BB5]">{row.mint}</Text>
          </View>
          {token.data.launch ? (
            <View className="gap-1 rounded-2xl border border-[#2563EB] px-4 py-3">
              <Text className="text-xs font-bold tracking-wide text-[#5B9BFF]">
                {token.data.launch.stage === 'curve' ? 'ON THE BONDING CURVE' : 'GRADUATED'} · {token.data.launch.launchpad.toUpperCase()}
              </Text>
              <Text className="text-sm leading-5 text-[#EEF2FA]">{token.data.launch.note}</Text>
            </View>
          ) : null}
          <View className="flex-row flex-wrap gap-2">
            <Stat label="Wallet says" source={walletSaysSource(row.sources?.price)} value={usd(row.quotedUsd)} />
            <Stat label="Cash out" source={row.sources?.cashOut} value={usd(row.realisableUsd)} />
            <Stat label="Exit cost" source={row.sources?.cashOut} value={bps(row.haircutBps)} />
            <Stat label="Days to exit" source={row.sources?.candles} value={days(row.daysToExit)} />
            <Stat label="Can sell / day" source={row.sources?.candles} value={usd(row.dailyCapacityUsd)} />
            <Stat label="Impact, full size" source={row.sources?.cashOut} value={bps(row.impactAtFullBps)} />
            <Stat label="Pool liquidity" source={row.sources?.liquidity} value={usd(row.reserveUsd)} />
            <Stat label="Volume, 1h" source={row.sources?.liquidity} value={usd(row.volumeH1Usd)} />
            <Stat label="Price" source={row.sources?.price} value={priceText(row.priceUsd)} />
          </View>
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
                Top holders outside the pool have {row.holder.shareNowPct.toFixed(1)}% now, {row.holder.deltaPp >= 0 ? 'up' : 'down'} {Math.abs(row.holder.deltaPp).toFixed(1)} points. {row.holder.sellers} of {row.holder.considered} sold. {row.holder.flagged ? 'That trips the holder alarm, so a tranche pauses until you acknowledge it.' : 'No holder alarm.'}
              </Text>
            ) : (
              <Text className="text-sm leading-5 text-[#8D9BB5]">CoinGecko did not return a holder list for this mint.</Text>
            )}
          </Sourced>
          <View className="gap-2 rounded-2xl bg-[#131C2E] px-4 py-4">
            <Text className="text-base font-bold text-[#EEF2FA]">Liquidity</Text>
            <Sourced label="LP removed, last hour" source={row.sources?.lp}>
            <Text className="text-sm leading-5 text-[#EEF2FA]">
              {row.lpRemovedPct === null
                ? 'No liquidity-event sample on this snapshot. The LP-pull guard records that and does not block by itself.'
                : `${row.lpRemovedPct.toFixed(1)}% of pool depth was removed, net of adds, in the last hour of CoinGecko liquidity events.`}
            </Text>
            </Sourced>
            <Sourced label="Mint, freeze and honeypot" source={row.sources?.security}>
              <RiskBadges security={token.data.security} />
            </Sourced>
          </View>
          <Text className="text-xs text-[#8D9BB5]">
            Ladder spot: quote #{row.quoteRank}, exit #{row.exitRank}
            {row.harderThanQuote ? '. Harder to sell than the quote says.' : '.'} Impact source: {row.impactSource === 'jupiter' ? 'Jupiter' : 'paper reserve, because Jupiter has no devnet'}.
          </Text>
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
          <DeskButton label="Pin to watchlist" onPress={() => pinWatch(row.mint, row.symbol)} tone="ghost" />
          <DeskButton label="Sell in chunks" onPress={() => router.push({ pathname: '/sell/[mint]', params: { mint: row.mint, symbol: row.symbol, tokens: String(row.balanceTokens) } })} />
          <DeskButton
            label="Plan an exit"
            onPress={() => router.push({ pathname: '/plan', params: { mint: row.mint, symbol: row.symbol } })}
          />
        </>
      ) : null}
      <Attribution />
    </ShellUiPage>
  )
}
