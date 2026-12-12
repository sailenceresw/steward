import { useQuery } from '@tanstack/react-query'
import { ActivityIndicator, Text, View } from 'react-native'
import { fetchReplay } from '@/features/desk/api'
import { FillScoreRow } from '@/features/desk/fill-score'
import { bps, logLine, tokenAmount, usd, when } from '@/features/desk/format'
import type { FillScoreView, ReplayLamp, ReplayStep, RunView } from '@/features/desk/types'

const STATE = {
  pass: { word: 'Pass', dot: 'bg-[#34D399]', text: 'text-[#34D399]' },
  fail: { word: 'Stop', dot: 'bg-[#F87171]', text: 'text-[#F87171]' },
  // A check that could not run is grey, never green: it did not pass.
  unavailable: { word: 'Could not check', dot: 'bg-[#8D9BB5]', text: 'text-[#8D9BB5]' },
  idle: { word: 'Not reached', dot: 'bg-[#2A3852]', text: 'text-[#5A6680]' },
} as const

function LampLine({ at, lamp }: { at: string; lamp: ReplayLamp }) {
  const s = STATE[lamp.state]
  const detail = logLine(lamp.detail, at)
  return (
    <View accessible accessibilityLabel={`${lamp.label}, ${s.word}. ${detail}`} className="flex-row gap-3">
      <View className={`mt-1.5 h-2.5 w-2.5 rounded-full ${s.dot}`} />
      <View className="flex-1">
        <Text className={`text-sm font-semibold ${s.text}`}>
          {lamp.label} · {s.word}
        </Text>
        <Text className="text-xs leading-5 text-[#EEF2FA]">{detail}</Text>
      </View>
    </View>
  )
}

function Line({ label, children }: { label: string; children: string }) {
  return (
    <View className="gap-0.5">
      <Text className="text-xs font-bold tracking-wide text-[#8D9BB5]">{label}</Text>
      <Text className="text-sm leading-5 text-[#EEF2FA]">{children}</Text>
    </View>
  )
}

function slippageText(mode: 'judge' | 'live', slippageBps: number | null | undefined, ceilingBps: number | undefined): string {
  if (mode === 'judge' || slippageBps === null) return 'None. Devnet signs a memo and swaps nothing, so the fill is on paper.'
  if (slippageBps === undefined) return 'Not reported by this server.'
  return `The Jupiter order allows ${bps(slippageBps)} slippage${ceilingBps ? `, under the ${bps(ceilingBps)} ceiling` : ''}. A fill worse than that fails on chain and nothing is sold.`
}

/**
 * Every check, in order, for each tranche: the time window, each attempt's eight lamps with their
 * value and limit, the slippage that applies and the fill with its score. Read from the same recorded
 * events the Replay uses.
 */
export function DeskLog({ apiUrl, run, version, fills }: { apiUrl: string; run: RunView; version: string; fills: FillScoreView[] }) {
  const replay = useQuery({ queryFn: () => fetchReplay(apiUrl, run.id), queryKey: ['replay', apiUrl, run.id, version] })
  if (replay.isLoading) return <ActivityIndicator color="#5B9BFF" />
  if (replay.error) return <Text className="text-sm text-[#F87171]">{replay.error.message}</Text>
  const data = replay.data
  if (!data) return null
  const execution = data.execution
  const checksFor = (index: number): ReplayStep[] => data.steps.filter((s) => s.stage === 'checks' && s.trancheIndex === index)
  const before = data.steps.filter((s) => s.trancheIndex === null && (s.stage === 'rule' || s.stage === 'mandate' || s.stage === 'plan'))

  return (
    <View className="gap-3">
      {before.length ? (
        <View className="gap-2 rounded-2xl bg-[#131C2E] px-4 py-4">
          <Text className="text-xs font-bold tracking-wide text-[#8D9BB5]">BEFORE THE FIRST TRANCHE</Text>
          {before.map((step) => (
            <View className="gap-0.5" key={step.eventId}>
              <Text className="text-sm font-semibold text-[#EEF2FA]">
                {when(step.at)} · {logLine(step.title, step.at)}
              </Text>
              {step.lines.map((line, i) => (
                <Text className="text-xs leading-5 text-[#8D9BB5]" key={i}>
                  {logLine(line, step.at)}
                </Text>
              ))}
            </View>
          ))}
        </View>
      ) : null}
      {run.tranches.map((tranche) => {
        const attempts = checksFor(tranche.index)
        const fill = fills.find((f) => f.trancheIndex === tranche.index)
        return (
          <View className="gap-3 rounded-2xl bg-[#131C2E] px-4 py-4" key={tranche.index}>
            <Text className="text-base font-bold text-[#EEF2FA]">
              Tranche {tranche.index + 1} · {tranche.status}
            </Text>
            <Line label="TIME WINDOW">
              {`Planned for ${when(tranche.at)}, ${tokenAmount(tranche.sizeTokens)} tokens, about ${usd(tranche.expectedOutUsd)}. ${execution?.scheduleMoved === false ? 'Phone runs keep the planned time; the schedule is not moved.' : ''}`.trim()}
            </Line>
            {attempts.length === 0 ? <Line label="CHECKS">Not checked yet. The checks run when you tap Sign.</Line> : null}
            {attempts.map((step, i) => (
              <View className="gap-2" key={step.eventId}>
                <Text className="text-xs font-bold tracking-wide text-[#8D9BB5]">
                  CHECKS{attempts.length > 1 ? `, TRY ${i + 1}` : ''} · {when(step.at)}
                </Text>
                {(step.lamps ?? []).map((lamp) => (
                  <LampLine at={step.at} key={lamp.guard} lamp={lamp} />
                ))}
              </View>
            ))}
            <Line label="SLIPPAGE">{slippageText(run.mode, execution?.slippageBps, execution?.slippageCeilingBps)}</Line>
            {fill ? <FillScoreRow fill={fill} /> : <Line label="FILL">{tranche.status === 'signed' ? 'Signed. The fill is not in the log.' : 'No fill yet.'}</Line>}
          </View>
        )
      })}
    </View>
  )
}
