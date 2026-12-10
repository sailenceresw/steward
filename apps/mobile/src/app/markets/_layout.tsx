import { Stack } from 'expo-router/stack'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiHeaderTitle, ShellUiSettingsButton } from '@/features/shell/ui/shell-ui-page-header'

export default function MarketsLayout() {
  const { foregroundColor, navigationHeaderOptions, tintColor } = useTheme()
  return (
    <Stack screenOptions={{ gestureEnabled: true, ...navigationHeaderOptions }}>
      <Stack.Screen
        name="index"
        options={{
          headerRight: () => <ShellUiSettingsButton tintColor={tintColor} />,
          headerTitle: () => (
            <ShellUiHeaderTitle
              foregroundColor={foregroundColor}
              icon="trending-up-outline"
              tintColor={tintColor}
              title="Markets"
            />
          ),
          title: 'Markets',
        }}
      />
      <Stack.Screen
        name="token/[mint]"
        options={{
          headerTitle: () => (
            <ShellUiHeaderTitle
              foregroundColor={foregroundColor}
              icon="pricetag-outline"
              tintColor={tintColor}
              title="Token"
            />
          ),
          title: 'Token',
        }}
      />
    </Stack>
  )
}
