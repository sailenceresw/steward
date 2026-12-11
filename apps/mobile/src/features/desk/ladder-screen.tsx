import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { ActivityIndicator, Text, View } from 'react-native'
import { fetchBook } from '@/features/desk/api'
import { Attribution, ModeBanner, RowCard } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

export function LadderScreen() {
  const desk = useDesk()
  const router = useRouter()
  const book = useQuery({
    enabled: !!desk.account,
    queryFn: () => fetchBook(desk.apiUrl, desk.account!.address, desk.mode, desk.cluster),
    queryKey: ['book', desk.apiUrl, desk.account?.address, desk.mode, desk.cluster],
  })
  const rows = [...(book.data?.rows ?? [])].sort((a, b) => a.exitRank - b.exitRank)

  return (
    <ShellUiPage contentContainerClassName="pb-8">
      <View className="gap-2">
        <Text className="text-3xl font-bold text-[#EEF2FA]">Exit ladder</Text>
        <Text className="text-base leading-6 text-[#8D9BB5]">
          Rank #1 is the hardest bag to sell. Quote rank is price impact alone. Exit rank also counts days to a clean sale and whether the biggest holders are already selling. ▼ means the bag is harder to exit than the quote says.
        </Text>
      </View>
      {book.data ? <ModeBanner label={book.data.label} /> : null}
      {!desk.account ? <Text className="text-base text-[#EEF2FA]">Connect a wallet on the Portfolio tab.</Text> : null}
      {book.isLoading ? <ActivityIndicator color="#5B9BFF" /> : null}
      {book.error ? <Text className="text-sm text-[#F87171]">{book.error.message}</Text> : null}
      {rows.map((row) => (
        <RowCard key={row.mint} onPlan={() => router.push({ pathname: '/plan', params: { mint: row.mint, symbol: row.symbol } })} onPress={() => router.push({ pathname: '/token/[mint]', params: { mint: row.mint } })} row={row} />
      ))}
      <Attribution />
    </ShellUiPage>
  )
}
