import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { createRun, planExit } from '@/features/desk/api'
import { bps, tokenAmount, usd, when } from '@/features/desk/format'
import { rememberAlertWallet, rememberExit } from '@/features/desk/local-store'
import { ensureNotificationPermission, scheduleTrancheNotification } from '@/features/desk/notify'
import { TriggerChips } from '@/features/desk/trigger-view'
import { ShareReceipt } from '@/features/desk/share-card'
import { Sourced } from '@/features/desk/source-sheet'
import { Attribution, DeskButton, ModeBanner } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import type { RunView } from '@/features/desk/types'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

const EXAMPLES = [
  'sell all within 2 hours, never lose more than 2% to impact',
  'sell half within 3 days',
  'sell 25% today, floor at $0.01',
  'trailing stop 20%, sell within 2 hours',
]

/** How much of what was asked the planned sales do not cover, in tokens. Zero when they cover it, give or take 1%. */
function uncovered(run: RunView): { tokens: number; coveredPct: number } {
  const asked = run.row.balanceTokens * run.mandate.sellFraction
  const planned = run.tranches.reduce((total, tranche) => total + tranche.sizeTokens, 0)
  if (!(asked > 0) || planned >= asked * 0.99) return { coveredPct: 100, tokens: 0 }
  return { coveredPct: Math.floor((planned / asked) * 100), tokens: asked - planned }
}

export function PlanScreen({ mint, rule: startRule, symbol }: { mint: string; rule?: string; symbol?: string }) {
  const desk = useDesk()
  const router = useRouter()
  const [rule, setRule] = useState(startRule || EXAMPLES[0]!)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [question, setQuestion] = useState<string | null>(null)
  const [draft, setDraft] = useState<RunView | null>(null)

  // A preview belongs to the rule it was read from. Editing the rule left the old plan
  // on screen with its arm button, so the armed run could differ from what was shown.
  function changeRule(next: string) {
    setRule(next)
    setDraft(null)
    setQuestion(null)
  }

  const short = draft ? uncovered(draft) : null

  async function preview() {
    if (!desk.account) return
    setBusy(true)
    setError(null)
    setQuestion(null)
    try {
      const result = await planExit(desk.apiUrl, {
        wallet: desk.account.address,
        mint,
        rule,
        mode: desk.mode,
        cluster: desk.cluster,
        holdings: symbol ? [{ symbol, mint }] : [],
      })
      if (result.kind === 'question') {
        setDraft(null)
        setQuestion(result.question)
      } else {
        setDraft(result.run)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not plan')
    } finally {
      setBusy(false)
    }
  }

  async function arm() {
    if (!desk.account || !draft) return
    setBusy(true)
    setError(null)
    try {
      const result = await createRun(desk.apiUrl, {
        wallet: desk.account.address,
        mint,
        rule,
        mode: desk.mode,
        cluster: desk.cluster,
        holdings: symbol ? [{ symbol, mint }] : [],
      })
      // An armed run has no tranches yet. The alert check reads this wallet's alerts for when it fires.
      rememberAlertWallet(desk.account.address)
      // The server can lose an exit when it restarts. This is enough to plan it again.
      rememberExit({ at: new Date().toISOString(), id: result.run.id, mint, paper: result.run.mode === 'judge', rule, symbol: result.run.row.symbol })
      // Every armed plan buzzes, with or without a trigger. This also creates the Exit tranches channel,
      // which Android needs before a scheduled tranche can make a sound.
      await ensureNotificationPermission().catch(() => false)
      for (const tranche of result.run.tranches) {
        await scheduleTrancheNotification(
          `${result.run.row.symbol} tranche ${tranche.index + 1}`,
          result.run.mode === 'judge' ? 'Paper tranche is due. Tap Sign exit. The wallet signs a devnet memo.' : 'Tranche is due. Tap Sign exit to sign the swap.',
          tranche.at,
          result.run.id,
          true,
          tranche.index,
        ).catch(() => undefined)
      }
      router.replace({ pathname: '/run/[id]', params: { id: result.run.id } })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not arm the exit')
    } finally {
      setBusy(false)
    }
  }

  return (
    <ShellUiPage contentContainerClassName="pb-8">
      <ModeBanner
        label={desk.mode === 'judge' ? 'JUDGE MODE · DEVNET · PAPER FILL' : 'MAINNET · JUPITER SWAP'}
        note={desk.mode === 'judge' ? 'The plan uses CoinGecko volume. Signing writes a devnet memo, not a swap. Jupiter has no devnet.' : 'Each tranche becomes a Jupiter swap you sign in the wallet.'}
      />
      <Text className="text-base leading-6 text-[#8D9BB5]">How do you want to sell {symbol || 'this token'}? Write it in your own words. Nothing is sold until you sign.</Text>
      <TextInput
        className="min-h-24 rounded-2xl bg-[#131C2E] px-4 py-3 text-base text-[#EEF2FA]"
        multiline
        onChangeText={changeRule}
        placeholder="sell all within 2 hours, never lose more than 2% to impact"
        placeholderTextColor="#64748B"
        value={rule}
      />
      <DeskButton disabled={busy || !desk.account || !rule.trim()} label={busy ? 'Working…' : 'Preview the plan'} onPress={preview} />
      {!desk.account ? <Text className="text-sm text-[#F87171]">Connect a wallet on the Portfolio tab first.</Text> : null}
      {question ? <Text className="text-base text-[#EEF2FA]">{question}</Text> : null}
      {error ? <Text className="text-sm text-[#F87171]">{error}</Text> : null}
      {!draft ? (
        <View className="gap-1">
          <Text className="text-sm text-[#8D9BB5]">Or start from one of these</Text>
          {EXAMPLES.filter((example) => example !== rule).map((example) => (
            <Pressable accessibilityRole="button" className="min-h-12 justify-center border-b border-[#1E2A44] py-3" key={example} onPress={() => changeRule(example)}>
              <Text className="text-base text-[#5B9BFF]">{example}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {draft ? (
        <View className="gap-3">
          <Text className="text-base text-[#EEF2FA]">
            Sell {(draft.mandate.sellFraction * 100).toFixed(0)}% within {draft.mandate.deadlineHours}h{draft.mandate.trigger ? ' once it fires' : ''}, at most {bps(draft.mandate.maxImpactBps)} price impact per sale, at most {draft.mandate.maxParticipationPct}% of an hour&apos;s volume.
          </Text>
          {draft.mandate.trigger ? <TriggerChips trigger={draft.mandate.trigger} /> : null}
          {draft.defaultsUsed.length ? <Text className="text-xs text-[#8D9BB5]">Assumed: {draft.defaultsUsed.join(', ')}.</Text> : null}
          {draft.volumeAssumed ? <Text className="text-xs text-[#8D9BB5]">Hourly volume is the 24h figure spread flat. CoinGecko sent no candles.</Text> : null}
          {draft.tranches.length === 0 ? (
            <Text className="text-base leading-6 text-[#F87171]">The pool cannot take this sale inside the deadline without breaking the caps. Nothing is sent to the wallet.</Text>
          ) : (
            <>
            {draft.mandate.trigger ? <Text className="text-xs font-bold text-[#8D9BB5]">IF IT FIRED NOW. THE PLAN IS MADE AGAIN WHEN IT FIRES.</Text> : null}
            {draft.tranches.map((tranche) => (
              <Sourced className="rounded-2xl bg-[#131C2E] px-4 py-3" key={tranche.index} label={`Tranche ${tranche.index + 1} expected out`} source={draft.row.sources?.cashOut}>
                <Text className="text-base font-semibold text-[#EEF2FA]">
                  Tranche {tranche.index + 1} · {when(tranche.at)}
                </Text>
                <Text className="text-sm text-[#8D9BB5]">
                  {tokenAmount(tranche.sizeTokens)} tokens · about {usd(tranche.expectedOutUsd)} · impact {bps(tranche.expectedImpactBps)}
                </Text>
              </Sourced>
            ))}
            {short && short.tokens > 0 ? (
              <Text className="text-sm leading-5 text-[#FBBF24]">
                These sales cover {short.coveredPct}% of it. The other {tokenAmount(short.tokens)} tokens do not fit in {draft.mandate.deadlineHours}h within your limits. Give it more time to sell more.
              </Text>
            ) : null}
            </>
          )}
          <ShareReceipt run={draft} />
          {draft.tranches.length > 0 ? <DeskButton disabled={busy} label={draft.mandate.trigger ? 'Arm this trigger' : 'Arm this exit'} onPress={arm} /> : null}
        </View>
      ) : null}
      <Attribution />
    </ShellUiPage>
  )
}
