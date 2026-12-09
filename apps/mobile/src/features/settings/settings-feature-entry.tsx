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
import { setApiUrl, setJudgeMode } from '@/features/desk/prefs'
import { DeskButton } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { ShellUiThemeSwitcher } from '@/features/shell/ui/shell-ui-theme-switcher'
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
        <Card className="gap-3 p-5">
          <Card.Title className="text-xl font-bold">Judge mode</Card.Title>
          <Card.Description className="leading-relaxed">
            {desk.mode === 'judge'
              ? 'On. Fills are paper and the signature is a devnet memo. Jupiter has no devnet, so a real swap stays mainnet-only.'
              : 'Off. This mainnet wallet can sign a Jupiter swap after the guards pass.'}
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
            <Text className="text-sm text-[#E07A5F]">
              Devnet always uses judge mode. Switch the cluster to mainnet for live swaps.
            </Text>
          )}
        </Card>
        <Card className="gap-3 p-5">
          <Card.Title className="text-xl font-bold">Proxy</Card.Title>
          <Card.Description className="leading-relaxed">
            CoinGecko key stays on this server. A saved URL here overrides the build-time EXPO_PUBLIC_STEWARD_API_URL.
            The fallback is http://10.0.2.2:8787 on an emulator.
          </Card.Description>
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            className="rounded-xl border border-[#3A332C] bg-[#1C1916] px-3 py-3 text-base text-[#F4EFE6]"
            onChangeText={setUrl}
            value={url}
          />
          <DeskButton label="Save proxy URL" onPress={() => setApiUrl(url)} tone="ghost" />
        </Card>
        <Card className="gap-3 p-5">
          <Card.Title className="text-xl font-bold">Seeker Genesis Token</Card.Title>
          <Card.Description className="leading-relaxed">
            Holders skip the shared daily CoinGecko budget. The check uses @solana-mobile/skr-genesis-token on mainnet,
            after you sign a message. A devnet Fake Wallet will not hold one. That is a normal result, not a crash.
          </Card.Description>
          {desk.account ? (
            <Text className="text-sm leading-5 text-[#1C1916] dark:text-[#F4EFE6]">
              {onDevice.isLoading
                ? 'Checking mainnet…'
                : onDevice.data?.error
                  ? `On-device check unavailable: ${onDevice.data.error}`
                  : onDevice.data?.holds
                    ? 'This wallet holds a Seeker Genesis Token on mainnet.'
                    : 'No Seeker Genesis Token in this wallet on mainnet.'}
            </Text>
          ) : (
            <Text className="text-sm text-[#A39888]">Connect a wallet on the Book tab to sign the check.</Text>
          )}
          <DeskButton
            disabled={!desk.account || genesisBusy}
            label={genesisBusy ? 'Waiting for the wallet…' : 'Sign and verify perk'}
            onPress={() => void verifyGenesis()}
            tone="ghost"
          />
          {genesisNote ? (
            <Text className="text-sm leading-5 text-[#1C1916] dark:text-[#F4EFE6]">{genesisNote}</Text>
          ) : null}
        </Card>
        <Link asChild href="/settings/cluster">
          <Pressable accessibilityRole="button">
            <Card className="gap-2 p-5">
              <View className="flex-row items-center gap-2">
                <Ionicons color={tintColor} name="server-outline" size={22} />
                <Card.Title className="flex-1 text-xl font-bold">Cluster</Card.Title>
                <Ionicons color={tintColor} name="chevron-forward" size={18} />
              </View>
              <Card.Description className="leading-relaxed">RPC and wallet authorization target.</Card.Description>
            </Card>
          </Pressable>
        </Link>
        <ShellUiThemeSwitcher />
      </View>
      <Text className="w-full py-3 text-center text-muted">{`${appName} v${appVersion}`}</Text>
    </ShellUiPage>
  )
}
