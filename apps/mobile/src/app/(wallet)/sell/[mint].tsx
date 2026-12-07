import { useLocalSearchParams } from 'expo-router'
import { SellScreen } from '@/features/desk/sell-screen'

export default function SellRoute() {
  const { mint, symbol, tokens } = useLocalSearchParams<{ mint: string; symbol?: string; tokens?: string }>()
  return <SellScreen mint={mint} symbol={symbol} tokens={tokens} />
}
