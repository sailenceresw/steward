import { useLocalSearchParams } from 'expo-router'
import { PlanScreen } from '@/features/desk/plan-screen'

export default function PlanRoute() {
  const params = useLocalSearchParams<{ mint: string; rule?: string; symbol?: string }>()
  const mint = Array.isArray(params.mint) ? params.mint[0] : params.mint
  const symbol = Array.isArray(params.symbol) ? params.symbol[0] : params.symbol
  const rule = Array.isArray(params.rule) ? params.rule[0] : params.rule
  if (!mint) return null
  return <PlanScreen mint={mint} rule={rule} symbol={symbol} />
}
