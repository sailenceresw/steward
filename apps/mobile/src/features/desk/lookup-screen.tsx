import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { ActivityIndicator, Text, View } from 'react-native'
import { fetchBook } from '@/features/desk/api'
import { UnpricedCard } from '@/features/desk/book-screen'
import { ExitCostHeadline } from '@/features/desk/exit-cost-headline'
import { SAMPLE_WALLET } from '@/features/desk/lookup'
import { Attribution, ModeBanner, RowCard } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

/** Any wallet's mainnet portfolio, read without connecting it. Nothing here can sign. */
export function LookupScreen({ address }: { address: string }) {
  const desk = useDesk()
  const router = useRouter()
  const sample = SAMPLE_WALLET !== '' && address === SAMPLE_WALLET
  const book = useQuery({
    queryFn: () => fetchBook(desk.apiUrl, address, 'live', 'mainnet'),
    queryKey: ['lookup', desk.apiUrl, address],
  })
  const openToken = (mint: string) => router.push({ pathname: '/token/[mint]', params: { mint } })

  return (
    <ShellUiPage contentContainerClassName="pb-8">
      <View className="gap-2">
        <Text className="text-3xl font-bold text-[#EEF2FA]">{sample ? 'Sample wallet' : 'Wallet lookup'}</Text>
        <Text selectable className="text-xs text-[#8D9BB5]">
          {address}
        </Text>
      </View>
      <ModeBanner
        label="READ-ONLY · MAINNET"
        note="Every token in this wallet, what it would really sell for, and the days to exit. Nothing here can sign. To plan or sign a sale, connect your own wallet on the Portfolio tab."
      />
      {book.data ? <ExitCostHeadline rows={book.data.rows} /> : null}
      {book.isLoading ? (
        <View className="items-center gap-2 py-6">
          <ActivityIndicator color="#5B9BFF" />
          <Text className="text-sm text-[#8D9BB5]">Reading balances and CoinGecko pools</Text>
        </View>
      ) : null}
      {book.error ? <Text className="text-sm leading-5 text-[#F87171]">{book.error.message}</Text> : null}
      {book.data && book.data.rows.length === 0 && (book.data.unpriced?.length ?? 0) === 0 ? (
        <Text className="text-base leading-6 text-[#EEF2FA]">This wallet has no token balances to show.</Text>
      ) : null}
      {book.data?.rows.map((row) => <RowCard key={row.mint} onPress={() => openToken(row.mint)} row={row} />)}
      {book.data?.unpriced?.map((row) => <UnpricedCard key={`${row.program}-${row.mint}`} onPress={() => openToken(row.mint)} row={row} />)}
      <Attribution />
    </ShellUiPage>
  )
}
