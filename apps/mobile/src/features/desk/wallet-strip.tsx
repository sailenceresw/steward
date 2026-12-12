import Ionicons from '@expo/vector-icons/Ionicons'
import type { Address } from '@solana/kit'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { ClusterUiSelect } from '@/features/cluster/ui/cluster-ui-select'
import { DevnetSol } from '@/features/desk/devnet-sol'
import { shortMint } from '@/features/desk/format'
import { DeskButton } from '@/features/desk/ui'
import { useDesk } from '@/features/desk/use-desk'
import { useGetPrimarySkrDomain } from '@/features/wallet/data-access/use-get-primary-skr-domain'

/**
 * The connected wallet on one line: its .skr name or short address, the network, and whether sales are
 * paper. A tap opens the full address, the network picker and Disconnect.
 */
export function WalletStrip({ address }: { address: Address }) {
  const desk = useDesk()
  const [open, setOpen] = useState(false)
  const domain = useGetPrimarySkrDomain(address)
  const name = domain.data ? (domain.data.endsWith('.skr') ? domain.data : `${domain.data}.skr`) : shortMint(address)
  const network = desk.cluster === 'devnet' ? 'Devnet' : 'Mainnet'
  return (
    <View className="gap-3">
      <View className="rounded-2xl bg-[#131C2E]">
        <Pressable
          accessibilityHint="Shows the full address, the network and Disconnect"
          accessibilityLabel={`Wallet ${name}, ${network}`}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          className="min-h-14 flex-row items-center gap-3 px-4 py-3"
          onPress={() => setOpen((value) => !value)}
        >
          <View className="h-2.5 w-2.5 rounded-full bg-[#5B9BFF]" />
          <Text className="flex-1 text-base font-semibold text-[#EEF2FA]" numberOfLines={1}>
            {name}
          </Text>
          <Text className="text-sm text-[#8D9BB5]">
            {network} · {desk.mode === 'judge' ? 'paper' : 'live'}
          </Text>
          <Ionicons color="#8D9BB5" name={open ? 'chevron-up' : 'chevron-down'} size={18} />
        </Pressable>
        {open ? (
          <View className="gap-4 border-t border-[#2A3852] px-4 py-4">
            <View className="gap-1">
              <Text className="text-xs text-[#8D9BB5]">Address</Text>
              <Text selectable className="text-sm leading-5 text-[#EEF2FA]">
                {address}
              </Text>
              {domain.data === null ? <Text className="text-xs leading-5 text-[#8D9BB5]">A Seeker .skr name shows here when the wallet holds one.</Text> : null}
            </View>
            <View className="gap-2">
              <Text className="text-xs text-[#8D9BB5]">Network</Text>
              <ClusterUiSelect contentWidth={280} triggerClassName="rounded-xl px-3 py-2" />
            </View>
            <DeskButton label="Disconnect wallet" onPress={() => void desk.disconnect().catch(() => undefined)} tone="ghost" />
          </View>
        ) : null}
      </View>
      {desk.cluster === 'devnet' ? <DevnetSol address={address} always={open} /> : null}
    </View>
  )
}
