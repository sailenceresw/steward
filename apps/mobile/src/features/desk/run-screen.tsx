import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { ApiError, checkTranche, fetchAdvice, fetchFills, fetchRun } from '@/features/desk/api'
import { DeskLog } from '@/features/desk/desk-log'
import { FillAverage, FillScoreRow } from '@/features/desk/fill-score'
import { bps, tokenAmount, usd, when } from '@/features/desk/format'
import { readSignedSales, saveSignedSale, type SignedSale } from '@/features/desk/local-store'
import { EndedExit, LostExit } from '@/features/desk/lost-exit'
import { rescheduleRun, scheduleTrancheNotification } from '@/features/desk/notify'
import { ReplayPanel } from '@/features/desk/replay-view'
import { settleSale } from '@/features/desk/settle-sale'
import { signTranche } from '@/features/desk/sign-tranche'
import { FitButton, NextSaleCard } from '@/features/desk/next-sale-card'
import { ShareReceipt } from '@/features/desk/share-card'
import { Sourced } from '@/features/desk/source-sheet'
import { Attribution, DeskButton, GuardList, ModeBanner } from '@/features/desk/ui'
import { WatchCard } from '@/features/desk/trigger-view'
import { useDesk } from '@/features/desk/use-desk'
import type { FitView, GuardOutcome, RestView, RunView } from '@/features/desk/types'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { ellipsify } from '@/features/wallet/util/ellipsify'

function restText(rest: RestView | null | undefined, symbol: string): string {
  if (!rest) return ''
  const size = `The other ${tokenAmount(rest.sizeTokens)} ${symbol}`
  return rest.at ? ` ${size} can be signed from ${when(rest.at)}. Steward will buzz you then.` : ` ${size} did not fit before the deadline and stays in your wallet.`
}

/** The exit as the next sale card should see it: a sale signed on this phone is not the next one to sign. */
function settledView(run: RunView, unsettled: SignedSale[]): RunView {
  if (!unsettled.length) return run
  return { ...run, tranches: run.tranches.map((tranche) => (unsettled.some((sale) => sale.index === tranche.index) ? { ...tranche, status: 'signed' as const } : tranche)) }
}

export function RunScreen({ id, autosign = false, tranche: wanted }: { id: string; autosign?: boolean; tranche?: number }) {
  const desk = useDesk()
  const client = useQueryClient()
  const run = useQuery({
    queryFn: () => fetchRun(desk.apiUrl, id),
    queryKey: ['run', desk.apiUrl, id],
    // A lost exit does not come back, so ask once. Anything else may be the server waking up.
    retry: (failures, err) => !(err instanceof ApiError && err.status === 404) && failures < 3,
    // An armed run changes on the proxy when its trigger is checked or fires.
    refetchInterval: (query) => {
      const watch = query.state.data?.run.watch
      return watch && !watch.firedAt && !watch.endedAt ? 30_000 : false
    },
  })
  const signedKey = run.data?.run.tranches.map((t) => t.status).join(',') ?? ''
  const fills = useQuery({
    enabled: signedKey.includes('signed'),
    queryFn: () => fetchFills(desk.apiUrl, id),
    queryKey: ['fills', desk.apiUrl, id, signedKey],
  })
  // A tranche can be signed from its planned time. Re-read the clock so the button turns on when it comes.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  // A fresh market read with a reason for the next sale, asked again when a sale becomes due.
  // Advice only, so a failed read just shows none.
  const dueCount = run.data?.run.tranches.filter((t) => t.status === 'pending' && Date.parse(t.at) <= now).length ?? 0
  const advice = useQuery({
    enabled: run.data?.run.tranches.some((t) => t.status === 'pending') ?? false,
    queryFn: () => fetchAdvice(desk.apiUrl, id),
    queryKey: ['advice', desk.apiUrl, id, signedKey, dueCount],
    refetchInterval: 10 * 60_000,
    retry: false,
    staleTime: 5 * 60_000,
  })
  const [busyIndex, setBusyIndex] = useState<number | null>(null)
  const [trail, setTrail] = useState<GuardOutcome | null>(null)
  /** A smaller sale the server offered when the hour was too quiet for the whole one. */
  const [offer, setOffer] = useState<{ fit: FitView; index: number } | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [view, setView] = useState<'run' | 'replay' | 'log'>('run')
  /** Sales signed on this phone that the server does not have yet. They cannot be signed again until settled. */
  const [unsettled, setUnsettled] = useState<SignedSale[]>(() => readSignedSales(id))

  /** Confirms a signed sale, records it, and says plainly where it stands. */
  async function settle(sale: SignedSale) {
    const short = ellipsify(sale.entry.signature, 8)
    const result = await settleSale(sale, { apiUrl: desk.apiUrl, cluster: desk.cluster, rpc: desk.client.rpc })
    if (result.state === 'recorded') {
      const { rest, run: saved } = result.saved
      const done = sale.entry.paper ? `Paper fill recorded. Devnet signature ${short}.` : `Swap confirmed and recorded. ${short}.`
      setNote(`${done}${restText(rest, saved.row.symbol)}`)
      setTrail(null)
      setOffer(null)
      // The rest of a part sale is a new sale with its own time, so the phone needs a buzz for it.
      await rescheduleRun(saved).catch(() => undefined)
      client.setQueryData<Awaited<ReturnType<typeof fetchRun>>>(['run', desk.apiUrl, id], (old) => (old ? { ...old, run: saved } : old))
    } else if (result.state === 'unsold') {
      setNote(`${result.verdict === 'failed' ? 'Solana rejected the swap' : 'The swap never reached Solana'}, so nothing was sold. ${short}. You can sign it again.`)
    } else if (result.state === 'unconfirmed') {
      setNote(`You signed this sale. Solana has not confirmed it yet. ${short}. Steward will not ask for it again until that is settled.`)
    } else if (result.state === 'unrecorded') {
      setNote(`You signed this sale and it went through. Steward's server has not recorded it yet. ${short}. It is saved on this phone.`)
    }
    setUnsettled(readSignedSales(id))
    await client.invalidateQueries({ queryKey: ['run', desk.apiUrl, id] })
  }

  async function settleAgain(sale: SignedSale) {
    setBusyIndex(sale.index)
    try {
      await settle(sale)
    } finally {
      setBusyIndex(null)
    }
  }

  // A sale signed before the app was closed or the connection dropped is finished when the exit is opened again.
  const resumed = useRef<string | null>(null)
  useEffect(() => {
    if (resumed.current === id) return
    resumed.current = id
    void Promise.resolve().then(async () => {
      setUnsettled(readSignedSales(id))
      for (const sale of readSignedSales(id)) await settleAgain(sale)
    })
  })

  async function sign(index: number, acknowledgeHolder = false, part?: FitView) {
    if (!desk.account || readSignedSales(id).some((sale) => sale.index === index)) return
    setBusyIndex(index)
    setNote(null)
    let opened = false
    try {
      const checked = await checkTranche(desk.apiUrl, id, index, acknowledgeHolder, part?.sizeTokens)
      setTrail(checked.outcome)
      setOffer(checked.fit ? { fit: checked.fit, index } : null)
      if (!checked.outcome.pass) {
        if (checked.outcome.action === 'pause' && checked.outcome.guard === 'launchCooldown') {
          // A hold, not a fault: the tranche stays pending and passes once the pool is 20 minutes old.
          setNote(`Launch cooldown: ${checked.outcome.reason}. Tap Sign again once it has passed.`)
        } else if (checked.outcome.action === 'pause') {
          setNote('Holder alarm. Acknowledge it to run the checks again, or leave the tranche unsigned.')
        } else {
          await scheduleTrancheNotification('Tranche blocked', checked.outcome.reason, new Date().toISOString(), id, false).catch(() => undefined)
          setNote(checked.outcome.reason)
        }
        // The market was just read again, so the advice and its offer may have changed.
        void client.invalidateQueries({ queryKey: ['advice', desk.apiUrl, id] })
        return
      }
      if (!checked.sign) {
        setNote('Guards passed but there is nothing to sign.')
        return
      }
      opened = true
      const signature = await signTranche({
        client: desk.client,
        getTransactionSigner: desk.getTransactionSigner,
        owner: desk.account.address,
        sign: checked.sign,
        signAndSendTransactions: desk.signAndSendTransactions,
      })
      // Saved before anything else: from here the sale is signed, whatever the network or the server does next.
      opened = false
      const planned = run.data?.run
      const tranche = planned?.tranches.find((item) => item.index === index)
      const paper = checked.sign.kind === 'devnet-memo'
      const quoted = checked.sign.kind === 'jupiter-swap' ? checked.sign.outUsd : null
      const sale: SignedSale = {
        entry: {
          at: new Date().toISOString(),
          chunkIndex: index,
          chunks: planned?.tranches.length ?? null,
          gainGbp: null,
          id: signature,
          mint: planned?.row.mint ?? '',
          paper,
          savedUsd: null,
          signature,
          symbol: planned?.row.symbol ?? 'TOKEN',
          tokens: part?.sizeTokens ?? tranche?.sizeTokens ?? 0,
          usd: quoted ?? part?.usd ?? tranche?.paperFillUsd ?? tranche?.expectedOutUsd ?? null,
        },
        index,
        // A paper sale moves no tokens, so there is nothing to confirm before it is recorded.
        landed: paper,
        runId: id,
      }
      saveSignedSale(sale)
      setUnsettled(readSignedSales(id))
      setNote(paper ? 'Signed. Recording the paper fill.' : 'Signed. Waiting for Solana to confirm the swap.')
      await settle(sale)
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        // The server lost the exit while this screen was open. Reading it again shows that.
        await client.invalidateQueries({ queryKey: ['run', desk.apiUrl, id] })
        return
      }
      const message = err instanceof Error ? err.message : 'Signing failed'
      if (/reject|declin|cancel/i.test(message)) {
        setNote('The wallet declined the signature. The tranche stays unsigned.')
      } else if (message.includes('Not enough SOL')) {
        setNote(`${message} Tap Get devnet SOL for the fee on the Portfolio tab, then tap Sign and send devnet memo once. If that fails too, request 1 SOL at faucet.solana.com for the address on the Portfolio tab.`)
      } else if (opened && desk.mode === 'live') {
        // The wallet was open and did not answer. It may have sent the swap, and only the wallet knows.
        setNote(`${message} The wallet did not confirm the swap to Steward. Check its activity before you sign this sale again.`)
      } else {
        setNote(message)
      }
    } finally {
      setBusyIndex(null)
    }
  }

  const started = useRef(false)
  useEffect(() => {
    // A sale still being settled comes first, so two sales never use the wallet or the screen at once.
    if (!autosign || started.current || !desk.account || !run.data || unsettled.length) return
    const due = (tranche: { status: string; at: string }) => tranche.status === 'pending' && Date.parse(tranche.at) <= Date.now()
    // Sign exit on a tranche's notification opens that tranche. A server alert names no tranche, so it takes the earliest due.
    const named = wanted !== undefined ? run.data.run.tranches.find((tranche) => tranche.index === wanted && due(tranche)) : undefined
    const next = named ?? run.data.run.tranches.find(due)
    if (!next) return
    started.current = true
    // Start the signing after the effect, not inside it.
    void Promise.resolve().then(() => sign(next.index))
  }, [autosign, desk.account, run.data, unsettled.length, wanted])

  const data = run.data?.run
  // Past the deadline, or stopped: the server refuses every sale that is left, so there is nothing to sign.
  const ended = !!data && (data.killed || Date.parse(data.deadline) <= now) && data.tranches.some((tranche) => tranche.status !== 'signed')
  const lost = run.error instanceof ApiError && run.error.status === 404
  // Changes when the run does, so the replay and the log are read again.
  const version = data ? `${data.tranches.map((t) => t.status).join(',')}|${data.killed}|${data.watch?.firedAt ?? ''}|${data.watch?.checkedAt ?? ''}` : ''

  return (
    <ShellUiPage contentContainerClassName="pb-8">
      {run.isLoading ? <ActivityIndicator color="#5B9BFF" /> : null}
      {run.error ? (
        lost ? (
          <LostExit id={id} />
        ) : (
          <Text className="text-sm text-[#F87171]">{run.error.message}</Text>
        )
      ) : null}
      {data && !lost ? (
        <>
          <ModeBanner
            label={data.label}
            note={
              data.mode === 'judge'
                ? 'Devnet signs a memo, not a swap. The fill stays paper.'
                : 'Mainnet signs the Jupiter swap.'
            }
          />
          <View className="gap-1">
            <Text className="text-2xl font-bold text-[#EEF2FA]">{data.row.symbol}</Text>
            <Text className="text-base leading-6 text-[#EEF2FA]">“{data.rule}”</Text>
            <Sourced label="Cash out when planned" source={data.row.sources?.cashOut}>
              <Text className="text-sm leading-5 text-[#8D9BB5]">
                Wallet says {usd(data.row.quotedUsd)} · cash out {usd(data.row.realisableUsd)}
              </Text>
            </Sourced>
            <Text className="text-sm leading-5 text-[#8D9BB5]">
              {data.watch && !data.watch.firedAt ? 'Watch ends' : 'Deadline'} {when(data.deadline)}
            </Text>
          </View>
          {view === 'run' && fills.data ? <FillAverage averageBps={fills.data.averageBps} scored={fills.data.scored} total={fills.data.fills.length} /> : null}
          {view === 'run' && ended ? <EndedExit run={settledView(data, unsettled)} /> : null}
          {view === 'run' && !ended ? <NextSaleCard advice={advice.data?.advice} busy={busyIndex !== null || !desk.account} now={now} onSignPart={(index, fit) => void sign(index, false, fit)} run={settledView(data, unsettled)} /> : null}
          {view === 'run' ? <ShareReceipt armed run={data} /> : null}
          <View accessibilityRole="tablist" className="flex-row gap-2">
            {(['run', 'replay', 'log'] as const).map((tab) => (
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: view === tab }}
                className={`flex-1 items-center rounded-2xl px-4 py-3 ${view === tab ? 'bg-[#2563EB]' : 'border border-[#2A3852]'}`}
                key={tab}
                onPress={() => setView(tab)}
              >
                <Text className={`text-sm font-bold ${view === tab ? 'text-white' : 'text-[#EEF2FA]'}`}>{tab === 'run' ? 'Run' : tab === 'replay' ? 'Replay' : 'Desk log'}</Text>
              </Pressable>
            ))}
          </View>
          {view === 'replay' ? <ReplayPanel apiUrl={desk.apiUrl} id={id} version={version} /> : null}
          {view === 'log' ? <DeskLog apiUrl={desk.apiUrl} fills={fills.data?.fills ?? []} run={data} version={version} /> : null}
          {view === 'run' && data.mandate.trigger && data.watch ? <WatchCard trigger={data.mandate.trigger} watch={data.watch} /> : null}
          {view === 'run' && data.tranches.map((tranche) => (
            <View key={tranche.index} className="gap-3 rounded-2xl bg-[#131C2E] px-4 py-4">
              <Text className="text-base font-bold text-[#EEF2FA]">
                Tranche {tranche.index + 1} · {tranche.status}
              </Text>
              <Sourced label={`Tranche ${tranche.index + 1} expected out`} source={data.row.sources?.cashOut}>
                <Text className="text-sm text-[#8D9BB5]">
                  {when(tranche.at)} · {tokenAmount(tranche.sizeTokens)} tokens · {usd(tranche.expectedOutUsd)} · impact {bps(tranche.expectedImpactBps)}
                </Text>
              </Sourced>
              {tranche.paper && tranche.paperFillUsd !== undefined ? (
                <Text className="text-sm text-[#5B9BFF]">Paper fill {usd(tranche.paperFillUsd)}. Not a swap.</Text>
              ) : null}
              {tranche.signature ? <Text className="text-xs text-[#34D399]">Signature {ellipsify(tranche.signature, 10)}</Text> : null}
              {(() => {
                const fill = fills.data?.fills.find((item) => item.trancheIndex === tranche.index)
                return tranche.status === 'signed' && fill ? <FillScoreRow fill={fill} /> : null
              })()}
              {unsettled.filter((sale) => sale.index === tranche.index && tranche.status !== 'signed').map((sale) => (
                <View className="gap-2" key={sale.entry.signature}>
                  <Text className="text-sm leading-5 text-[#FBBF24]">
                    Signed on this phone. {sale.landed ? "Waiting for Steward's server to record it." : 'Waiting for Solana to confirm it.'} {ellipsify(sale.entry.signature, 8)}
                  </Text>
                  <DeskButton disabled={busyIndex !== null} label={busyIndex === tranche.index ? 'Checking…' : 'Check again'} onPress={() => void settleAgain(sale)} tone="ghost" />
                </View>
              ))}
              {tranche.blockReason && tranche.status !== 'signed' && !unsettled.some((sale) => sale.index === tranche.index) ? <Text className="text-sm text-[#F87171]">{tranche.blockReason}</Text> : null}
              {!ended && offer?.index === tranche.index && tranche.status !== 'signed' && !unsettled.some((sale) => sale.index === tranche.index) ? (
                <FitButton busy={busyIndex !== null || !desk.account} fit={offer.fit} onPress={() => void sign(tranche.index, false, offer.fit)} symbol={data.row.symbol} />
              ) : null}
              {!ended && tranche.status !== 'signed' && !unsettled.some((sale) => sale.index === tranche.index) ? (
                <DeskButton
                  disabled={busyIndex !== null || !desk.account || Date.parse(tranche.at) > now}
                  label={
                    Date.parse(tranche.at) > now
                      ? `Due ${when(tranche.at)}`
                      : busyIndex === tranche.index
                        ? 'Waiting for the wallet…'
                        : desk.mode === 'judge'
                          ? 'Sign and send devnet memo'
                          : 'Sign and send swap'
                  }
                  onPress={() => sign(tranche.index)}
                  tone={offer?.index === tranche.index ? 'ghost' : 'primary'}
                />
              ) : null}
            </View>
          ))}
          {view === 'run' && note ? <Text className="text-sm leading-5 text-[#EEF2FA]">{note}</Text> : null}
          {view === 'run' && trail && !trail.pass && trail.action === 'pause' && trail.guard === 'holderAlarm' ? (
            <DeskButton disabled={busyIndex !== null} label="Acknowledge holder alarm and sign" onPress={() => sign(trail.guard === 'holderAlarm' ? data.tranches.find((t) => t.status !== 'signed')?.index ?? 0 : 0, true)} />
          ) : null}
          {view === 'run' && trail ? <GuardList trail={trail.trail} /> : null}
        </>
      ) : null}
      <Attribution />
    </ShellUiPage>
  )
}
