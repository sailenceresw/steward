import { useMemo, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'

import { BarChart, CHART } from '@/features/desk/bar-chart'
import data from '@/features/desk/data/backtest-all.json'
import { DeskButton } from '@/features/desk/ui'

/** One tested token, as scripts/backtest-summary.cjs writes it. */
type Row = [symbol: string, mint: string, band: string, oneSwapPct: number, planPct: number | null, soldPct: number, quoted: number]
type Band = (typeof data.bands)[number]

const ROWS = data.rows as unknown as Row[]
const PAGE = 40

/** One-swap Exit cost buckets, in percent of the bag. Over 50% matches the headline count. */
const BUCKETS: { key: string; label: string; test: (v: number) => boolean }[] = [
  { key: 'lt1', label: 'Under 1%', test: (v) => v < 1 },
  { key: '1-5', label: '1% to 5%', test: (v) => v >= 1 && v < 5 },
  { key: '5-10', label: '5% to 10%', test: (v) => v >= 5 && v < 10 },
  { key: '10-25', label: '10% to 25%', test: (v) => v >= 10 && v < 25 },
  { key: '25-50', label: '25% to 50%', test: (v) => v >= 25 && v <= 50 },
  { key: 'gt50', label: 'Over 50%', test: (v) => v > 50 },
]

/** Rounded up to the next $500, so "above about" stays true. */
const capReached = Math.ceil(data.smallestCapUsd / 500) * 500

const usd0 = (v: number) => `$${Math.round(v).toLocaleString('en-US')}`
const count = (v: number) => v.toLocaleString('en-US')
/** A cost that rounds to zero is still a cost, so it reads as below the last digit shown. */
const loss = (v: number | null, dp = 1) => {
  if (v === null) return 'sold nothing'
  if (v.toFixed(dp) === (0).toFixed(dp)) return `<${(10 ** -dp).toFixed(dp)}%`
  return `-${v.toFixed(dp)}%`
}

function runDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Red past half the bag, amber past a tenth. */
function lossColor(v: number) {
  if (v >= 50) return 'text-[#F87171]'
  if (v >= 10) return 'text-[#FBBF24]'
  return 'text-[#EEF2FA]'
}

function Box({ children }: { children: React.ReactNode }) {
  return <View className="gap-3 rounded-2xl bg-[#131C2E] px-4 py-4">{children}</View>
}

function BandRow({ band, head }: { band?: Band; head?: boolean }) {
  const cell = head ? 'text-xs font-bold text-[#8D9BB5]' : 'text-sm text-[#EEF2FA]'
  return (
    <View className="flex-row items-center gap-2">
      <Text className={`flex-[1.6] ${cell}`} numberOfLines={1}>
        {head ? 'Market cap' : band!.band}
      </Text>
      <Text className={`flex-1 text-right ${cell}`}>{head ? 'Tokens' : count(band!.tested)}</Text>
      <Text className={`flex-1 text-right ${head ? cell : `text-sm ${lossColor(band!.medianOneSwapPct ?? 0)}`}`}>
        {head ? 'One swap' : loss(band!.medianOneSwapPct)}
      </Text>
      <Text className={`flex-1 text-right ${cell}`}>{head ? 'Plan' : loss(band!.medianPlanPct, 2)}</Text>
      <Text className={`flex-1 text-right ${cell}`}>{head ? 'Sold' : `${band!.medianPlanSoldPct ?? 0}%`}</Text>
    </View>
  )
}

function TokenRow({ row, onOpen }: { row: Row; onOpen: (mint: string) => void }) {
  const [symbol, mint, band, oneSwap, plan, sold, quoted] = row
  return (
    <Pressable
      accessibilityHint="Opens the token"
      accessibilityRole="button"
      className="flex-row items-center gap-3 border-t border-[#1E2A40] py-3"
      onPress={() => onOpen(mint)}
    >
      <View className="flex-1 gap-0.5">
        <Text className="text-base font-semibold text-[#EEF2FA]" numberOfLines={1}>
          {symbol}
        </Text>
        <Text className="text-xs text-[#8D9BB5]">{band}</Text>
      </View>
      <View className="items-end gap-0.5">
        <Text className={`text-base font-semibold ${lossColor(oneSwap)}`}>
          One swap {loss(oneSwap)}
          {quoted ? '' : '*'}
        </Text>
        <Text className="text-xs text-[#8D9BB5]">
          {plan === null ? 'Plan sold nothing' : `Plan ${loss(plan, 2)} · sold ${sold === 0 ? '<1' : sold}%`}
        </Text>
      </View>
    </Pressable>
  )
}

/**
 * The run over every Solana token CoinGecko lists (pnpm results:all), bundled at build time by
 * scripts/backtest-summary.cjs. No network call.
 */
export function BacktestView({ onOpen }: { onOpen: (mint: string) => void }) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<'worst' | 'cap'>('worst')
  const [shown, setShown] = useState(PAGE)
  const [bucket, setBucket] = useState<string | null>(null)
  const { counts, overall, params } = data

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const inBucket = BUCKETS.find((b) => b.key === bucket)
    const hit = ROWS.filter(
      ([symbol, mint, , oneSwap]) =>
        (!q || symbol.toLowerCase().includes(q) || mint.toLowerCase() === q) && (!inBucket || inBucket.test(oneSwap)),
    )
    // The file is in market-cap order, largest first.
    return sort === 'worst' ? [...hit].sort((a, b) => b[3] - a[3]) : hit
  }, [bucket, query, sort])

  const bucketBars = BUCKETS.map((b) => {
    const n = ROWS.filter((r) => b.test(r[3])).length
    return { key: b.key, label: b.label, value: n, display: count(n) }
  })
  const pickBucket = (key: string) => {
    setBucket(bucket === key ? null : key)
    setShown(PAGE)
  }

  return (
    <View className="gap-4">
      <View className="gap-2">
        <Text className="text-2xl font-bold text-[#EEF2FA]">Backtest</Text>
        <Text className="text-sm leading-5 text-[#8D9BB5]">
          A {usd0(params.positionUsd)} exit replayed from {params.startDaysAgo} days ago on {count(counts.tested)} Solana
          tokens{counts.notRun > 0 ? `, every one above about ${usd0(capReached)} in market cap that CoinGecko lists with` : ', every one CoinGecko lists with'}{' '}
          trading volume, a pool and a week of price history. One swap sells it all at the start. The plan follows
          Steward&apos;s rules: under {params.maxImpactBps / 100}% impact and {params.maxParticipationPct}% of each
          hour&apos;s volume, for {params.deadlineHours} hours.
        </Text>
      </View>

      <Box>
        <View className="flex-row items-baseline gap-2">
          <Text className="text-3xl font-semibold text-[#F87171]">
            {count(overall.crushed)} of {count(overall.tested)}
          </Text>
          <Text className="text-sm text-[#8D9BB5]">tokens</Text>
        </View>
        <Text className="text-sm leading-5 text-[#EEF2FA]">
          lost more than half of the {usd0(params.positionUsd)} in one swap.
        </Text>
        <View className="flex-row gap-3">
          <View className="flex-1 gap-1 rounded-xl bg-[#0B1120] px-3 py-3">
            <Text className="text-xs text-[#8D9BB5]">Median Exit cost, one swap</Text>
            <Text className={`text-xl font-semibold ${lossColor(overall.medianOneSwapPct ?? 0)}`}>{loss(overall.medianOneSwapPct)}</Text>
          </View>
          <View className="flex-1 gap-1 rounded-xl bg-[#0B1120] px-3 py-3">
            <Text className="text-xs text-[#8D9BB5]">Median Exit cost, plan</Text>
            <Text className="text-xl font-semibold text-[#34D399]">{loss(overall.medianPlanPct, 2)}</Text>
          </View>
        </View>
        <Text className="text-sm leading-5 text-[#8D9BB5]">
          The plan&apos;s cost is only on what it sold. By the deadline it had sold a median {overall.medianPlanSoldPct}% of the
          bag. In a thin pool it holds the rest rather than sell at a loss, so leaving a small token can take far longer than {params.deadlineHours} hours.
        </Text>
      </Box>

      <Box>
        <Text className="text-base font-semibold text-[#EEF2FA]">Where one swap lands</Text>
        <Text className="text-xs leading-5 text-[#8D9BB5]">Tokens by the Exit cost of selling the whole bag in one swap. Tap a bar to list those tokens below.</Text>
        <BarChart bars={bucketBars} color={CHART.oneSwap} onPress={pickBucket} selected={bucket} unit="tokens" />
      </Box>

      <Box>
        <Text className="text-base font-semibold text-[#EEF2FA]">By market cap</Text>
        <Text className="text-xs leading-5 text-[#8D9BB5]">Median Exit cost of one swap</Text>
        <BarChart
          bars={data.bands.map((b) => ({ key: b.band, label: b.band, value: b.medianOneSwapPct ?? 0, display: loss(b.medianOneSwapPct) }))}
          color={CHART.oneSwap}
          unit="Exit cost"
        />
        <Text className="text-xs leading-5 text-[#8D9BB5]">Median share of the bag the plan sold by the deadline</Text>
        <BarChart
          bars={data.bands.map((b) => ({ key: b.band, label: b.band, value: b.medianPlanSoldPct ?? 0, display: `${b.medianPlanSoldPct ?? 0}%` }))}
          color={CHART.plan}
          max={100}
          unit="sold"
        />
        <View className="h-px bg-[#1E2A40]" />
        <BandRow head />
        {data.bands.map((band) => (
          <BandRow band={band} key={band.band} />
        ))}
        <Text className="text-xs leading-5 text-[#8D9BB5]">
          Medians. Sold is the share of the bag the plan sold by the deadline.
        </Text>
      </Box>

      <Box>
        <Text className="text-base font-semibold text-[#EEF2FA]">Against equal hourly slices</Text>
        <Text className="text-sm leading-5 text-[#EEF2FA]">
          Selling the same bag in {params.deadlineHours} equal hourly slices with no checks, and counting anything unsold
          at the pool price at the deadline: the plan came out ahead in {count(overall.vsSlices.planAhead)}, the slices in{' '}
          {count(overall.vsSlices.slicesAhead)}, and {count(overall.vsSlices.close)} were within 1%. Steward does not
          promise a better price. It will not sell into a pool that cannot take the size.
        </Text>
      </Box>

      <View className="gap-3">
        <Text className="text-base font-semibold text-[#EEF2FA]">Every token tested</Text>
        {bucket ? (
          <Pressable accessibilityRole="button" className="flex-row items-center justify-between rounded-xl bg-[#0F1D3A] px-4 py-3" onPress={() => setBucket(null)}>
            <Text className="text-sm text-[#EEF2FA]">One swap {BUCKETS.find((b) => b.key === bucket)?.label.toLowerCase()}</Text>
            <Text className="text-sm font-semibold text-[#5B9BFF]">Show all</Text>
          </Pressable>
        ) : null}
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          className="rounded-xl bg-[#131C2E] px-4 py-3 text-base text-[#EEF2FA]"
          onChangeText={(text) => {
            setQuery(text)
            setShown(PAGE)
          }}
          placeholder="Search by symbol or mint"
          placeholderTextColor="#64748B"
          value={query}
        />
        <View accessibilityRole="tablist" className="flex-row rounded-xl bg-[#131C2E] p-1">
          {(
            [
              ['worst', 'Worst one swap'],
              ['cap', 'Largest market cap'],
            ] as const
          ).map(([key, label]) => (
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: sort === key }}
              className={`min-h-10 flex-1 items-center justify-center rounded-lg ${sort === key ? 'bg-[#2563EB]' : ''}`}
              key={key}
              onPress={() => {
                setSort(key)
                setShown(PAGE)
              }}
            >
              <Text className={`text-sm font-semibold ${sort === key ? 'text-white' : 'text-[#8D9BB5]'}`}>{label}</Text>
            </Pressable>
          ))}
        </View>
        <View>
          {rows.slice(0, shown).map((row) => (
            <TokenRow key={row[1]} onOpen={onOpen} row={row} />
          ))}
        </View>
        {rows.length === 0 ? <Text className="text-sm text-[#8D9BB5]">No tested token matches.</Text> : null}
        {rows.length > shown ? (
          <DeskButton label={`Show more (${count(rows.length - shown)} left)`} onPress={() => setShown(shown + PAGE)} tone="ghost" />
        ) : null}
      </View>

      <Box>
        <Text className="text-base font-semibold text-[#EEF2FA]">What was left out</Text>
        <Text className="text-sm leading-5 text-[#8D9BB5]">
          {count(counts.listed)} Solana tokens listed. {count(counts.screenedOut)} had no trading volume or under a week of
          price history. {count(counts.backtestSkipped)} had no pool, too little pool history or no
          Jupiter route. {count(counts.tested)} were
          tested.{counts.notRun > 0 ? ` ${count(counts.notRun)} smaller tokens, or ones with no market cap on CoinGecko, are not tested yet.` : ''}
        </Text>
        {data.skippedByReason.map(([reason, n]) => (
          <Text className="text-xs leading-5 text-[#8D9BB5]" key={String(reason)}>
            {count(Number(n))} · {String(reason)}
          </Text>
        ))}
        <Text className="text-xs leading-5 text-[#8D9BB5]">
          Run on {runDate(data.generatedAt)} with CoinGecko hourly candles, trades and pools. Price impact comes from
          today&apos;s Jupiter quotes, scaled to each pool&apos;s depth at the start. * marks a loss estimated past
          Jupiter&apos;s largest quote. These are estimates, not a promise of what a sale will bring.
        </Text>
      </Box>
    </View>
  )
}
