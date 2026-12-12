import Ionicons from '@expo/vector-icons/Ionicons'
import { useRouter } from 'expo-router'
import { Pressable } from 'react-native'

/** For pages opened from a button on another tab, where the header has no arrow of its own. */
export function ShellUiBackButton({ tintColor }: { tintColor: string }) {
  const router = useRouter()
  return (
    <Pressable
      accessibilityLabel="Back"
      accessibilityRole="button"
      hitSlop={12}
      onPress={() => (router.canGoBack() ? router.back() : router.navigate('/'))}
      style={{ marginRight: 16 }}
    >
      <Ionicons color={tintColor} name="arrow-back" size={24} />
    </Pressable>
  )
}
