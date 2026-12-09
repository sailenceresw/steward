import { Stack } from 'expo-router/stack'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiHeaderTitle } from '@/features/shell/ui/shell-ui-page-header'

export default function WatchLayout() {
  const { foregroundColor, navigationHeaderOptions, tintColor } = useTheme()
  return (
    <Stack screenOptions={{ gestureEnabled: true, ...navigationHeaderOptions }}>
      <Stack.Screen
        name="index"
        options={{
          headerTitle: () => <ShellUiHeaderTitle foregroundColor={foregroundColor} icon="eye-outline" tintColor={tintColor} title="Watch" />,
          title: 'Watch',
        }}
      />
      <Stack.Screen
        name="token/[mint]"
        options={{
          headerTitle: () => <ShellUiHeaderTitle foregroundColor={foregroundColor} icon="pricetag-outline" tintColor={tintColor} title="Token" />,
          title: 'Token',
        }}
      />
    </Stack>
  )
}
