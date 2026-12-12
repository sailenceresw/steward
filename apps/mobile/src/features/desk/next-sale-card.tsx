import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { tokenAmount, usd, when } from '@/features/desk/format'
import { allowExactAlarms, ensureNotificationPermission, exactAlarmsAllowed, notificationsAllowed, rescheduleRun } from '@/features/desk/notify'
import type { AdviceView, FitView, RunView } from '@/features/desk/types'
import { DeskButton } from '@/features/desk/ui'

const ADVICE: Record<AdviceView['action'], { label: string; color: string }> = {
  abort: { color: 'text-[#F87171]', label: 'Consider stopping' },
  continue: { color: 'text-[#34D399]', label: 'On track' },
  pause: { color: 'text-[#FBBF24]', label: 'Hold for now' },
  slow: { color: 'text-[#FBBF24]', label: 'Consider waiting' },
  speed_up: { color: 'text-[#FBBF24]', label: 'Behind the plan' },
}

/**
 * Signs less than planned when the hour is too quiet for the whole sale. The new size is on the button, and
 * nothing happens until the wallet approves that size.
 */
export function FitButton({ busy, fit, onPress, symbol }: { busy: boolean; fit: FitView; onPress: () => void; symbol: string }) {
  return (
    <View className="gap-2">
      <DeskButton disabled={busy} label={`Sign the part that fits: about ${usd(fit.usd)}`} onPress={onPress} />
      <Text className="text-xs leading-5 text-[#8D9BB5]">
        {tokenAmount(fit.sizeTokens)} of the planned {tokenAmount(fit.plannedTokens)} {symbol}. The rest waits at least an hour, or stays in your wallet if the
        deadline comes first.
      </Text>
    </View>
  )
}

function untilText(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000))
  if (minutes < 60) return `in ${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours < 48) return rest ? `in ${hours} h ${rest} min` : `in ${hours} h`
  return `in ${Math.round(hours / 24)} days`
}

/**
 * The notification loop, up front: when the next tranche is due, how big it is, and that the phone
 * will buzz then. Sign exit on that buzz opens this tranche and the wallet asks before anything is sent.
 * If notifications are off, it says so and offers to turn them on, because then nothing buzzes.
 */
export function NextSaleCard({
  advice,
  busy = false,
  now,
  onSignPart,
  run,
}: {
  advice?: AdviceView | null
  busy?: boolean
  now: number
  onSignPart?: (index: number, fit: FitView) => void
  run: RunView
}) {
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [exact, setExact] = useState<boolean | null>(null)
  useEffect(() => {
    let live = true
    void notificationsAllowed().then((value) => {
      if (live) setAllowed(value)
    })
    void exactAlarmsAllowed().then((value) => {
      if (live) setExact(value)
    })
    return () => {
      live = false
    }
  }, [])

  if (run.killed) return null
  const next = [...run.tranches].filter((tranche) => tranche.status === 'pending').sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0]
  if (!next) return null
  const at = Date.parse(next.at)
  const due = at <= now
  const left = run.tranches.filter((tranche) => tranche.status === 'pending').length

  return (
    <View className="gap-3 rounded-2xl border border-[#2563EB] bg-[#131C2E] px-4 py-4">
      <Text className="text-xs font-bold tracking-wide text-[#5B9BFF]">
        {due ? `TRANCHE ${next.index + 1} IS DUE` : `NEXT SALE · TRANCHE ${next.index + 1} OF ${run.tranches.length}`}
      </Text>
      {due ? (
        <Text className="text-2xl font-bold text-[#EEF2FA]">Sign it below.</Text>
      ) : (
        <View className="gap-1">
          <Text className="text-3xl font-bold text-[#EEF2FA]">{when(next.at)}</Text>
          <Text className="text-base text-[#8D9BB5]">{untilText(at - now)}</Text>
        </View>
      )}
      <Text className="text-base text-[#EEF2FA]">
        {tokenAmount(next.sizeTokens)} {run.row.symbol} · about {usd(next.expectedOutUsd)}
      </Text>
      {due ? (
        <Text className="text-sm leading-5 text-[#8D9BB5]">The checks run first. Then the wallet asks you to sign. Nothing is sent without your signature.</Text>
      ) : (
        <Text className="text-lg font-semibold text-[#EEF2FA]">Steward will buzz you then.</Text>
      )}
      {!due ? (
        <Text className="text-sm leading-5 text-[#8D9BB5]">
          Tap Sign exit on the notification. It opens this tranche, runs the checks, and the wallet asks you to sign.
          {left > 1 ? ` ${left - 1} more ${left - 1 === 1 ? 'tranche follows' : 'tranches follow'}, each with its own buzz.` : ''}
        </Text>
      ) : null}
      {advice && advice.trancheIndex === next.index ? (
        <View className="gap-1 rounded-xl bg-[#0B1120] px-3 py-3">
          <Text className={`text-base font-bold ${ADVICE[advice.action].color}`}>{ADVICE[advice.action].label}</Text>
          <Text className="text-sm leading-5 text-[#EEF2FA]">{advice.reason}</Text>
          <Text className="text-xs leading-5 text-[#8D9BB5]">Steward&apos;s advice, checked {when(advice.at)}. It never changes the sale. You decide.</Text>
        </View>
      ) : null}
      {due && onSignPart && advice?.fit && advice.trancheIndex === next.index ? (
        <FitButton busy={busy} fit={advice.fit} onPress={() => onSignPart(next.index, advice.fit!)} symbol={run.row.symbol} />
      ) : null}
      {allowed === false ? (
        <View className="gap-2">
          <Text className="text-sm font-semibold leading-5 text-[#FBBF24]">Notifications are off, so the phone cannot buzz.</Text>
          <DeskButton
            label="Turn on notifications"
            onPress={() => void ensureNotificationPermission().then(setAllowed).catch(() => setAllowed(false))}
            tone="ghost"
          />
        </View>
      ) : null}
      {allowed !== false && exact === false && !due ? (
        <View className="gap-2">
          <Text className="text-sm font-semibold leading-5 text-[#FBBF24]">
            Android may hold this buzz back by up to an hour. Allow alarms and reminders for Steward so it comes on time.
          </Text>
          <DeskButton
            label="Allow on-time buzz"
            onPress={() =>
              void allowExactAlarms()
                .then(async (granted) => {
                  setExact(granted)
                  // Alarms set before the switch keep their old timing. Set this run's again.
                  if (granted) await rescheduleRun(run)
                })
                .catch(() => undefined)
            }
            tone="ghost"
          />
        </View>
      ) : null}
    </View>
  )
}
