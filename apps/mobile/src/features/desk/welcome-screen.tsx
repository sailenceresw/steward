import { Anton_400Regular, useFonts } from '@expo-google-fonts/anton'
import { useRouter } from 'expo-router'
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { SAMPLE_WALLET } from '@/features/desk/lookup'
import { DeskButton } from '@/features/desk/ui'

/**
 * First launch only. Navy, no green, and nothing to sign. The button opens the sample wallet's
 * read-only portfolio when SAMPLE_WALLET is set, and Portfolio itself until then.
 */
export function WelcomeScreen({ onDone }: { onDone: () => void }) {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const [fontLoaded] = useFonts({ Anton_400Regular })

  function start() {
    onDone()
    if (SAMPLE_WALLET) router.push({ pathname: '/lookup/[address]', params: { address: SAMPLE_WALLET } })
  }

  return (
    <View style={[StyleSheet.absoluteFill, styles.page, { paddingBottom: insets.bottom + 24, paddingTop: insets.top + 48 }]}>
      {fontLoaded ? (
        <>
          <View className="flex-1 justify-center gap-5">
            <Text accessibilityRole="header" style={styles.headline}>
              KNOW WHEN TO GET OUT.
            </Text>
            <View className="flex-row items-center gap-3">
              <Image accessibilityIgnoresInvertColors accessible={false} resizeMode="contain" source={require('@/assets/images/splash-icon.png')} style={styles.mark} />
              <Text style={styles.brand}>STEWARD</Text>
            </View>
          </View>
          <View className="gap-4">
            <Text className="text-lg leading-7 text-[#EEF2FA]">The exit desk for Solana long-tail tokens</Text>
            <Pressable
              accessibilityLabel="Powered by CoinGecko API. Opens coingecko.com"
              accessibilityRole="link"
              onPress={() => void Linking.openURL('https://www.coingecko.com/en/api')}
            >
              <Image accessibilityIgnoresInvertColors resizeMode="contain" source={require('@/assets/attribution/coingecko-api.png')} style={styles.lockup} />
            </Pressable>
            <Text className="text-sm text-[#8D9BB5]">Wallet says $1,000 · Cash out $620 · Exit cost $380</Text>
            <DeskButton label="See your exit cost" onPress={start} />
          </View>
        </>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  brand: { color: '#EEF2FA', fontSize: 18, fontWeight: '700', letterSpacing: 12 },
  headline: { color: '#FFFFFF', fontFamily: 'Anton_400Regular', fontSize: 76, lineHeight: 84 },
  // The lockup PNG is 2000 x 363.
  lockup: { height: 30, width: 165 },
  // Steward's mark: an S in three tranches whose last stroke is the way out.
  mark: { height: 48, marginLeft: -4, width: 48 },
  page: { backgroundColor: '#0B1120', paddingHorizontal: 24, zIndex: 10 },
})
