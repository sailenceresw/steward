import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { AppIdentity } from '@wallet-ui/react-native-kit'
import { MobileWalletProvider } from '@wallet-ui/react-native-kit'
import { HeroUINativeProvider } from 'heroui-native/provider'
import * as Notifications from 'expo-notifications'
import { useRouter } from 'expo-router'
import { View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { useEffect, useRef, type PropsWithChildren, type ReactNode } from 'react'

import { ClusterProvider, useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { createClusterProps } from '@/features/cluster/data-access/create-cluster-props'
import { ShellUiThemeStatusBar } from '@/features/shell/ui/shell-ui-theme-status-bar'
import '@/features/desk/background-watch'

const identity: AppIdentity = { name: 'Steward', uri: 'steward://steward' }
const queryClient = new QueryClient()
const clusterConfig = createClusterProps()

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <HeroUINativeProvider config={{ devInfo: { stylingPrinciples: false } }}>
        <QueryClientProvider client={queryClient}>
          <ClusterProvider store={clusterConfig.store}>
            <AppWalletProviders>
              <ExitNotificationLink />
              {children}
            </AppWalletProviders>
          </ClusterProvider>
        </QueryClientProvider>
      </HeroUINativeProvider>
    </GestureHandlerRootView>
  )
}

/** Tapping the notification, or its Sign exit action, opens that tranche and starts the wallet prompt. */
function ExitNotificationLink() {
  const router = useRouter()
  const seen = useRef(new Set<string>())

  useEffect(() => {
    function open(response: Notifications.NotificationResponse | null) {
      if (!response) return
      const key = response.notification.request.identifier
      if (seen.current.has(key)) return
      const data = response.notification.request.content.data as { autosign?: boolean; runId?: string; mint?: string; tokens?: number; trancheIndex?: number }
      seen.current.add(key)
      // Android keeps the last tap, so without this the next launch would open it again.
      Notifications.clearLastNotificationResponse()
      if (typeof data?.mint === 'string' && data.mint) {
        router.push({ pathname: '/sell/[mint]', params: { mint: data.mint, tokens: String(data.tokens ?? '') } }, { withAnchor: true })
        return
      }
      if (typeof data?.runId !== 'string' || !data.runId) return
      const tranche = typeof data.trancheIndex === 'number' ? { tranche: String(data.trancheIndex) } : {}
      // Portfolio goes behind the run, so there is a way back when the app was closed.
      router.push({ pathname: '/run/[id]', params: { autosign: data.autosign === false ? '0' : '1', id: data.runId, ...tranche } }, { withAnchor: true })
    }

    void Notifications.getLastNotificationResponseAsync().then(open)
    const subscription = Notifications.addNotificationResponseReceivedListener(open)
    return () => subscription.remove()
  }, [router])

  return null
}

function AppWalletProviders({ children }: PropsWithChildren) {
  const { cluster } = useAppCluster()

  return (
    <MobileWalletProvider cluster={cluster} identity={identity}>
      <View className="flex-1 bg-[#0B1120]">
        {children}
        <ShellUiThemeStatusBar />
      </View>
    </MobileWalletProvider>
  )
}
