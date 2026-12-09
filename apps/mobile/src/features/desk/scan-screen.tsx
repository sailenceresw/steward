import { CameraView, useCameraPermissions } from 'expo-camera'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { Text, TextInput, View } from 'react-native'
import { mintFromScan } from '@/features/desk/format'
import { Attribution, DeskButton } from '@/features/desk/ui'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

export function ScanScreen() {
  const router = useRouter()
  const [permission, request] = useCameraPermissions()
  const [manual, setManual] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [locked, setLocked] = useState(false)
  // The Scan tab stays mounted after it opens a token. Unlock on return, or the
  // camera ignores every QR until the app restarts.
  useFocusEffect(useCallback(() => setLocked(false), []))

  function openMint(raw: string) {
    const mint = mintFromScan(raw)
    if (!mint) {
      setError('That QR or text does not contain a Solana mint address.')
      return
    }
    setLocked(true)
    router.push({ pathname: '/token/[mint]', params: { mint } })
  }

  return (
    <ShellUiPage contentContainerClassName="pb-8">
      <View className="gap-2">
        <Text className="text-3xl font-bold text-[#1C1916] dark:text-[#F4EFE6]">Scan a mint</Text>
        <Text className="text-base leading-6 text-[#6F6558] dark:text-[#A39888]">Point the camera at a token QR, or paste the mint. Steward reads liquidity, days to exit and the holder race before you plan a sale.</Text>
      </View>
      {!permission?.granted ? (
        <DeskButton label="Allow the camera" onPress={() => void request()} />
      ) : (
        <View className="h-72 overflow-hidden rounded-3xl">
          <CameraView
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            facing="back"
            onBarcodeScanned={locked ? undefined : (event) => openMint(event.data)}
            style={{ flex: 1 }}
          />
        </View>
      )}
      <TextInput
        autoCapitalize="none"
        autoCorrect={false}
        className="rounded-2xl bg-[#1C1916] px-4 py-3 text-base text-[#F4EFE6]"
        onChangeText={setManual}
        placeholder="Paste a mint address"
        placeholderTextColor="#6F6558"
        value={manual}
      />
      <DeskButton label="Open this mint" onPress={() => openMint(manual)} />
      {error ? <Text className="text-sm text-[#E07A5F]">{error}</Text> : null}
      <Attribution />
    </ShellUiPage>
  )
}
