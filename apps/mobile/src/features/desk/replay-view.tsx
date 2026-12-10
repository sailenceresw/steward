import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { AccessibilityInfo, ActivityIndicator, Animated, Linking, Pressable, Text, View } from 'react-native'
import { fetchReplay } from '@/features/desk/api'
import { when } from '@/features/desk/format'
import type { ReplayLamp, ReplayStep } from '@/features/desk/types'
import { DeskButton } from '@/features/desk/ui'

/** True while the phone's "Remove animations" setting is on. */
function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false)
  useEffect(() => {
    let live = true
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (live) setReduce(value)
    })
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce)
    return () => {
      live = false
      sub.remove()
    }
  }, [])
  return reduce
}

const TONE = {
  neutral: 'text-[#F4EFE6]',
  good: 'text-[#8FBF9F]',
  warn: 'text-[#E8A54B]',
  bad: 'text-[#E07A5F]',
} as const

const LAMP = {
  pass: { word: 'Pass', dot: 'bg-[#8FBF9F]', text: 'text-[#8FBF9F]' },
  fail: { word: 'Stop', dot: 'bg-[#E07A5F]', text: 'text-[#E07A5F]' },
  // A check that could not run is grey, never green: it did not pass.
  unavailable: { word: 'Could not check', dot: 'bg-[#A39888]', text: 'text-[#A39888]' },
  idle: { word: 'Not reached', dot: 'border border-[#6F6558] bg-transparent', text: 'text-[#6F6558]' },
} as const

/** One check lamp. The lamps light one after another, in the order the checks ran, unless motion is reduced. */
function Lamp({ lamp, order, reduce }: { lamp: ReplayLamp; order: number; reduce: boolean }) {
  const [opacity] = useState(() => new Animated.Value(reduce ? 1 : 0.15))
  useEffect(() => {
    if (reduce) {
      opacity.setValue(1)
      return
    }
    const anim = Animated.timing(opacity, { toValue: 1, duration: 180, delay: order * 140, useNativeDriver: true })
    anim.start()
    return () => anim.stop()
  }, [opacity, order, reduce])
  const look = LAMP[lamp.state]
  return (
    <Animated.View
      accessible
      accessibilityLabel={`${look.word}, ${lamp.label}. ${lamp.detail}`}
      className="flex-row gap-3 rounded-xl bg-[#12100E] px-3 py-2"
      style={{ opacity }}
    >
      <View className={`mt-1.5 h-2.5 w-2.5 rounded-full ${look.dot}`} />
      <View className="flex-1">
        <Text className={`text-sm font-semibold ${look.text}`}>
          {lamp.label} · {look.word}
        </Text>
        <Text className="text-xs leading-4 text-[#A39888]">{lamp.detail}</Text>
      </View>
    </Animated.View>
  )
}

function Step({ step, reduce }: { step: ReplayStep; reduce: boolean }) {
  return (
    <View className="gap-2 rounded-2xl bg-[#1C1916] px-4 py-4">
      <Text className={`text-base font-bold ${TONE[step.tone]}`}>{step.title}</Text>
      <Text className="text-xs text-[#A39888]">{when(step.at)}</Text>
      {step.lines.map((line, i) => (
        <Text className="text-sm leading-5 text-[#F4EFE6]" key={i}>
          {line}
        </Text>
      ))}
      {step.lamps ? (
        <View className="gap-1.5">
          {step.lamps.map((lamp, i) => (
            <Lamp key={lamp.guard} lamp={lamp} order={i} reduce={reduce} />
          ))}
        </View>
      ) : null}
      {step.link ? (
        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(step.link!)}>
          <Text className="text-sm font-semibold text-[#E8A54B]">Open the transaction in Solana Explorer</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

/**
 * The trade replay: the run's log as the stages of an exit, one stage per tap. Every line is read from
 * one event the proxy recorded for this run. `version` changes when the run does, so the replay is read again.
 */
export function ReplayPanel({ apiUrl, id, version }: { apiUrl: string; id: string; version: string }) {
  const reduce = useReduceMotion()
  const replay = useQuery({ queryFn: () => fetchReplay(apiUrl, id), queryKey: ['replay', apiUrl, id, version] })
  const [stageIndex, setStageIndex] = useState(0)

  if (replay.isLoading) return <ActivityIndicator color="#E8A54B" />
  if (replay.error) return <Text className="text-sm text-[#E07A5F]">{replay.error.message}</Text>
  const data = replay.data
  if (!data) return null
  if (!data.steps.length) {
    return (
      <Text className="text-sm leading-5 text-[#6F6558] dark:text-[#A39888]">
        This run has no recorded events. Runs made before the replay was added have none.
      </Text>
    )
  }
  const stages = data.stages
  const stage = stages[Math.min(stageIndex, stages.length - 1)]!
  const steps = data.steps.filter((s) => s.stage === stage.id)
  const next = stages[stageIndex + 1]

  return (
    <View className="gap-3">
      <View accessibilityRole="tablist" className="flex-row flex-wrap gap-2">
        {stages.map((s, i) => {
          const count = data.steps.filter((x) => x.stage === s.id).length
          const active = i === stageIndex
          return (
            <Pressable
              accessibilityLabel={`${s.name}, ${count} ${count === 1 ? 'step' : 'steps'}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              className={`rounded-full px-3 py-2 ${active ? 'bg-[#E8A54B]' : 'border border-[#3A332C]'}`}
              key={s.id}
              onPress={() => setStageIndex(i)}
            >
              <Text
                className={`text-xs font-bold ${active ? 'text-[#1C1916]' : count ? 'text-[#1C1916] dark:text-[#F4EFE6]' : 'text-[#A39888]'}`}
              >
                {i + 1}. {s.name}
              </Text>
            </Pressable>
          )
        })}
      </View>
      <View className="gap-1">
        <Text className="text-lg font-bold text-[#1C1916] dark:text-[#F4EFE6]">{stage.name}</Text>
        <Text className="text-sm leading-5 text-[#6F6558] dark:text-[#A39888]">{stage.does}</Text>
      </View>
      {steps.length ? (
        // Keyed by stage so the lamps light again each time the stage opens.
        <View className="gap-3" key={stage.id}>
          {steps.map((step) => (
            <Step key={`${step.eventId}-${step.stage}`} reduce={reduce} step={step} />
          ))}
        </View>
      ) : (
        <Text className="text-sm leading-5 text-[#6F6558] dark:text-[#A39888]">
          Nothing in this run has reached this stage yet.
        </Text>
      )}
      <DeskButton
        label={next ? `Next: ${next.name}` : 'Back to the rule'}
        onPress={() => setStageIndex(next ? stageIndex + 1 : 0)}
      />
    </View>
  )
}
