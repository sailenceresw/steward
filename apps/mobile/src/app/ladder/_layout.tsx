import { Stack } from 'expo-router/stack'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiBackButton } from '@/features/shell/ui/shell-ui-back-button'
import { ShellUiHeaderTitle } from '@/features/shell/ui/shell-ui-page-header'

export default function LadderLayout() {
  const { foregroundColor, navigationHeaderOptions, tintColor } = useTheme()
  return (
    <Stack screenOptions={{ gestureEnabled: true, ...navigationHeaderOptions }}>
      <Stack.Screen
        name="index"
        options={{
          headerLeft: () => <ShellUiBackButton tintColor={tintColor} />,
          headerTitle: () => (
            <ShellUiHeaderTitle foregroundColor={foregroundColor} icon="list-outline" tintColor={tintColor} title="Exit rank" />
          ),
          title: 'Exit rank',
        }}
      />
    </Stack>
  )
}
