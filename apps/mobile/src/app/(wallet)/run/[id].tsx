import { useLocalSearchParams } from 'expo-router'
import { RunScreen } from '@/features/desk/run-screen'

export default function RunRoute() {
  const params = useLocalSearchParams<{ autosign?: string; id: string; tranche?: string }>()
  const id = Array.isArray(params.id) ? params.id[0] : params.id
  const autosign = (Array.isArray(params.autosign) ? params.autosign[0] : params.autosign) === '1'
  const raw = Array.isArray(params.tranche) ? params.tranche[0] : params.tranche
  const tranche = raw !== undefined && /^\d+$/.test(raw) ? Number(raw) : undefined
  if (!id) return null
  return <RunScreen autosign={autosign} id={id} tranche={tranche} />
}
