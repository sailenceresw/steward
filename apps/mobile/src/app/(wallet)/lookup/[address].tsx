import { useLocalSearchParams } from 'expo-router'
import { LookupScreen } from '@/features/desk/lookup-screen'

export default function LookupRoute() {
  const params = useLocalSearchParams<{ address: string }>()
  const address = Array.isArray(params.address) ? params.address[0] : params.address
  if (!address) return null
  return <LookupScreen address={address} />
}
