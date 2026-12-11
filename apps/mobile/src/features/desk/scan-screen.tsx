import { CameraView, useCameraPermissions } from 'expo-camera'
import { useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { Text, TextInput, View } from 'react-native'
import { useOpenAddress } from '@/features/desk/lookup'
import { Attribution, DeskButton } from '@/features/desk/ui'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

export function ScanScreen() {
  const [permission, request] = useCameraPermissions()
  const [manual, setManual] = useState('')
  const lookup = useOpenAddress('That QR is not a Solana wallet or token address.')
  const [locked, setLocked] = useState(false)
  // The Scan tab stays mounted after it opens a token. Unlock on return, or the
  // camera ignores every QR until the app restarts.
  useFocusEffect(useCallback(() => setLocked(false), []))

  // A wallet opens its read-only portfolio and a mint opens its token screen. The camera
  // stays locked while the server answers, so one QR is not looked up many times.
  async function openScan(raw: string) {
    setLocked(true)
    const opened = await lookup.open(raw)
    if (!opened) setLocked(false)
  }

  return (
    <ShellUiPage contentContainerClassName="pb-8">
      <View className="gap-2">
        <Text className="text-3xl font-bold text-[#EEF2FA]">Scan a wallet or token</Text>
        <Text className="text-base leading-6 text-[#8D9BB5]">Point the camera at the Receive QR of a wallet to see its portfolio without connecting, or at a token QR to open that token. You can also paste either address.</Text>
      </View>
      {!permission?.granted ? (
        <DeskButton label="Allow the camera" onPress={() => void request()} />
      ) : (
        <View className="h-72 overflow-hidden rounded-3xl">
          <CameraView
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            facing="back"
            onBarcodeScanned={locked ? undefined : (event) => void openScan(event.data)}
            style={{ flex: 1 }}
          />
        </View>
      )}
      <TextInput
        autoCapitalize="none"
        autoCorrect={false}
        className="rounded-2xl bg-[#131C2E] px-4 py-3 text-base text-[#EEF2FA]"
        onChangeText={setManual}
        placeholder="Paste a wallet or mint address"
        placeholderTextColor="#64748B"
        value={manual}
      />
      <DeskButton disabled={lookup.busy} label={lookup.busy ? 'Looking up…' : 'Open this address'} onPress={() => void lookup.open(manual)} />
      {lookup.error ? <Text className="text-sm text-[#F87171]">{lookup.error}</Text> : null}
      <Attribution />
    </ShellUiPage>
  )
}
