import { hasSeekerGenesisToken } from '@solana-mobile/skr-genesis-token'
import { getBase64Decoder } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'
import Constants from 'expo-constants'
import Ionicons from '@expo/vector-icons/Ionicons'
import { Link } from 'expo-router'
import { Card } from 'heroui-native/card'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'

import { genesisChallenge, genesisVerify } from '@/features/desk/api'
import { BacktestCard } from '@/features/desk/backtest-card'
import { setApiUrl, setJudgeMode } from '@/features/desk/prefs'
import { DeskButton } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { mainnetRpc } from '@/features/wallet/data-access/mainnet-rpc'
import packageJson from '../../../package.json'

export function SettingsFeatureEntry() {
  const { tintColor } = useTheme()
  const desk = useDesk()
  const appName = Constants.expoConfig?.name ?? 'Steward Pocket'
  const appVersion = packageJson.version
  const [url, setUrl] = useState(desk.apiUrl)
  const [genesisNote, setGenesisNote] = useState<string | null>(null)
  const [genesisBusy, setGenesisBusy] = useState(false)
  const onDevice = useQuery({
    enabled: !!desk.account,
    queryFn: async () => {
      try {
        return { holds: await hasSeekerGenesisToken(mainnetRpc, desk.account!.address), error: null as string | null }
      } catch (err) {
        return { holds: false, error: err instanceof Error ? err.message : 'Genesis check failed' }
      }
    },
    queryKey: ['has-seeker-genesis-token', desk.account?.address],
  })

  async function verifyGenesis() {
    if (!desk.account) return
    setGenesisBusy(true)
    setGenesisNote(null)
    try {
      const challenge = await genesisChallenge(desk.apiUrl, desk.account.address)
      const signed = await desk.signMessages(new TextEncoder().encode(challenge.message))
      const signatureBase64 = getBase64Decoder().decode(signed)
      const result = await genesisVerify(desk.apiUrl, challenge.nonce, signatureBase64)
      setGenesisNote(result.reason)
    } catch (err) {
      setGenesisNote(err instanceof Error ? err.message : 'Could not verify the Genesis Token')
    } finally {
      setGenesisBusy(false)
    }
  }

  return (
    <ShellUiPage contentClassName="flex-1 justify-between gap-0">
      <View className="gap-6">
        <Link asChild href="/settings/how-it-works">
          <Pressable accessibilityRole="button">
            <Card className="gap-2 p-5">
              <View className="flex-row items-center gap-2">
                <Ionicons color={tintColor} name="book-outline" size={22} />
                <Card.Title className="flex-1 text-xl font-bold">How it works</Card.Title>
                <Ionicons color={tintColor} name="chevron-forward" size={18} />
              </View>
              <Card.Description className="leading-relaxed">
                Where the numbers come from, the eight checks before each sale, and why your wallet signs every one.
              </Card.Description>
            </Card>
          </Pressable>
        </Link>
        <Card className="gap-3 p-5">
          <Card.Title className="text-xl font-bold">Judge mode</Card.Title>
          <Card.Description className="leading-relaxed">
            {desk.mode === 'judge'
              ? 'On. Sales are paper: you sign a harmless devnet note instead of a swap, so you can try the whole app safely.'
              : 'Off. Once the safety checks pass, your wallet signs real Jupiter swaps on mainnet.'}
          </Card.Description>
          {desk.cluster === 'mainnet' ? (
            <DeskButton
              label={desk.judge ? 'Turn judge mode off' : 'Turn judge mode on'}
              onPress={() => setJudgeMode(!desk.judge)}
              tone="ghost"
            />
          ) : (
            // On devnet the mode is always judge (see use-desk.ts), so a toggle here
            // did nothing and its label contradicted the "On." status above.
            <Text className="text-sm leading-5 text-[#8D9BB5]">Always on while you are on devnet. Real swaps need mainnet.</Text>
          )}
        </Card>
        <BacktestCard />
        <Card className="gap-3 p-5">
          <Card.Title className="text-xl font-bold">Seeker Genesis Token</Card.Title>
          <Card.Description className="leading-relaxed">
            Seeker owners skip the daily data limit that everyone else shares. Sign a message to show this wallet holds the
            token. It moves nothing and costs nothing.
          </Card.Description>
          {desk.account ? (
            <Text className="text-sm leading-5 text-[#EEF2FA]">
              {onDevice.isLoading
                ? 'Checking mainnet…'
                : onDevice.data?.error
                  ? `Could not check: ${onDevice.data.error}`
                  : onDevice.data?.holds
                    ? 'This wallet holds a Seeker Genesis Token on mainnet.'
                    : 'No Seeker Genesis Token in this wallet on mainnet.'}
            </Text>
          ) : (
            <Text className="text-sm text-[#8D9BB5]">Connect a wallet on the Portfolio tab to sign the check.</Text>
          )}
          <DeskButton
            disabled={!desk.account || genesisBusy}
            label={genesisBusy ? 'Waiting for the wallet…' : 'Sign and verify perk'}
            onPress={() => void verifyGenesis()}
            tone="ghost"
          />
          {genesisNote ? (
            <Text className="text-sm leading-5 text-[#EEF2FA]">{genesisNote}</Text>
          ) : null}
        </Card>
        <Link asChild href="/settings/cluster">
          <Pressable accessibilityRole="button">
            <Card className="gap-2 p-5">
              <View className="flex-row items-center gap-2">
                <Ionicons color={tintColor} name="globe-outline" size={22} />
                <Card.Title className="flex-1 text-xl font-bold">Network</Card.Title>
                <Ionicons color={tintColor} name="chevron-forward" size={18} />
              </View>
              <Card.Description className="leading-relaxed">Devnet for paper sales, mainnet for real ones.</Card.Description>
            </Card>
          </Pressable>
        </Link>
        <Card className="gap-3 p-5">
          <Card.Title className="text-xl font-bold">Steward server</Card.Title>
          <Card.Description className="leading-relaxed">
            Prices and plans come from this server. Change it only if you run your own.
          </Card.Description>
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            className="rounded-xl border border-[#2A3852] bg-[#0B1120] px-3 py-3 text-base text-[#EEF2FA]"
            onChangeText={setUrl}
            value={url}
          />
          <DeskButton label="Save server" onPress={() => setApiUrl(url)} tone="ghost" />
        </Card>
      </View>
      <Text className="w-full py-3 text-center text-muted">{`${appName} v${appVersion}`}</Text>
    </ShellUiPage>
  )
}
