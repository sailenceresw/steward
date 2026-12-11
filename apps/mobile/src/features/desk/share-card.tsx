import { planReceipt } from '@steward-pocket/desk'
import * as Sharing from 'expo-sharing'
import { useRef, useState } from 'react'
import { Modal, Pressable, ScrollView, Text, View, type HostInstance } from 'react-native'
import { captureRef } from 'react-native-view-shot'

import { bps, days, usd, when } from '@/features/desk/format'
import { Attribution, DeskButton } from '@/features/desk/ui'
import type { RunView } from '@/features/desk/types'

/**
 * The receipt drawn into the shared image: Exit cost of one swap next to the Exit
 * cost of the plan, the tranche count and how long the exit takes. Fixed colours,
 * so the image looks the same whatever the phone's theme.
 */
function ReceiptCard({ run, armed }: { run: RunView; armed: boolean }) {
  const r = planReceipt(run.row, run.tranches)
  const signed = run.tranches.filter((t) => t.status === 'signed').length
  const span = r.spanHours === null ? null : r.spanHours < 1 ? 'one hour' : days(r.spanHours / 24)
  return (
    <View className="gap-4 rounded-3xl bg-[#0B1120] p-5" collapsable={false}>
      <View className="flex-row items-center justify-between">
        <Text className="text-xs font-bold tracking-widest text-[#5B9BFF]">STEWARD</Text>
        <Text className="text-xs font-bold tracking-widest text-[#8D9BB5]">{armed ? 'EXIT RUN' : 'EXIT PLAN'}</Text>
      </View>
      <View className="gap-1">
        <Text className="text-3xl font-bold text-[#EEF2FA]">{run.row.symbol}</Text>
        <Text className="text-sm leading-5 text-[#8D9BB5]">“{run.rule}”</Text>
      </View>
      <View className="flex-row gap-3">
        <View className="flex-1 gap-1 rounded-2xl border border-[#3B1F2A] bg-[#1A1220] p-3">
          <Text className="text-xs font-bold tracking-wide text-[#8D9BB5]">ONE SWAP</Text>
          <Text className="text-2xl font-bold text-[#F87171]">{bps(r.oneSwap.costBps)}</Text>
          <Text className="text-xs text-[#8D9BB5]">Exit cost {usd(r.oneSwap.costUsd)}</Text>
        </View>
        <View className="flex-1 gap-1 rounded-2xl border border-[#1F3B30] bg-[#0F1F1A] p-3">
          <Text className="text-xs font-bold tracking-wide text-[#8D9BB5]">STEWARD PLAN</Text>
          <Text className="text-2xl font-bold text-[#34D399]">{bps(r.plan?.costBps)}</Text>
          <Text className="text-xs text-[#8D9BB5]">Exit cost {usd(r.plan?.costUsd)}</Text>
        </View>
      </View>
      <View className="gap-1">
        <Text className="text-base font-semibold text-[#EEF2FA]">
          {r.tranches} {r.tranches === 1 ? 'tranche' : 'tranches'}
          {span ? ` over ${span}` : ''}
          {r.lastAt ? `, done by ${when(r.lastAt)}` : ''}
        </Text>
        <Text className="text-sm text-[#8D9BB5]">
          Wallet says {usd(run.row.quotedUsd)}. The plan sells {Math.round(r.coverPct)}% of it
          {r.plan ? ` for about ${usd(r.plan.outUsd)}` : ''}.
        </Text>
        {armed ? (
          <Text className="text-sm text-[#8D9BB5]">
            {signed} of {r.tranches} signed{run.mode === 'judge' ? '. Devnet memo, paper fill.' : '.'}
          </Text>
        ) : null}
        <Text className="text-xs leading-4 text-[#64748B]">
          Both costs are against the same pool price, after impact and any transfer tax. Estimates. You sign every sale.
        </Text>
      </View>
      <Attribution />
      <Text className="text-xs text-[#64748B]">Steward · the exit desk for Solana long-tail tokens</Text>
    </View>
  )
}

/** A Share button that previews the receipt and sends it as an image through the Android share sheet. */
export function ShareReceipt({ run, armed = false }: { run: RunView; armed?: boolean }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const card = useRef<HostInstance>(null)
  if (run.tranches.length === 0) return null

  async function share() {
    setBusy(true)
    setError(null)
    try {
      const uri = await captureRef(card as unknown as Parameters<typeof captureRef>[0], { format: 'png', quality: 1, result: 'tmpfile' })
      if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this phone')
      await Sharing.shareAsync(uri, { dialogTitle: `Steward exit plan for ${run.row.symbol}`, mimeType: 'image/png' })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not share the image')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <DeskButton label="Share" onPress={() => setOpen(true)} tone="ghost" />
      {open ? (
        <Modal animationType="slide" onRequestClose={() => setOpen(false)} transparent visible>
          <Pressable accessibilityLabel="Close" className="flex-1 bg-black/60" onPress={() => setOpen(false)} />
          <View className="max-h-[85%] rounded-t-3xl bg-[#131C2E] px-5 pb-8 pt-5">
            <ScrollView contentContainerClassName="gap-4">
              <Text className="text-xs font-bold tracking-wide text-[#8D9BB5]">SHARE AS AN IMAGE</Text>
              <View collapsable={false} ref={card}>
                <ReceiptCard armed={armed} run={run} />
              </View>
              {error ? <Text className="text-sm text-[#F87171]">{error}</Text> : null}
              <DeskButton disabled={busy} label={busy ? 'Preparing…' : 'Share image'} onPress={share} />
              <DeskButton label="Close" onPress={() => setOpen(false)} tone="ghost" />
            </ScrollView>
          </View>
        </Modal>
      ) : null}
    </>
  )
}
