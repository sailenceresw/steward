import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { fetchAll, searchTokens } from '@/features/desk/api'
import { TrendingList } from '@/features/desk/trending-list'
import type { TrendingRow } from '@/features/desk/types'
import { DeskButton, Field } from '@/features/desk/ui'

/** Waits for a pause in typing, so a name is one search and not one per letter. */
const TYPING_MS = 450

/**
 * Every Solana token CoinGecko ranks, from number one down, a page at a time. The search box also finds
 * tokens with no rank, by name, symbol or address.
 */
export function AllTokens({
  apiUrl,
  onOpen,
  onStar,
  pinned,
}: {
  apiUrl: string
  onOpen: (row: TrendingRow) => void
  onStar: (row: TrendingRow) => void
  pinned: Set<string>
}) {
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), TYPING_MS)
    return () => clearTimeout(timer)
  }, [text])
  const searching = text.trim().length >= 2

  const all = useInfiniteQuery({
    getNextPageParam: (last: { more: boolean; page: number }) => (last.more ? last.page + 1 : undefined),
    initialPageParam: 1,
    queryFn: ({ pageParam }) => fetchAll(apiUrl, pageParam),
    queryKey: ['all-tokens', apiUrl],
    staleTime: 10 * 60_000,
  })
  const found = useQuery({
    enabled: q.length >= 2,
    queryFn: () => searchTokens(apiUrl, q),
    queryKey: ['search-tokens', apiUrl, q],
    staleTime: 2 * 60_000,
  })

  // A token can move from one page to the next while the list is read, so each is kept once.
  const seen = new Set<string>()
  const rows = (all.data?.pages ?? []).flatMap((page) => page.rows).filter((row) => !seen.has(row.mint) && seen.add(row.mint))
  const pending = searching && (found.isFetching || q !== text.trim())

  return (
    <>
      <View className="gap-2">
        <Text className="text-2xl font-bold text-[#EEF2FA]">All Solana tokens</Text>
        <Text className="text-sm leading-5 text-[#8D9BB5]">
          Ranked by CoinGecko market cap, largest first. It counts a coin on every chain it trades on. SOL, stablecoins, wrapped and staked coins, and tokenized funds are left out.
        </Text>
      </View>
      <Field keyboardType="default" label="Search any Solana token" onChangeText={setText} placeholder="Name, symbol or address" value={text} />
      {searching ? (
        <>
          {pending ? <ActivityIndicator color="#5B9BFF" /> : null}
          {found.error && !pending ? <Text className="text-sm text-[#F87171]">{found.error.message}</Text> : null}
          {found.data?.note ? <Text className="text-sm text-[#5B9BFF]">{found.data.note}</Text> : null}
          {found.data && !pending && !found.data.rows.length && !found.data.note ? (
            <Text className="text-sm leading-5 text-[#8D9BB5]">No Solana token with a pool matches that. Check the spelling, or paste its address.</Text>
          ) : null}
          {found.data?.rows.length && !pending ? (
            <>
              <Text className="text-sm leading-5 text-[#FBBF24]">Anyone can copy a name. The most traded is first. Check the address before you trust one.</Text>
              <TrendingList onOpen={onOpen} onStar={onStar} pinned={pinned} rows={found.data.rows} showMint />
            </>
          ) : null}
        </>
      ) : (
        <>
          {all.isLoading ? <Text className="text-sm text-[#8D9BB5]">Reading the token list</Text> : null}
          {all.error ? <Text className="text-sm text-[#F87171]">{all.error.message}</Text> : null}
          {all.data?.pages[0]?.note ? <Text className="text-sm text-[#5B9BFF]">{all.data.pages[0].note}</Text> : null}
          <TrendingList onOpen={onOpen} onStar={onStar} pinned={pinned} rows={rows} />
          {all.hasNextPage ? (
            <DeskButton
              disabled={all.isFetchingNextPage}
              label={all.isFetchingNextPage ? 'Reading more tokens…' : 'Show more tokens'}
              onPress={() => void all.fetchNextPage()}
              tone="ghost"
            />
          ) : null}
        </>
      )}
    </>
  )
}
