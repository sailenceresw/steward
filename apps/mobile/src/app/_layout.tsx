import '../global.css'

import Ionicons from '@expo/vector-icons/Ionicons'
import { type ComponentProps, useState } from 'react'
import { Tabs } from 'expo-router/js-tabs'
import type { ColorValue } from 'react-native'
import { AppProviders } from '@/features/core/data-access/app-providers'
import { markWelcomeSeen, readWelcomeSeen } from '@/features/desk/local-store'
import { WelcomeScreen } from '@/features/desk/welcome-screen'
import { useTheme } from '@/features/shell/data-access/use-theme'

export default function Layout() {
  // The welcome covers the tabs on first launch only. Later launches go straight to Portfolio.
  const [welcome, setWelcome] = useState(() => !readWelcomeSeen())
  return (
    <AppProviders>
      <AppTabs />
      {welcome ? (
        <WelcomeScreen
          onDone={() => {
            markWelcomeSeen()
            setWelcome(false)
          }}
        />
      ) : null}
    </AppProviders>
  )
}

// Routes opened from buttons, not from the tab bar. Do not use `href: null` here:
// in expo-router 58 it marks the tab hidden, and a focused hidden tab is redirected
// to the first tab, so router.push("/scan") or ("/ladder") bounced straight back to Portfolio.
const hiddenTab = { tabBarButton: () => null, tabBarItemStyle: { display: 'none' as const } }

function tabIcon(on: ComponentProps<typeof Ionicons>['name'], off: ComponentProps<typeof Ionicons>['name']) {
  function TabIcon({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) {
    return <Ionicons color={color as string} name={focused ? on : off} size={size} />
  }
  return TabIcon
}

function AppTabs() {
  const { backgroundColor, borderColor, mutedColor, tintColor } = useTheme()

  return (
    <Tabs
      // Android back returns to the tab you came from, so the gear's Settings page goes back too.
      backBehavior="history"
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor },
        tabBarActiveTintColor: tintColor,
        tabBarHideOnKeyboard: true,
        tabBarInactiveTintColor: mutedColor,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        tabBarStyle: { backgroundColor, borderTopColor: borderColor },
      }}
    >
      <Tabs.Screen name="(wallet)" options={{ tabBarIcon: tabIcon('wallet', 'wallet-outline'), title: 'Portfolio' }} />
      <Tabs.Screen
        name="markets"
        options={{ tabBarIcon: tabIcon('trending-up', 'trending-up-outline'), title: 'Markets' }}
      />
      <Tabs.Screen name="watchlist" options={{ tabBarIcon: tabIcon('star', 'star-outline'), title: 'Watchlist' }} />
      <Tabs.Screen
        name="alerts"
        options={{ tabBarIcon: tabIcon('notifications', 'notifications-outline'), title: 'Alerts' }}
      />
      <Tabs.Screen name="history" options={{ tabBarIcon: tabIcon('time', 'time-outline'), title: 'History' }} />
      <Tabs.Screen name="ladder" options={hiddenTab} />
      <Tabs.Screen name="scan" options={hiddenTab} />
      <Tabs.Screen name="settings" options={hiddenTab} />
      <Tabs.Screen name="tools" options={hiddenTab} />
    </Tabs>
  )
}
