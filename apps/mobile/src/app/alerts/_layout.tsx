import { Stack } from 'expo-router/stack'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiHeaderTitle, ShellUiSettingsButton } from '@/features/shell/ui/shell-ui-page-header'

export default function AlertsLayout() {
  const { foregroundColor, navigationHeaderOptions, tintColor } = useTheme()
  return (
    <Stack screenOptions={{ gestureEnabled: true, ...navigationHeaderOptions }}>
      <Stack.Screen
        name="index"
        options={{
          headerRight: () => <ShellUiSettingsButton tintColor={tintColor} />,
          headerTitle: () => (
            <ShellUiHeaderTitle foregroundColor={foregroundColor} icon="notifications-outline" tintColor={tintColor} title="Alerts" />
          ),
          title: 'Alerts',
        }}
      />
    </Stack>
  )
}
