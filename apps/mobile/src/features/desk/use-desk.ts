import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useDeskPrefs } from '@/features/desk/prefs'

export function useDesk() {
  const prefs = useDeskPrefs()
  const wallet = useMobileWallet()
  const cluster = String(wallet.chain).includes('mainnet') ? 'mainnet' : 'devnet'
  const mode: 'judge' | 'live' = prefs.judge || cluster !== 'mainnet' ? 'judge' : 'live'
  return { ...prefs, ...wallet, cluster: cluster as 'devnet' | 'mainnet', mode }
}
