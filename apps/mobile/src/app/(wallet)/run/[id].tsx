import { useLocalSearchParams } from 'expo-router'
import { RunScreen } from '@/features/desk/run-screen'

export default function RunRoute() {
  const params = useLocalSearchParams<{ autosign?: string; id: string }>()
  const id = Array.isArray(params.id) ? params.id[0] : params.id
  const autosign = (Array.isArray(params.autosign) ? params.autosign[0] : params.autosign) === '1'
  if (!id) return null
  return <RunScreen autosign={autosign} id={id} />
}
