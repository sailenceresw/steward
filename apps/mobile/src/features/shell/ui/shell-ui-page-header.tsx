import Ionicons from '@expo/vector-icons/Ionicons'
import type { ComponentProps, ReactNode } from 'react'
import { useRouter } from 'expo-router'
import { Pressable, Text, View } from 'react-native'

export function ShellUiPageHeader({
  description = null,
  icon = null,
  title,
}: {
  description?: ReactNode | string
  icon?: ReactNode
  title: string
}) {
  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-3">
        {icon}
        <Text className="flex-1 text-3xl font-semibold text-[#EEF2FA]">{title}</Text>
      </View>
      {typeof description === 'string' ? (
        <Text className="text-base leading-6 text-[#8D9BB5]">{description}</Text>
      ) : (
        description
      )}
    </View>
  )
}

export function ShellUiHeaderTitle({
  foregroundColor,
  icon,
  tintColor,
  title,
}: {
  foregroundColor: string
  icon: ComponentProps<typeof Ionicons>['name']
  tintColor: string
  title: string
}) {
  return (
    <View style={{ alignItems: 'center', flexDirection: 'row', gap: 8 }}>
      <Ionicons color={tintColor} name={icon} size={22} />
      <Text style={{ color: foregroundColor, fontSize: 20, fontWeight: '600' }}>{title}</Text>
    </View>
  )
}

/** The gear at the right of each tab's header. Settings is not a tab of its own. */
export function ShellUiSettingsButton({ tintColor }: { tintColor: string }) {
  const router = useRouter()
  return (
    <Pressable
      accessibilityLabel="Settings"
      accessibilityRole="button"
      hitSlop={12}
      onPress={() => router.push('/settings')}
      style={{ padding: 4 }}
    >
      <Ionicons color={tintColor} name="settings-outline" size={24} />
    </Pressable>
  )
}
