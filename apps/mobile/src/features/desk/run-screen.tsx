import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { checkTranche, fetchRun, recordTranche } from '@/features/desk/api'
import { bps, tokenAmount, usd, when } from '@/features/desk/format'
import { pushHistory } from '@/features/desk/local-store'
import { scheduleTrancheNotification } from '@/features/desk/notify'
import { signTranche } from '@/features/desk/sign-tranche'
import { Attribution, DeskButton, GuardList, ModeBanner } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import type { GuardOutcome } from '@/features/desk/types'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { ellipsify } from '@/features/wallet/util/ellipsify'

export function RunScreen({ id, autosign = false }: { id: string; autosign?: boolean }) {
  const desk = useDesk()
  const client = useQueryClient()
  const run = useQuery({
    queryFn: () => fetchRun(desk.apiUrl, id),
    queryKey: ['run', desk.apiUrl, id],
  })
  const [busyIndex, setBusyIndex] = useState<number | null>(null)
  const [trail, setTrail] = useState<GuardOutcome | null>(null)
  const [note, setNote] = useState<string | null>(null)

  async function sign(index: number, acknowledgeHolder = false) {
    if (!desk.account) return
    setBusyIndex(index)
    setNote(null)
    try {
      const checked = await checkTranche(desk.apiUrl, id, index, acknowledgeHolder)
      setTrail(checked.outcome)
      if (!checked.outcome.pass) {
        if (checked.outcome.action === 'pause') {
          setNote('Holder alarm. Acknowledge it to run the checks again, or leave the tranche unsigned.')
        } else {
          await scheduleTrancheNotification('Tranche blocked', checked.outcome.reason, new Date().toISOString(), id, false).catch(() => undefined)
          // A tranche is sized for the hour it is planned in. Signed early, the volume check
          // measures it against the current, often quieter, hour. Say so instead of leaving
          // a bare block that reads like the plan was wrong.
          const tranche = run.data?.run.tranches.find((item) => item.index === index)
          const early = checked.outcome.guard === 'participationCap' && tranche && Date.parse(tranche.at) > Date.now()
          setNote(
            early
              ? `${checked.outcome.reason}. This tranche is sized for ${when(tranche.at)}, the hour it is planned in. Sign it then, or plan over a longer window for smaller tranches.`
              : checked.outcome.reason,
          )
        }
        return
      }
      if (!checked.sign) {
        setNote('Guards passed but there is nothing to sign.')
        return
      }
      const signature = await signTranche({
        client: desk.client,
        getTransactionSigner: desk.getTransactionSigner,
        owner: desk.account.address,
        sign: checked.sign,
        signAndSendTransactions: desk.signAndSendTransactions,
      })
      await recordTranche(desk.apiUrl, id, index, signature)
      // History lists what this phone signed. Only Sell in chunks wrote to it, so a
      // planned tranche that finalized on devnet still showed "Nothing signed yet".
      const planned = run.data?.run
      const tranche = planned?.tranches.find((item) => item.index === index)
      pushHistory({
        at: new Date().toISOString(),
        chunkIndex: index,
        chunks: planned?.tranches.length ?? null,
        gainGbp: null,
        id: signature,
        mint: planned?.row.mint ?? '',
        paper: checked.sign.kind === 'devnet-memo',
        savedUsd: null,
        signature,
        symbol: planned?.row.symbol ?? 'TOKEN',
        tokens: tranche?.sizeTokens ?? 0,
        usd: tranche?.paperFillUsd ?? tranche?.expectedOutUsd ?? null,
      })
      setNote(checked.sign.kind === 'devnet-memo' ? `Paper fill recorded. Devnet signature ${ellipsify(signature, 8)}.` : `Swap submitted. ${ellipsify(signature, 8)}.`)
      setTrail(null)
      await client.invalidateQueries({ queryKey: ['run', desk.apiUrl, id] })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Signing failed'
      if (/reject|declin|cancel/i.test(message)) {
        setNote('The wallet declined the signature. The tranche stays unsigned.')
      } else if (message.includes('Not enough SOL')) {
        setNote(`${message} Tap Get devnet SOL for the fee on the Book tab, then tap Sign and send devnet memo once. If that fails too, request 1 SOL at faucet.solana.com for the address on the Book tab.`)
      } else {
        setNote(message)
      }
    } finally {
      setBusyIndex(null)
    }
  }

  const started = useRef(false)
  useEffect(() => {
    if (!autosign || started.current || !desk.account || !run.data) return
    const next = run.data.run.tranches.find((tranche) => tranche.status === 'pending')
    if (!next) return
    started.current = true
    void sign(next.index)
  }, [autosign, desk.account, run.data])

  const data = run.data?.run

  return (
    <ShellUiPage contentContainerClassName="pb-8">
      {run.isLoading ? <ActivityIndicator color="#E8A54B" /> : null}
      {run.error ? <Text className="text-sm text-[#E07A5F]">{run.error.message}</Text> : null}
      {data ? (
        <>
          <ModeBanner
            label={data.label}
            note={
              data.mode === 'judge'
                ? `Devnet signs a memo, not a swap. The fill stays paper. ${data.rule}`
                : `Mainnet signs the Jupiter swap. ${data.rule}`
            }
          />
          <Text className="text-2xl font-bold text-[#1C1916] dark:text-[#F4EFE6]">{data.row.symbol}</Text>
          <Text className="text-sm leading-5 text-[#6F6558] dark:text-[#A39888]">
            Quoted {usd(data.row.quotedUsd)} · would clear {usd(data.row.realisableUsd)}. Deadline {when(data.deadline)}.
          </Text>
          {data.tranches.map((tranche) => (
            <View key={tranche.index} className="gap-3 rounded-2xl bg-[#1C1916] px-4 py-4">
              <Text className="text-base font-bold text-[#F4EFE6]">
                Tranche {tranche.index + 1} · {tranche.status}
              </Text>
              <Text className="text-sm text-[#A39888]">
                {when(tranche.at)} · {tokenAmount(tranche.sizeTokens)} tokens · {usd(tranche.expectedOutUsd)} · impact {bps(tranche.expectedImpactBps)}
              </Text>
              {tranche.paper && tranche.paperFillUsd !== undefined ? (
                <Text className="text-sm text-[#E8A54B]">Paper fill {usd(tranche.paperFillUsd)}. Not a swap.</Text>
              ) : null}
              {tranche.signature ? <Text className="text-xs text-[#8FBF9F]">Signature {ellipsify(tranche.signature, 10)}</Text> : null}
              {tranche.blockReason && tranche.status !== 'signed' ? <Text className="text-sm text-[#E07A5F]">{tranche.blockReason}</Text> : null}
              {tranche.status !== 'signed' ? (
                <DeskButton
                  disabled={busyIndex !== null || !desk.account}
                  label={
                    busyIndex === tranche.index
                      ? 'Waiting for the wallet…'
                      : desk.mode === 'judge'
                        ? 'Sign and send devnet memo'
                        : 'Sign and send swap'
                  }
                  onPress={() => sign(tranche.index)}
                />
              ) : null}
            </View>
          ))}
          {note ? <Text className="text-sm leading-5 text-[#1C1916] dark:text-[#F4EFE6]">{note}</Text> : null}
          {trail && !trail.pass && trail.action === 'pause' ? (
            <DeskButton disabled={busyIndex !== null} label="Acknowledge holder alarm and sign" onPress={() => sign(trail.guard === 'holderAlarm' ? data.tranches.find((t) => t.status !== 'signed')?.index ?? 0 : 0, true)} />
          ) : null}
          {trail ? <GuardList trail={trail.trail} /> : null}
        </>
      ) : null}
      <Attribution />
    </ShellUiPage>
  )
}
