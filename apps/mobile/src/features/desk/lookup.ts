import { useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { resolveAddress } from '@/features/desk/api'
import { addressFromScan } from '@/features/desk/format'
import { useDesk } from '@/features/desk/use-desk'

/**
 * Public address of the wallet behind "Try sample wallet". Empty until the demo wallet is funded;
 * while it is empty the button is hidden. Never put a seed phrase or private key here.
 */
export const SAMPLE_WALLET = ''

/** Opens a wallet's read-only portfolio or a mint's token screen. The server decides which one it is. */
export function useOpenAddress(notAddress: string) {
  const desk = useDesk()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const open = useCallback(
    async (raw: string): Promise<boolean> => {
      const address = addressFromScan(raw)
      if (!address) {
        setError(notAddress)
        return false
      }
      setBusy(true)
      setError(null)
      try {
        const found = await resolveAddress(desk.apiUrl, address)
        if (found.kind === 'mint') router.push({ pathname: '/token/[mint]', params: { mint: found.address } })
        else router.push({ pathname: '/lookup/[address]', params: { address: found.address } })
        return true
      } catch (err) {
        setError(err instanceof Error ? err.message : 'That lookup did not finish. Try again.')
        return false
      } finally {
        setBusy(false)
      }
    },
    [desk.apiUrl, notAddress, router],
  )

  return { busy, error, open }
}
