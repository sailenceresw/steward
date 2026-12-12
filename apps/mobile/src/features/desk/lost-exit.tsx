import { useRouter } from 'expo-router'
import { useEffect } from 'react'
import { Text, View } from 'react-native'

import { readExit } from '@/features/desk/local-store'
import { cancelRunBuzzes } from '@/features/desk/notify'
import { DeskButton } from '@/features/desk/ui'

/**
 * Shown when the server no longer has an exit. The hosted API keeps exits in a file that resets when it
 * restarts. The phone remembers the token and the rule of each exit it armed, so it can plan it again.
 */
export function LostExit({ id }: { id: string }) {
  const router = useRouter()
  const exit = readExit(id)

  // Its buzzes would open this screen again.
  useEffect(() => {
    void cancelRunBuzzes(id).catch(() => undefined)
  }, [id])

  return (
    <View className="gap-4 rounded-2xl bg-[#131C2E] px-4 py-5">
      <Text className="text-xl font-bold text-[#EEF2FA]">{exit ? `The ${exit.symbol} exit is gone` : 'This exit is gone'}</Text>
      <Text className="text-base leading-6 text-[#8D9BB5]">
        The server restarted and no longer has it. No sale can happen without your signature, so nothing more was sold.
        Sales you already signed are in History. Its reminders on this phone are cancelled.
      </Text>
      {exit ? (
        <>
          <Text className="text-sm leading-5 text-[#EEF2FA]">Your rule: {exit.rule}</Text>
          <DeskButton
            label={`Plan the ${exit.symbol} exit again`}
            onPress={() => router.replace({ pathname: '/plan', params: { mint: exit.mint, rule: exit.rule, symbol: exit.symbol } })}
          />
        </>
      ) : null}
      <DeskButton label="Back to Portfolio" onPress={() => router.dismissTo('/')} tone={exit ? 'ghost' : undefined} />
    </View>
  )
}
