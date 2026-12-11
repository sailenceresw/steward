import { Card } from 'heroui-native/card'
import type { ReactNode } from 'react'
import { Linking, Text, View } from 'react-native'

import { Attribution, DeskButton } from '@/features/desk/ui'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

/** The web page that explains the method in full. */
export const METHOD_URL = 'https://steward-sigma-lemon.vercel.app/about'

/** The eight checks, in the order the proxy runs them before each sale. */
const CHECKS: [string, string][] = [
  ['Kill switch', 'You have not stopped the run.'],
  ['Deadline', 'The deadline you set has not passed.'],
  ['Price check', "Jupiter's price for the sale is within 2% of CoinGecko's pool price."],
  ['Price floor', 'The price is above any floor in your rule.'],
  ['Impact limit', 'A fresh quote for this tranche costs less than your impact cap.'],
  ['Volume share', "The tranche is no bigger than your share of the last hour's trading, 10% unless you say otherwise."],
  ['LP pull alarm', 'Nobody has pulled more than 15% of the pool in the last hour.'],
  ['Holder alarm', 'The top holders are not cutting their share. If they are, the run pauses until you look.'],
]

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="gap-3 p-5">
      <Card.Title className="text-xl font-bold">{title}</Card.Title>
      {children}
    </Card>
  )
}

function Para({ children }: { children: ReactNode }) {
  return <Card.Description className="leading-relaxed">{children}</Card.Description>
}

export function HowItWorks() {
  return (
    <ShellUiPage contentContainerClassName="gap-4 pb-8">
      <View className="gap-1">
        <Text className="text-2xl font-bold text-[#EEF2FA]">Know when to get out.</Text>
        <Text className="text-base leading-6 text-[#8D9BB5]">Know what you can really sell. Then sell it safely.</Text>
      </View>
      <Section title="Where the numbers come from">
        <Para>
          Prices, pools, hourly candles, trades, holders and liquidity come from CoinGecko&apos;s on-chain API. Jupiter
          quotes what selling your size would bring today. Solana RPC reads your balances and any Token-2022 transfer tax.
        </Para>
        <Para>
          Long-press a figure to see which request it came from and when. The CoinGecko key stays on Steward&apos;s server,
          never in the app.
        </Para>
      </Section>
      <Section title="Exit cost">
        <Para>
          Wallet says is your balance at the pool price. Cash out is what one swap of the whole balance would bring, after
          price impact and transfer tax. The gap between them is the Exit cost.
        </Para>
      </Section>
      <Section title="The plan">
        <Para>
          Type a rule in plain words, such as &quot;sell all within 2 hours, never lose more than 2% to impact&quot;.
          Steward splits the sale into tranches sized to the pool. Each one stays under your impact cap and a share of the
          last hour&apos;s trading, and all of them fit before your deadline. If the pool cannot take the sale, Steward says
          so and plans nothing.
        </Para>
        <Para>Your phone buzzes when each tranche is due. Tap Sign exit on the notification to run the checks and sign.</Para>
      </Section>
      <Section title="Eight checks before every sale">
        <View className="gap-3">
          {CHECKS.map(([name, what], i) => (
            <View className="flex-row gap-3" key={name}>
              <Text className="w-5 text-base font-bold text-[#5B9BFF]">{i + 1}</Text>
              <View className="flex-1 gap-0.5">
                <Text className="text-base font-semibold text-[#EEF2FA]">{name}</Text>
                <Text className="text-sm leading-5 text-[#8D9BB5]">{what}</Text>
              </View>
            </View>
          ))}
        </View>
        <Para>
          A check that fails holds the tranche, and the run screen says why. A check with no data says &quot;could not
          check&quot;. The Desk log tab lists every check for every tranche.
        </Para>
      </Section>
      <Section title="You hold the keys">
        <Para>
          Steward never holds a key or a seed phrase. Every sale is a transaction your wallet asks you to sign through
          Mobile Wallet Adapter, so nothing sells without your signature. In judge mode on devnet the signature is a memo
          and the fill is on paper.
        </Para>
      </Section>
      <DeskButton label="Read the full method" onPress={() => void Linking.openURL(METHOD_URL)} tone="ghost" />
      <Attribution />
    </ShellUiPage>
  )
}
