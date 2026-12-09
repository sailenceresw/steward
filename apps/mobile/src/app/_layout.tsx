import '../global.css'

import Ionicons from '@expo/vector-icons/Ionicons'
import { Tabs } from 'expo-router/js-tabs'
import { AppProviders } from '@/features/core/data-access/app-providers'
import { useTheme } from '@/features/shell/data-access/use-theme'

export default function Layout() {
  return (
    <AppProviders>
      <AppTabs />
    </AppProviders>
  )
}

// Routes opened from buttons, not from the tab bar. Do not use `href: null` here:
// in expo-router 58 it marks the tab hidden, and a focused hidden tab is redirected
// to the first tab, so router.push("/scan") or ("/ladder") bounced straight back to Book.
const hiddenTab = { tabBarButton: () => null, tabBarItemStyle: { display: 'none' as const } }

function AppTabs() {
  const { backgroundColor, isDark, mutedColor, tintColor } = useTheme()

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor },
        tabBarActiveTintColor: tintColor,
        tabBarHideOnKeyboard: true,
        tabBarInactiveTintColor: mutedColor,
        tabBarStyle: {
          backgroundColor,
          borderTopColor: isDark ? '#2A2420' : '#E7E0D6',
        },
      }}
    >
      <Tabs.Screen
        name="(wallet)"
        options={{
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'book' : 'book-outline'} size={size} />
          ),
          title: 'Book',
        }}
      />
      <Tabs.Screen
        name="watch"
        options={{
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'eye' : 'eye-outline'} size={size} />
          ),
          title: 'Watch',
        }}
      />
      <Tabs.Screen name="ladder" options={hiddenTab} />
      <Tabs.Screen name="scan" options={hiddenTab} />
      <Tabs.Screen
        name="alerts"
        options={{
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'notifications' : 'notifications-outline'} size={size} />
          ),
          title: 'Alerts',
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'time' : 'time-outline'} size={size} />
          ),
          title: 'History',
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'settings' : 'settings-outline'} size={size} />
          ),
          title: 'Settings',
        }}
      />
      <Tabs.Screen name="tools" options={hiddenTab} />
    </Tabs>
  )
}
