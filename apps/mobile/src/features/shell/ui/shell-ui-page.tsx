import { RefreshControl, ScrollView, Text, View } from 'react-native'
import type { PropsWithChildren } from 'react'
import { cn } from 'heroui-native/utils'
import { useApiWaking } from '@/features/desk/api'

type ShellUiPageProps = PropsWithChildren<{
  centered?: boolean
  contentClassName?: string
  contentContainerClassName?: string
  /** Pull to refresh. Leave out for a page that does not refresh. */
  onRefresh?: () => void
  refreshing?: boolean
}>

export function ShellUiPage({
  centered,
  contentClassName,
  contentContainerClassName,
  children,
  onRefresh,
  refreshing = false,
}: ShellUiPageProps) {
  const waking = useApiWaking()
  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-black"
      contentContainerStyle={{ flexGrow: 1 }}
      contentContainerClassName={cn(
        'gap-6 px-4 py-2',
        {
          'flex-grow justify-center ': centered,
        },
        contentContainerClassName,
      )}
      contentInsetAdjustmentBehavior="automatic"
      // With the keyboard up, a button tap should press the button. The default ("never")
      // spends the first tap closing the keyboard, so Scan, Plan and Sell needed two taps.
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? (
          <RefreshControl onRefresh={onRefresh} refreshing={refreshing} tintColor="#E8A54B" colors={['#E8A54B']} />
        ) : undefined
      }
    >
      <View className={cn('gap-6', contentClassName)}>
        {waking ? (
          <Text className="text-sm leading-5 text-[#1C1916] dark:text-[#F4EFE6]">Waking up the server…</Text>
        ) : null}
        {children}
      </View>
    </ScrollView>
  )
}
