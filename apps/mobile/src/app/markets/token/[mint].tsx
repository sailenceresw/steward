import { useLocalSearchParams } from 'expo-router'
import { TokenScreen } from '@/features/desk/token-screen'

export default function TokenRoute() {
  const params = useLocalSearchParams<{ mint: string }>()
  const mint = Array.isArray(params.mint) ? params.mint[0] : params.mint
  if (!mint) return null
  return <TokenScreen mint={mint} />
}
