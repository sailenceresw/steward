import { useQuery } from '@tanstack/react-query'
import { fetchBook } from '@/features/desk/api'
import { useDesk } from '@/features/desk/use-desk'

/**
 * What the connected portfolio holds of one token, read from the Portfolio answer already on the phone.
 * In judge mode that is the paper position. Null means it is not held, or not known yet.
 */
export function useHolding(mint: string): { tokens: number; usd: number | null } | null {
  const desk = useDesk()
  const book = useQuery({
    enabled: !!desk.account,
    queryFn: () => fetchBook(desk.apiUrl, desk.account!.address, desk.mode, desk.cluster),
    queryKey: ['book', desk.apiUrl, desk.account?.address, desk.mode, desk.cluster],
    staleTime: Infinity,
  })
  const row = book.data?.rows.find((item) => item.mint === mint)
  if (row) return { tokens: row.balanceTokens, usd: row.quotedUsd }
  // Devnet holdings sit next to the paper portfolio. They are not what a paper sale would sell.
  const bare = desk.mode === 'live' ? book.data?.unpriced?.find((item) => item.mint === mint) : undefined
  return bare ? { tokens: bare.balanceTokens, usd: null } : null
}
