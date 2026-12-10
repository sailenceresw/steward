import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { ActivityIndicator, Text, View } from 'react-native'
import { fetchToken } from '@/features/desk/api'
import { bps, days, taxPct, usd } from '@/features/desk/format'
import { explainDump } from '@steward-pocket/desk'
import { pinWatch } from '@/features/desk/local-store'
import { Attribution, DeskButton, ModeBanner, Stat, priceText } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

export function TokenScreen({ mint }: { mint: string }) {
  const desk = useDesk()
  const router = useRouter()
  const token = useQuery({
    enabled: !!desk.account && !!mint,
    queryFn: () => fetchToken(desk.apiUrl, mint, desk.account!.address, desk.mode),
    queryKey: ['token', desk.apiUrl, mint, desk.account?.address, desk.mode],
  })
  const row = token.data?.row

  return (
    <ShellUiPage contentContainerClassName="pb-8">
      {!desk.account ? (
        <Text className="text-base leading-6 text-[#1C1916] dark:text-[#F4EFE6]">Connect a wallet on the Book tab, then open this mint again.</Text>
      ) : null}
      {token.isLoading ? <ActivityIndicator color="#E8A54B" /> : null}
      {token.error ? <Text className="text-sm leading-5 text-[#E07A5F]">{token.error.message}</Text> : null}
      {token.data?.priced === false ? (
        <View className="gap-2 rounded-2xl bg-[#1C1916] px-4 py-4">
          <Text className="text-2xl font-bold text-[#F4EFE6]">No market data</Text>
          <Text className="text-sm leading-6 text-[#F4EFE6]">{token.data.reason}</Text>
          <Text className="text-xs text-[#A39888]">{token.data.mint}</Text>
        </View>
      ) : null}
      {token.data && row ? (
        <>
          <ModeBanner label={token.data.label} note={token.data.source === 'fixture' ? 'Sample numbers, not a live CoinGecko response.' : undefined} />
          <View className="gap-1">
            <Text className="text-3xl font-bold text-[#1C1916] dark:text-[#F4EFE6]">{row.symbol}</Text>
            <Text className="text-sm text-[#6F6558] dark:text-[#A39888]">{row.name}</Text>
            <Text className="text-xs text-[#6F6558] dark:text-[#A39888]">{row.mint}</Text>
          </View>
          {token.data.launch ? (
            <View className="gap-1 rounded-2xl border border-[#E8A54B] px-4 py-3">
              <Text className="text-xs font-bold tracking-wide text-[#E8A54B]">
                {token.data.launch.stage === 'curve' ? 'ON THE BONDING CURVE' : 'GRADUATED'} · {token.data.launch.launchpad.toUpperCase()}
              </Text>
              <Text className="text-sm leading-5 text-[#1C1916] dark:text-[#F4EFE6]">{token.data.launch.note}</Text>
            </View>
          ) : null}
          <View className="flex-row flex-wrap gap-2">
            <Stat label="Quoted" value={usd(row.quotedUsd)} />
            <Stat label="Would clear" value={usd(row.realisableUsd)} />
            <Stat label="Haircut" value={bps(row.haircutBps)} />
            <Stat label="Days to exit" value={days(row.daysToExit)} />
            <Stat label="Sellable / day" value={usd(row.dailyCapacityUsd)} />
            <Stat label="Impact, full size" value={bps(row.impactAtFullBps)} />
            <Stat label="Pool liquidity" value={usd(row.reserveUsd)} />
            <Stat label="Volume, 1h" value={usd(row.volumeH1Usd)} />
            <Stat label="Price" value={priceText(row.priceUsd)} />
          </View>
          {row.transferTaxBps ? (
            <View className="gap-1 rounded-2xl border border-[#E8A54B] px-4 py-3">
              <Text className="text-xs font-bold tracking-wide text-[#E8A54B]">TRANSFER TAX {taxPct(row.transferTaxBps)}</Text>
              <Text className="text-sm leading-5 text-[#1C1916] dark:text-[#F4EFE6]">
                Transfer tax {taxPct(row.transferTaxBps)}. The token withholds it from every sale. Would clear already takes out {usd(row.transferTaxUsd)} for it.
              </Text>
            </View>
          ) : null}
          <View className="gap-2 rounded-2xl bg-[#1C1916] px-4 py-4">
            <Text className="text-base font-bold text-[#F4EFE6]">Holder race</Text>
            {row.holder ? (
              <Text className="text-sm leading-5 text-[#F4EFE6]">
                Top holders outside the pool have {row.holder.shareNowPct.toFixed(1)}% now, {row.holder.deltaPp >= 0 ? 'up' : 'down'} {Math.abs(row.holder.deltaPp).toFixed(1)} points. {row.holder.sellers} of {row.holder.considered} sold. {row.holder.flagged ? 'That trips the holder alarm, so a tranche pauses until you acknowledge it.' : 'No holder alarm.'}
              </Text>
            ) : (
              <Text className="text-sm leading-5 text-[#A39888]">CoinGecko did not return a holder list for this mint.</Text>
            )}
          </View>
          <View className="gap-2 rounded-2xl bg-[#1C1916] px-4 py-4">
            <Text className="text-base font-bold text-[#F4EFE6]">Liquidity</Text>
            <Text className="text-sm leading-5 text-[#F4EFE6]">
              {row.lpRemovedPct === null
                ? 'No liquidity-event sample on this snapshot. The LP-pull guard records that and does not block by itself.'
                : `${row.lpRemovedPct.toFixed(1)}% of pool depth was removed, net of adds, in the last hour of CoinGecko liquidity events.`}
            </Text>
            <Text className="text-sm leading-5 text-[#A39888]">
              Mint authority {token.data.security?.mintAuthority ?? 'cleared'}. Freeze authority {token.data.security?.freezeAuthority ?? 'cleared'}. Honeypot flag {token.data.security?.honeypot ?? 'unknown'}.
            </Text>
          </View>
          <Text className="text-xs text-[#6F6558] dark:text-[#A39888]">
            Ladder spot: quote #{row.quoteRank}, exit #{row.exitRank}
            {row.harderThanQuote ? '. Harder to sell than the quote says.' : '.'} Impact source: {row.impactSource === 'jupiter' ? 'Jupiter' : 'paper reserve, because Jupiter has no devnet'}.
          </Text>
          <View className="gap-2 rounded-2xl bg-[#1C1916] px-4 py-4">
            <Text className="text-base font-bold text-[#F4EFE6]">Why it might be dumping</Text>
            {explainDump({
              holderSharePct: row.holder?.shareNowPct ?? null,
              largestTradeUsd: null,
              lpRemovedPct: row.lpRemovedPct,
              priceChange1hPct: row.priceChange1hPct ?? null,
              priceChange24hPct: row.priceChange24hPct ?? null,
              reserveUsd: row.reserveUsd,
              volumeH1Usd: row.volumeH1Usd,
              volumeH24Usd: row.volumeH24Usd,
            }).reasons.map((reason) => (
              <View key={reason.text} className="gap-1">
                <Text className="text-sm font-semibold text-[#F4EFE6]">{reason.text}</Text>
                <Text className="text-xs leading-5 text-[#A39888]">{reason.evidence}</Text>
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
