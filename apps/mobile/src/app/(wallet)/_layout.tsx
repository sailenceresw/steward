import { Stack } from 'expo-router/stack'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiHeaderTitle, ShellUiSettingsButton } from '@/features/shell/ui/shell-ui-page-header'

/** A screen opened from a notification or a link has Portfolio behind it. */
export const unstable_settings = { initialRouteName: 'index' }

export default function WalletLayout() {
  const { foregroundColor, navigationHeaderOptions, tintColor } = useTheme()

  return (
    <Stack screenOptions={{ gestureEnabled: true, ...navigationHeaderOptions }}>
      <Stack.Screen
        name="index"
        options={{
          headerRight: () => <ShellUiSettingsButton tintColor={tintColor} />,
          headerTitle: () => (
            <ShellUiHeaderTitle foregroundColor={foregroundColor} icon="wallet-outline" tintColor={tintColor} title="Portfolio" />
          ),
          title: 'Portfolio',
        }}
      />
      <Stack.Screen
        name="token/[mint]"
        options={{
          headerTitle: () => (
            <ShellUiHeaderTitle foregroundColor={foregroundColor} icon="pricetag-outline" tintColor={tintColor} title="Token" />
          ),
          title: 'Token',
        }}
      />
      <Stack.Screen
        name="lookup/[address]"
        options={{
          headerTitle: () => (
            <ShellUiHeaderTitle foregroundColor={foregroundColor} icon="eye-outline" tintColor={tintColor} title="Wallet" />
          ),
          title: 'Wallet',
        }}
      />
      <Stack.Screen
        name="plan"
        options={{
          headerTitle: () => (
            <ShellUiHeaderTitle foregroundColor={foregroundColor} icon="create-outline" tintColor={tintColor} title="Plan" />
          ),
          title: 'Plan',
        }}
      />
      <Stack.Screen
        name="run/[id]"
        options={{
          headerTitle: () => (
            <ShellUiHeaderTitle foregroundColor={foregroundColor} icon="checkmark-circle-outline" tintColor={tintColor} title="Sign" />
          ),
          title: 'Sign',
        }}
      />
      <Stack.Screen name="activity" options={{ title: 'Activity' }} />
      <Stack.Screen
        name="sell/[mint]"
        options={{
          headerTitle: () => (
            <ShellUiHeaderTitle foregroundColor={foregroundColor} icon="swap-horizontal-outline" tintColor={tintColor} title="Sell" />
          ),
          title: 'Sell',
        }}
      />
      <Stack.Screen
        name="cleanup"
        options={{
          headerTitle: () => (
            <ShellUiHeaderTitle foregroundColor={foregroundColor} icon="trash-outline" tintColor={tintColor} title="Clean up" />
          ),
          title: 'Clean up',
        }}
      />
    </Stack>
  )
}
