import { CHART_CANDLES, CHART_FEEDS, CHART_INTERVALS, changePct, priceDomain, slotAt, type ChartInterval } from '@steward-pocket/desk'
import { useQuery } from '@tanstack/react-query'
import { useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { ActivityIndicator, AppState, Pressable, Text, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg'
import { fetchChart } from '@/features/desk/api'
import { price, usd } from '@/features/desk/format'

const COLOR = {
  up: '#34D399',
  down: '#F87171',
  grid: '#2A3852',
  muted: '#8D9BB5',
  ink: '#EEF2FA',
  card: '#131C2E',
} as const
const HEIGHT = 220
/** Room on the right for price labels, as on an exchange chart. */
const AXIS = 66
/** A young pool has few long candles. Past this width one stops looking like a candle. */
const MAX_BODY = 14
const REFRESH_MS = 60_000

/** True while this screen is the one in front, so a chart left behind stops asking for prices. */
function useVisible() {
  const [visible, setVisible] = useState(true)
  useFocusEffect(
    useCallback(() => {
      setVisible(AppState.currentState !== 'background')
      const sub = AppState.addEventListener('change', (state) => setVisible(state === 'active'))
      return () => {
        sub.remove()
        setVisible(false)
      }
    }, []),
  )
  return visible
}

/** A candle's start. Day and longer candles are cut in UTC, so they show the UTC date and year. */
function stamp(seconds: number, interval: ChartInterval): string {
  const daily = CHART_FEEDS[interval].timeframe === 'day'
  return new Date(seconds * 1000).toLocaleString(
    undefined,
    daily
      ? { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }
      : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' },
  )
}

function Tabs<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly T[]
  value: T
  onChange: (next: T) => void
}) {
  return (
    <View className="flex-row flex-wrap gap-1">
      {options.map((option) => (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: option === value }}
          className="min-h-9 justify-center rounded-lg px-3"
          key={option}
          onPress={() => onChange(option)}
          style={{ backgroundColor: option === value ? COLOR.grid : 'transparent' }}
        >
          <Text className="text-xs font-semibold" style={{ color: option === value ? COLOR.ink : COLOR.muted }}>
            {option}
          </Text>
        </Pressable>
      ))}
    </View>
  )
}

/**
 * The main pool's price, as a line or candles, read again every minute. Touch or drag to put a
 * crosshair on one point and read its time, open, high, low, close and volume.
 */
export function PriceChart({ apiUrl, mint, wallet }: { apiUrl: string; mint: string; wallet: string }) {
  const [interval, setCandleSize] = useState<ChartInterval>('15m')
  const [style, setStyle] = useState<'Line' | 'Candles'>('Candles')
  const [width, setWidth] = useState(0)
  // The touched candle's time, so the crosshair stays on it when a refresh shifts the series.
  const [pickedAt, setPickedAt] = useState<number | null>(null)
  const visible = useVisible()
  const chart = useQuery({
    queryFn: () => fetchChart(apiUrl, mint, wallet, interval),
    queryKey: ['chart', apiUrl, mint, interval],
    refetchInterval: visible ? REFRESH_MS : false,
    staleTime: REFRESH_MS,
  })

  const candles = chart.data?.candles ?? []
  const plot = Math.max(0, width - AXIS)
  const [low, high] = priceDomain(candles)
  const step = candles.length ? plot / candles.length : 0
  const x = (i: number) => (i + 0.5) * step
  const y = (value: number) => HEIGHT - ((value - low) / (high - low)) * HEIGHT

  const daily = CHART_FEEDS[interval].timeframe === 'day'
  const last = candles[candles.length - 1]
  const picked = pickedAt === null ? -1 : candles.findIndex((c) => c[0] === pickedAt)
  const hit = picked >= 0 ? candles[picked] : null
  const shown = hit ?? last
  const change = changePct(candles)
  const trend = change !== null && change < 0 ? COLOR.down : COLOR.up

  const pick = (touchX: number) => {
    const i = slotAt(touchX, plot, candles.length)
    setPickedAt(i < 0 ? null : candles[i][0])
  }
  // A sideways drag reads the chart. An up or down drag is left to the page, so it still scrolls.
  const touch = Gesture.Race(
    Gesture.Pan()
      .activeOffsetX([-6, 6])
      .failOffsetY([-14, 14])
      .onStart((e) => pick(e.x))
      .onUpdate((e) => pick(e.x))
      .runOnJS(true),
    Gesture.Tap()
      .onEnd((e) => pick(e.x))
      .runOnJS(true),
  )

  const reset = () => setPickedAt(null)
  const line = candles.map((c, i) => `${i ? 'L' : 'M'}${x(i)},${y(c[4])}`).join('')

  return (
    <View className="gap-2 rounded-2xl bg-[#131C2E] px-3 py-3">
      <View className="flex-row items-baseline justify-between">
        <Text className="text-xl font-bold text-[#EEF2FA]" style={{ fontVariant: ['tabular-nums'] }}>
          {price(shown?.[4])}
        </Text>
        {hit ? (
          <Pressable accessibilityRole="button" hitSlop={10} onPress={reset}>
            <Text className="text-xs font-semibold text-[#5B9BFF]">Back to latest</Text>
          </Pressable>
        ) : change !== null ? (
          <Text className="text-sm font-semibold" style={{ color: trend }}>
            {change >= 0 ? '+' : ''}
            {change.toFixed(2)}% on this chart
          </Text>
        ) : null}
      </View>
      {shown ? (
        <View>
          {/* One line each, whatever the numbers, so the chart never moves under the finger. */}
          <Text className="text-xs leading-5 text-[#8D9BB5]" numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
            {hit ? stamp(shown[0], interval) : `Latest, ${stamp(shown[0], interval)}`} · Vol {usd(shown[5])}
          </Text>
          <Text adjustsFontSizeToFit className="text-xs text-[#8D9BB5]" numberOfLines={1} style={{ fontVariant: ['tabular-nums'], height: 20, lineHeight: 20 }}>
            O {price(shown[1])} H {price(shown[2])} L {price(shown[3])} C {price(shown[4])}
          </Text>
        </View>
      ) : null}
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: HEIGHT }}>
        {chart.isLoading ? <ActivityIndicator color="#5B9BFF" /> : null}
        {!chart.isLoading && candles.length === 0 ? (
          <Text className="text-sm leading-5 text-[#8D9BB5]">
            {chart.error ? chart.error.message : `No ${interval} price history on this token's pool.`}
          </Text>
        ) : null}
        {width > 0 && candles.length > 0 ? (
          <GestureDetector gesture={touch}>
            <View accessibilityLabel={`Price chart, ${interval} candles. Touch to read a point.`} collapsable={false}>
              <Svg height={HEIGHT} width={width}>
                {[0.1, 0.37, 0.63, 0.9].map((at) => {
                  const value = low + (high - low) * at
                  return (
                    <Line key={at} stroke={COLOR.grid} strokeWidth={1} x1={0} x2={plot} y1={y(value)} y2={y(value)} />
                  )
                })}
                {[0.1, 0.37, 0.63, 0.9].map((at) => {
                  const value = low + (high - low) * at
                  return (
                    <SvgText fill={COLOR.muted} fontSize={10} key={at} x={plot + 6} y={y(value) + 3}>
                      {price(value)}
                    </SvgText>
                  )
                })}
                {style === 'Line' ? (
                  <>
                    <Path
                      d={`${line}L${x(candles.length - 1)},${HEIGHT}L${x(0)},${HEIGHT}Z`}
                      fill={trend}
                      fillOpacity={0.12}
                    />
                    <Path d={line} fill="none" stroke={trend} strokeLinejoin="round" strokeWidth={2} />
                    <Circle cx={x(candles.length - 1)} cy={y(last[4])} fill={trend} r={3.5} />
                  </>
                ) : (
                  candles.map((c, i) => {
                    const color = c[4] >= c[1] ? COLOR.up : COLOR.down
                    const body = Math.min(MAX_BODY, Math.max(1, step * 0.65))
                    return [
                      <Line
                        key={`w${c[0]}`}
                        stroke={color}
                        strokeWidth={1}
                        x1={x(i)}
                        x2={x(i)}
                        y1={y(c[2])}
                        y2={y(c[3])}
                      />,
                      <Rect
                        fill={color}
                        height={Math.max(1, Math.abs(y(c[1]) - y(c[4])))}
                        key={`b${c[0]}`}
                        width={body}
                        x={x(i) - body / 2}
                        y={y(Math.max(c[1], c[4]))}
                      />,
                    ]
                  })
                )}
                {hit ? (
                  <>
                    <Line
                      stroke={COLOR.ink}
                      strokeDasharray="3 3"
                      strokeWidth={1}
                      x1={x(picked)}
                      x2={x(picked)}
                      y1={0}
                      y2={HEIGHT}
                    />
                    <Line
                      stroke={COLOR.ink}
                      strokeDasharray="3 3"
                      strokeWidth={1}
                      x1={0}
                      x2={plot}
                      y1={y(hit[4])}
                      y2={y(hit[4])}
                    />
                    <Circle
                      cx={x(picked)}
                      cy={y(hit[4])}
                      fill={COLOR.ink}
                      r={4.5}
                      stroke={COLOR.card}
                      strokeWidth={2}
                    />
                    <Rect
                      fill={COLOR.ink}
                      height={16}
                      rx={4}
                      width={AXIS - 2}
                      x={plot + 2}
                      y={Math.min(HEIGHT - 16, Math.max(0, y(hit[4]) - 8))}
                    />
                    <SvgText
                      fill={COLOR.card}
                      fontSize={10}
                      fontWeight="bold"
                      x={plot + 6}
                      y={Math.min(HEIGHT - 16, Math.max(0, y(hit[4]) - 8)) + 11.5}
                    >
                      {price(hit[4])}
                    </SvgText>
                  </>
                ) : null}
              </Svg>
            </View>
          </GestureDetector>
        ) : null}
      </View>
      {candles.length > 0 ? (
        <View className="flex-row justify-between" style={{ marginRight: AXIS }}>
          <Text className="text-[10px] text-[#8D9BB5]">{stamp(candles[0][0], interval)}</Text>
          <Text className="text-[10px] text-[#8D9BB5]">{stamp(last[0], interval)}</Text>
        </View>
      ) : null}
      <Tabs
        onChange={(next) => {
          setCandleSize(next)
          reset()
        }}
        options={CHART_INTERVALS}
        value={interval}
      />
      <Tabs
        onChange={(next) => {
          setStyle(next)
          reset()
        }}
        options={['Candles', 'Line'] as const}
        value={style}
      />
      {daily && candles.length > 0 && candles.length < CHART_CANDLES ? (
        <Text className="text-xs leading-5 text-[#8D9BB5]">
          Only {candles.length} {candles.length === 1 ? 'candle' : 'candles'} at {interval}. This pool is not old enough for more.
        </Text>
      ) : null}
      <Text className="text-xs leading-5 text-[#EEF2FA]">The chart is the last trade. What you could really get is Cash out, below.</Text>
      <Text className="text-[10px] text-[#8D9BB5]">
        {chart.data?.source === 'fixture'
          ? 'Sample candles, not live CoinGecko data.'
          : "CoinGecko candles from the token's main pool, read again every minute."}
      </Text>
    </View>
  )
}
