# Steward

**Know when to get out.**
Know what you can really sell. Then sell it safely.

Steward is the exit desk for Solana long-tail tokens. It shows your Exit cost, plans the exit in safe tranches, and buzzes your phone when each one is due to sign. For each token in a wallet it puts what the wallet says next to what one swap would really cash out, how many days a clean exit takes, and whether the biggest holders are already selling. Each tranche runs through eight checks, your wallet signs every sale, and every fill is scored against the market price in the same minute.

**The result in one paragraph.** We replayed the last week for 14 long-tail Solana tokens. Selling a $10,000 bag in one swap would have lost more than half of it in 6 of them: a median loss of 82%, and 100% at worst. (In two of those pools Jupiter would not quote the full size, so the backtest extrapolates from its largest quote and caps the loss at the whole bag: read it as "the pool could not take this sale".) In those six pools Steward's plan would not sell past its 2% impact cap, and the report said up front how many days a clean exit needed. We also ran Naive DCA: the same bag sold in equal hourly slices to the deadline, whatever the volume or impact. In the five pools where the plan sold the whole bag, the two landed close, from Naive DCA 2.0% ahead to Steward 0.3% ahead, because small slices pay less impact. Across all 14 tokens Steward came out ahead in 6, Naive DCA in 4, and 4 landed within 1%. All six of Steward's wins came from tokens its caps held back while the price ended higher, so they reflect that week's prices as much as the plan. Steward doesn't promise a better price. It stops you selling into a pool that can't take the size, and tells you so before you try. (Figures from `apps/web/data/results.json`, generated 6 December 2026; rerun with `pnpm results --same-tokens`.)

- **Native Seeker app:** `apps/mobile` (Expo, Mobile Wallet Adapter). This is the Seeker Mobile Apps track entry. Setup, CoinGecko use, and Solana Mobile use are in [docs/SEEKER.md](docs/SEEKER.md). The demo story is [docs/DEMO.md](docs/DEMO.md). The proxy is `apps/api`. It plans and checks each sale with `@steward/core`, as the website does. `packages/desk` keeps the ladder, rule parsing and UK CGT on the phone.

- **Live demo:** https://steward-sigma-lemon.vercel.app (paper mode)
- **Demo video:** <link coming>
- Built for the Long Tail hackathon (Coingecko x Superteam). The judged phone entry is the Seeker Mobile Apps track. Submission text: [docs/SUBMISSION.md](docs/SUBMISSION.md) · video script: [docs/VIDEO_SCRIPT.md](docs/VIDEO_SCRIPT.md) · speaking script: [docs/DEMO.md](docs/DEMO.md)

**Seeker APK:** [v0.1.3 arm64 release](https://github.com/sailenceresw/steward/releases/tag/v0.1.3) · [download app-release.apk](https://github.com/sailenceresw/steward/releases/download/v0.1.3/app-release.apk) (53 MB, arm64-v8a, debug-signed so a judge can install it). Devnet signs a memo per sale. Mainnet signs a Jupiter swap. The phone needs this API running, with `COINGECKO_API_KEY` set on the server.

**On the phone.** Five tabs: Portfolio, Markets, Watchlist, Alerts and History, with Settings behind the gear. The loop:

1. **Portfolio** shows Wallet says, Cash out and Exit cost for the whole wallet, and splits the Exit cost by cause: price impact, transfer tax, no route, and sales the guards would hold right now. Each row carries risk chips (mint authority, freeze authority, honeypot), and a row whose Exit cost is over 0.5% gets its own **Plan exit**. Long-press any figure to see the CoinGecko, Jupiter or Solana RPC request it came from.
2. **Plan exit** turns a sentence such as "sell all within 2 hours, never lose more than 2% to impact" into tranches sized to the pool.
3. The phone **buzzes** when a tranche is due. **Sign exit** on the notification opens that tranche, runs the eight checks, and asks the wallet to sign. Nothing sells without your signature.
4. The **run screen** shows the next sale, each fill against the market, a **Replay** of the run and a **Desk log** of every check. **Share** sends the plan as an image: the Exit cost of one swap next to the Exit cost of the plan.

**Seeker features.** Mobile Wallet Adapter for every connect and signature, so on a Seeker the wallet keeps its keys in Seed Vault and Steward never sees one. The Seeker Genesis Token perk: holders skip the shared daily CoinGecko budget after a signed check. The wallet's `.skr` name on Portfolio. Local notifications with a **Sign exit** action, on the minute when Android allows exact alarms. A camera QR scan for a wallet or a mint.

Tested on a Redmi Note 10 Pro, a standard Android phone. Seeker testing comes as soon as we have the device.

<p>
  <img src="docs/screenshots/seeker-portfolio.png" width="240" alt="Portfolio: Wallet says, Cash out and Exit cost for the wallet, split by cause" />
  <img src="docs/screenshots/seeker-portfolio-rows.png" width="240" alt="A Portfolio row with risk chips and its own Plan exit" />
  <img src="docs/screenshots/seeker-plan.png" width="240" alt="Plan: a sentence becomes two tranches" />
</p>
<p>
  <img src="docs/screenshots/seeker-run.png" width="240" alt="Run: the next sale, and Steward will buzz you then" />
  <img src="docs/screenshots/seeker-share.png" width="240" alt="Share: the Exit cost of one swap next to the plan" />
  <img src="docs/screenshots/seeker-desk-log.png" width="240" alt="Desk log: the rule, the mandate, the plan and each tranche" />
</p>
<p>
  <img src="docs/screenshots/seeker-notification.png" width="480" alt="The buzz: Bonk tranche 1 is due, with a Sign exit action" />
</p>

## Run the backend

The phone talks to `apps/api`. The hosted API is https://steward-api-avmj.onrender.com (`GET /health`). The CoinGecko key lives only as a Render secret. It is not in the repo, the APK, or the client. A [Render](https://render.com) blueprint is in [`render.yaml`](render.yaml): web service `steward-api`, Node, Frankfurt, free plan, health check `GET /health`.

```bash
npm ci --include=dev --prefix packages/desk
npm ci --prefix apps/api
npm start --prefix apps/api
```

The process listens on `0.0.0.0` and `PORT` (8787 locally, Render's port in production). Without a key, `GET /health` returns `{ "ok": true }` and the sample portfolio still loads. A historical price returns 503 and names `COINGECKO_API_KEY`. On Render the JSON store is `/tmp/steward-pocket.json`. A missing or unreadable file starts an empty store instead of crashing. Runs and alerts kept only in that file reset when the free instance restarts or sleeps.

The service is already deployed from `cursor/render-deploy-4914`. `COINGECKO_API_KEY` is set in the Render dashboard only. Do not commit it. A demo key also needs `COINGECKO_API_BASE=https://api.coingecko.com/api/v3` and `COINGECKO_KEY_HEADER=x-cg-demo-api-key` on that service. `JUPITER_API_KEY` and `EXPO_ACCESS_TOKEN` can stay empty. Release builds bake in `EXPO_PUBLIC_STEWARD_API_URL=https://steward-api-avmj.onrender.com`. Local dev leaves that unset and uses `http://10.0.2.2:8787`. The phone's Settings screen can still override the URL. A free Render instance sleeps; the app waits up to 70 seconds and shows **Waking up the server…**. A GitHub Action asks to ping `/health` every 10 minutes, but GitHub ran it only about every 12 hours between 8 and 10 Dec 2026, so it is a backup only. For judging week, point an external pinger such as UptimeRobot or cron-job.org at `https://steward-api-avmj.onrender.com/health` every 5 minutes, or move the service to a paid Render instance, which does not sleep.

## How CoinGecko API is used

Every CoinGecko call is made by `apps/api`. The key stays on the server. Responses are cached. A shared daily counter stops the proxy when `POCKET_DAILY_BUDGET` is spent. A wallet that has signed the Genesis check and holds a Seeker Genesis Token on mainnet skips that counter for 24 hours.

The figures on the Portfolio, ladder, token, plan, and signing screens are on-chain pool data. A mint with a price and no pool address is shown as a price only: the exit value stays blank, because a zero reserve is not a 100% Exit cost. A mint with no listed coin and no pool returns **No market data** and does not invent a number. HTTP 429 from CoinGecko is shown as "CoinGecko rate limit. Try again in a minute." The proxy gives up after 20 seconds if CoinGecko or an RPC does not answer. Attribution follows the [CoinGecko attribution guide](https://brand.coingecko.com/resources/attribution-guide) and the Long Tail Builder Kit:

- **On-chain data provided by** the official GeckoTerminal lockup, linking to `https://www.geckoterminal.com?utm_source=steward&utm_medium=referral`.
- **Data by Coingecko API**, with the official CoinGecko wordmark linking to `https://www.coingecko.com/en/api?utm_source=steward&utm_medium=referral`.

The logo files are the brand-kit originals. They are not redrawn.

| Endpoint | Used for |
| --- | --- |
| `/coins/list?include_platform=true` | Maps a Solana mint to a CoinGecko coin id. Cached for 24 hours. |
| `/onchain/simple/networks/solana/token_price/{mint}` | Price when there is no pool. Exit value stays blank. |
| `/onchain/networks/solana/tokens/{mint}/pools` | Pool price, liquidity, 1h and 24h volume. |
| `/onchain/networks/solana/tokens/{mint}/info` | Symbol, decimals, mint authority, freeze authority, honeypot flag. |
| `/onchain/networks/solana/pools/{pool}/ohlcv/hour` | Hourly volume, days to exit, which hours can take a tranche. |
| `/onchain/networks/solana/tokens/{mint}/top_holders` | Holder race. |
| `/onchain/networks/solana/pools/{pool}/trades/range` | Whether those holders bought or sold in the last day. |
| `/onchain/networks/solana/pools/{pool}/liquidity_events` | LP-pull guard. Net removal over 15% of depth blocks the tranche. |
| `/onchain/wallets/{address}/balances?networks=solana` | Mainnet Portfolio, when judge mode is off. |
| `/coins/{id}/history?date=` | Optional cost basis: the USD price on a date the user picks. Cached for a day. |
| `GET /v1/watch` | Up to 12 pins. Pool, price, and liquidity-event responses are cached for 15 minutes so a background check inside that window does not call CoinGecko again. The row includes the net percent of depth removed, which is what a liquidity alert explains. |

Jupiter Swap API v2 (`GET /swap/v2/order`) builds the mainnet transaction. The phone signs that transaction and sends it. The proxy does not call `/execute` and never holds a key.

## How Solana Mobile is used

- **Scaffold.** `npx solana-mobile@latest create` with the `expo-kit-wallet` template. Expo, React Native, `@wallet-ui/react-native-kit`, `@solana/kit`.
- **Connect.** `useMobileWallet().connect()`. The wallet sees the app as Steward. Solana Mobile lists Phantom and Solflare as Mobile Wallet Adapter wallets. MetaMask Mobile can do Solana through MetaMask Connect, and on a phone that path is mainnet-only. It is not an MWA wallet, so Steward does not add a separate MetaMask button. The MetaMask agent CLI does not drive this Android flow.
- **Sign and send.** Each tranche uses Mobile Wallet Adapter `sign_and_send_transactions`. Judge mode builds a Memo with the template's kit signer. Mainnet mode passes the Jupiter transaction to `signAndSendTransactions`.
- **Sign a message.** The Genesis perk asks the wallet to sign a one-time challenge. The proxy checks the signature, then reads Seeker Genesis Tokens on mainnet with `@solana-mobile/skr-genesis-token`. A devnet Fake Wallet does not hold one. The screen says so and keeps the shared budget.
- **.skr.** `@solana-mobile/skr-domain` resolves the wallet's primary Seeker name from mainnet and shows it on Portfolio.
- **Camera.** `expo-camera` reads a wallet or mint QR.
- **Notifications.** Arming an exit schedules a local notification with a **Sign exit** action. Tapping it opens that tranche and starts the wallet prompt. The proxy poll writes due and blocked alerts. The run screen leads with the next sale: its time, its size, and "Steward will buzz you then." Arming any exit asks for notification permission, and the card says so if notifications are off. Remote Expo push is optional.
- **Devnet airdrop.** The Portfolio tab can request 1 SOL so the Fake Wallet can pay the memo fee.
- **Sell ladder.** Each chunk uses the same sign-and-send path. Judge mode sends `Steward|judge|<symbol>|c<index>|<size>|paper`. Mainnet sends that chunk's Jupiter transaction. The user signs one chunk at a time.
- **Dust.** Burn and close are wallet transactions. A devnet-only helper creates a throwaway mint and a 1-raw-unit account so a judge can close it and see the rent return. Token-2022 accounts with extensions are not closed.
- **Notifications.** A price or liquidity alert opens `/sell/<mint>` with the size. It does not sign. The Android notification uses the `watch` channel so it can buzz. Android 13+ permission is requested when the alert is saved. If the user says no, the rule is still stored and the Alerts tab still shows the reason.

The longer notes, the demo script, and the rest of the screenshots stay in [docs/SEEKER.md](docs/SEEKER.md).

## Backtest: one swap, Steward, Naive DCA, hold

Four ways out of the same $10,000 bag over a 72-hour deadline, starting seven days ago: one swap at the start; the Steward plan (2% impact cap, at most 10% of each hour's volume); Naive DCA (equal hourly slices to the deadline, ignoring volume, LP pulls and impact); and holding. The note on each row says why Steward or Naive DCA came out ahead. Rows where Naive DCA wins are shown like the rest. The Results page shows the same rows with the provenance of every figure.

<!-- results-table:start (pnpm results:table writes this block) -->

| Token | Market cap | One swap | Steward plan | Naive DCA | Hold | Why Steward or Naive DCA came out ahead |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| ELIZAOS | $1M-$5M | 42.3% | 158.8% | 107.5% | 163.4% | Steward ahead by 47.7%: its caps held back 91.9% of the bag, and the end price $0.0002913 was above Naive DCA's average sale price $0.0001916. Naive DCA sold 60 of its 72 slices into hours where the slice was more than 10.0% of trading, which Steward's volume-share cap refuses; the backtest does not charge extra for that. |
| ZEUS | $1M-$5M | 90.7% | 101.6% | 97.6% | 121.3% | Steward ahead by 4.2%: its caps held back 18.1% of the bag, and the end price $0.00522 was above Naive DCA's average sale price $0.0042. Naive DCA sold 50 of its 72 slices into hours where the slice was more than 10.0% of trading, which Steward's volume-share cap refuses; the backtest does not charge extra for that. |
| MU | $1M-$5M | 100.0% | 103.4% | 105.5% | 109.9% | Naive DCA ahead by 2.0%: its small hourly slices paid 0 bps average impact against 1 bps for Steward's larger tranches. Naive DCA sold 2 of its 72 slices into hours where the slice was more than 10.0% of trading, which Steward's volume-share cap refuses; the backtest does not charge extra for that. |
| BILL | $5M-$20M | 0.0%* | 111.0% | 100.1% | 110.9% | Steward ahead by 10.9%: its caps held back 99.3% of the bag, and the end price $0.004377 was above Naive DCA's average sale price $0.003949. Naive DCA sold 72 of its 72 slices into hours where the slice was more than 10.0% of trading, which Steward's volume-share cap refuses; the backtest does not charge extra for that. |
| LAYER | $5M-$20M | 0.0%* | 91.8% | 90.0% | 91.8% | Steward ahead by 2.0%: its caps held back 100.0% of the bag, and the end price $0.04174 was above Naive DCA's average sale price $0.04093. Naive DCA sold 72 of its 72 slices into hours where the slice was more than 10.0% of trading, which Steward's volume-share cap refuses; the backtest does not charge extra for that. |
| SPCX | $5M-$20M | 100.0% | 100.1% | 101.6% | 101.8% | Naive DCA ahead by 1.5%: its small hourly slices paid 0 bps average impact against 3 bps for Steward's larger tranches. |
| C98 | $5M-$20M | 15.8% | 100.9% | 97.0% | 100.9% | Steward ahead by 4.1%: its caps held back 100.0% of the bag, and the end price $0.008677 was above Naive DCA's average sale price $0.008339. Naive DCA sold 72 of its 72 slices into hours where the slice was more than 10.0% of trading, which Steward's volume-share cap refuses; the backtest does not charge extra for that. |
| PNUT | $20M-$50M | 99.9% | 101.9% | 101.7% | 105.2% | Close: the two land within 0.22% of each other. Steward sold in 25 tranches at 3 bps average impact, Naive DCA at 1 bps. Naive DCA sold 6 of its 72 slices into hours where the slice was more than 10.0% of trading, which Steward's volume-share cap refuses; the backtest does not charge extra for that. |
| SANC | $20M-$50M | 98.3% | 115.2% | 114.9% | 122.9% | Close: the two land within 0.27% of each other. Steward sold in 14 tranches at 60 bps average impact, Naive DCA at 3 bps. Naive DCA sold 20 of its 72 slices into hours where the slice was more than 10.0% of trading, which Steward's volume-share cap refuses; the backtest does not charge extra for that. |
| BLESS | $20M-$50M | 20.0% | 122.6% | 103.9% | 122.8% | Steward ahead by 18.0%: its caps held back 98.8% of the bag, and the end price $0.01698 was above Naive DCA's average sale price $0.01436. Naive DCA sold 72 of its 72 slices into hours where the slice was more than 10.0% of trading, which Steward's volume-share cap refuses; the backtest does not charge extra for that. |
| BOME | $20M-$50M | 99.9% | 103.2% | 103.5% | 109.8% | Close: the two land within 0.20% of each other. Steward sold in 10 tranches at 2 bps average impact, Naive DCA at 0 bps. Naive DCA sold 3 of its 72 slices into hours where the slice was more than 10.0% of trading, which Steward's volume-share cap refuses; the backtest does not charge extra for that. |
| OTC | dead | 88.8% | 86.7% | 86.8% | 91.2% | Close: the two land within 0.12% of each other. Steward sold in 57 tranches at 29 bps average impact, Naive DCA at 16 bps. Naive DCA sold 43 of its 72 slices into hours where the slice was more than 10.0% of trading, which Steward's volume-share cap refuses; the backtest does not charge extra for that. |
| PANGEA | dead | 57.7% | 96.2% | 97.9% | 95.7% | Naive DCA ahead by 1.8%: Steward's caps left 71.3% of the bag unsold, valued at the end price $0.0001062, below Naive DCA's average sale price $0.0001086. Naive DCA sold 68 of its 72 slices into hours where the slice was more than 10.0% of trading, which Steward's volume-share cap refuses; the backtest does not charge extra for that. |
| CUDIS | dead | 32.4% | 86.7% | 93.4% | 86.6% | Naive DCA ahead by 7.2%: Steward's caps left 99.2% of the bag unsold, valued at the end price $0.0001007, below Naive DCA's average sale price $0.0001087. Naive DCA sold 71 of its 72 slices into hours where the slice was more than 10.0% of trading, which Steward's volume-share cap refuses; the backtest does not charge extra for that. |

Each figure is what the $10,000 bag was worth at the deadline as a share of its starting value: sale proceeds plus any unsold tokens at the last price. All figures are estimates from `apps/web/data/results.json` (generated 2026-12-06).

\* Jupiter would not quote the full size, so the one-swap figure is extrapolated from its largest quote and capped at a total loss.

<!-- results-table:end -->

How the backtest works: prices come from Coingecko hourly candles and pool trades; impact comes from today's Jupiter quote curve, scaled by past pool depth where Coingecko has liquidity events and assumed constant where it does not. The model charges Naive DCA nothing extra for a slice that is most of a quiet hour's trading, which flatters it in thin hours. The full method is on the Method page and in `packages/core/src/backtest.ts`.

**Every Solana token on CoinGecko.** `pnpm results:all` runs the same backtest on every Solana token CoinGecko lists that has trading volume and 7 days of price history, largest market cap first. It reads GET `/key` first and stops unless the plan is Analyst with enough calls left, stays under 300 CoinGecko calls a minute so the live API keeps headroom, stops cleanly at `--max-calls N` or Ctrl-C, and keeps each token's raw responses in `data/backtest-cache/<mint>.json` (git-ignored) so a stopped run continues without fetching anything twice. It writes `apps/web/data/results-all.json` and `apps/web/data/results-all.csv`, with every skip and its reason. The 14-token table above stays as worked examples.

## For judges: three minutes

### On the phone

1. Install the APK, connect a wallet with Mobile Wallet Adapter on devnet, and leave judge mode on. The welcome screen opens on "Know when to get out."
2. Portfolio: read Wallet says, Cash out and Exit cost, then tap a cause in the breakdown to see the tokens behind it.
3. Press **Plan exit**, keep the example rule, press **Read the rule**, then **Share** to see the receipt and **Arm this exit**.
4. When the phone buzzes, tap **Sign exit**. The checks run first; on devnet the wallet signs a memo and the fill is paper. Open the **Desk log** tab to see every check.
5. Settings has **How it works**, the backtest card, and the Seeker Genesis perk.

### On the web desk

1. Open the demo and press **Open a sample report**. It loads instantly from the event log.
2. Read the **exit ladder**: every token with its rank by Jupiter impact alone next to its Steward rank. A ▼ marks a token that is harder to sell than its quote says.
3. Press **Plan exit** on a token, type a rule in plain English and start a paper exit. Press **Run next sale now** and open the **Desk log**: the supervisor call, all eight checks and the fill, in order.
4. Open **Replay** on the run page. The run's event log plays stage by stage: rule, mandate, plan, eight checks, fill, score, receipt. Every step is one real event; press a stage to open its Desk log entry. The home page and the Method page play two recorded paper exits the same way.
5. On the run page, **Share as a Blink** gives a card that renders in any Blink client. On a live run the same card lets the run's wallet sign the next sale.
6. Open **Results**: the table above, row by row, with every figure traced to its source. Steward's edge is refusing to dump, not a better price.

Steward shows your Exit cost, plans the exit in safe tranches, and buzzes your phone when each one is due to sign. It guards every sale and records each one in an append-only log.

![Replay: a real paper exit of ZEC playing from its event log, stage by stage](docs/screenshots/replay.gif)

![Desk home: the order ticket, the replay of a recorded exit and the gap chart](docs/screenshots/home.png)

| Exit report | Plan builder |
| --- | --- |
| ![Exit report with the exit ladder: quote rank next to Steward rank](docs/screenshots/report.png) | ![Plan builder with sliders and a live plan summary](docs/screenshots/plan.png) |

![Run page with the schedule and the desk log of checks, supervisor calls and fills](docs/screenshots/run.png)

The desk opens dark. The sun button in the header switches to a light desk, and the choice is remembered in the browser.

## Safety: what the code enforces

- **Every figure is grounded.** Each number comes from an API response or is derived from one, and carries its endpoint, parameters and fetch time; hover any underlined figure to see them. Text written by the Claude agents (narration, analyst notes, supervisor reasons) may only refer to figures as `{{v:id}}` placeholders. `checkGrounding` rejects any digit outside a placeholder and any unknown id. A reply that fails is dropped, or replaced by the rule-based fallback.
- **Non-custodial signing.** The server never holds a key. In live mode Phantom signs every sale, or the run's own wallet signs it from a Blink. The server only builds the transaction, after all eight checks, and reads the fill back from chain.
- **Append-only event log.** Every report, plan, check, supervisor call and fill is an event. In Supabase the events table grants insert and select only, even to the service role, so nothing is edited or deleted. A run's state is rebuilt from its events, and the Replay tab plays them back.
- **MCP server.** `/api/mcp` lets Claude, Cursor or any MCP client read reports, preview plans and follow runs. Every tool is read-only or preview-only: it cannot start a run or move funds. See [Use Steward from your own agent (MCP)](#use-steward-from-your-own-agent-mcp).
- **Token-2022 rent reclaim.** The cleanup page closes empty token accounts for both token programs and returns the rent to the wallet. It reads the real lamports in each account, leaves Token-2022 accounts with withheld fees or confidential balances open, never touches an account that holds tokens, and simulates every transaction before Phantom signs. See [Wallet cleanup](#wallet-cleanup-reclaim-rent).

## Limits

- Solana only, Jupiter only, sell side only. The scheduler ticks every 5 minutes; a held-back sale or an armed trigger is checked about once an hour.
- Backtest figures are estimates. Depth history comes from liquidity events, which Coingecko does not track for every DEX; when they are missing the backtest says so and assumes constant depth.
- Paper fills assume the live quote would have filled in full. Live fills show the real difference.
- The LP pull alarm needs liquidity events or two pool snapshots about an hour apart. The first sale of a run on an untracked pool has neither, so the alarm shows "check unavailable" and does not block.
- The volume concentration check reads at most 10 pages (3,000) of trades. Pools with more than about 500 trades an hour skip it and say so; the volume share limit still applies.
- Schedule obfuscation hides sale times from people watching a run. It does not stop sandwich attacks; the slippage ceiling and small sales only limit them.
- The holder race follows the current top ten holders. A holder who already left the top ten before the window is not counted.

## What it does

1. **Exit report.** For every holding: marked value next to realisable value from live Jupiter quotes, days to exit at your impact limit, a holder race signal (did the top ten holders cut their share in the last seven days), security flags, any Token-2022 transfer tax (read from the mint, and taken off realisable value once unless Jupiter's quote already prices it in), and realised and unrealised PnL. Hover any underlined figure to see the endpoint and fetch time behind it.
2. **Exit plan.** Write a rule such as "get out of WIF within 3 days, never lose more than 2% to impact", or arm a trigger such as "sell within 6 hours if it drops below $1.20", "sell half when it doubles" or "trailing stop 20%". A take-profit ladder sells in steps on the way up. The intent agent turns it into a structured mandate, you confirm it, and the planner sizes each tranche as the smaller of the impact cap and a share of that hour's usual volume, placed in the pool's busiest hours before the deadline.
3. **Guarded execution and fill report.** Each tranche passes the guard chain (kill switch, deadline, Jupiter vs Coingecko price gap, price floor, fresh-quote impact, share of last hour's volume, LP pull alarm, holder alarm). The LP pull alarm holds a tranche when more than 15% of pool depth was removed in the last hour, net of adds. It reads Coingecko liquidity events, or, where Coingecko does not track them, compares two pool reserve snapshots about an hour apart (an estimate). With neither it shows "check unavailable" in amber and lets the other checks decide; see `docs/DATA_SOURCES.md`. The volume share check also looks at who is trading: when last hour volume is more than 3x the median hour of the last day while unique traders are under 1.2x their median, it says the volume looks concentrated in few wallets, with both ratios, and measures the tranche against the median hourly volume instead. A plan made at that moment caps every hour at the same figure. Without trader data the concentration check is skipped and says so, and the volume share limit still applies. Paper mode fills at the live Jupiter quote. Live mode asks Phantom to sign every tranche. Each fill is scored in basis points against the volume-weighted pool price in the same minute.
4. **Backtest.** Replays a plan on past pool data and compares selling all at once, the Steward plan and holding. Every output is labelled as an estimate and the method is shown next to the result.
5. **Results.** `pnpm results` backtests a sample of long-tail tokens (by market cap band, plus tokens that fell 70% in 30 days) at a $10,000 position and writes `apps/web/data/results.json`, which the Results page shows row by row. `--same-tokens` reruns the tokens already in that file instead of drawing a new sample. Each row compares four ways out: one swap, the Steward plan, Naive DCA (equal hourly slices to the deadline, whatever the volume or impact) and holding, with a note on why Steward beat Naive DCA or did not. When the plan does not finish, its total counts the unsold tokens at the last price, the same way holding is valued, so a thin pool shows up as "refused to dump" and not as a gain.
6. **Blinks.** Every run is a Solana Action (`/api/actions/run/<id>`, mapped from `/run/*` in `/actions.json`). The card shows progress. On a live run, the run's own wallet can sign the next tranche from any Blink client. The server builds the tranche with the same guards, refuses orders that would need a Jupiter co-signature, records the handout before returning it, and confirms the fill from chain through the action callback. If the callback never arrives, the next attempt scans the wallet's recent transactions for the sale before it builds anything new.
7. **Execution quality.** Scores a wallet's largest swaps of the last 30 days against the other trades in the same pool that minute, so you can see what slippage, fees and timing cost before trusting a new exit.
8. **Share cards.** A report or run link pasted into X, Telegram or Discord unfurls with its result: marked value against what the holdings would sell for and the widest gaps, or a run's status, trigger, share sold and proceeds. The images are drawn from the stored report or the run's event log, with Coingecko and Jupiter credited.
9. **Trade replay.** Every run replays stage by stage from its event log, one real event per step. See [Trade replay](#trade-replay).

## Quick start

Requirements: Node 20 or later and pnpm 9.

```bash
pnpm install
cp .env.example .env      # then put your Coingecko key in COINGECKO_API_KEY
pnpm dev                  # http://localhost:3000
```

Paper mode runs with `COINGECKO_API_KEY` alone. The four Claude agents switch on in one of three ways, checked in this order: an `ANTHROPIC_API_KEY` (direct to Anthropic), an `AI_GATEWAY_API_KEY` (through Vercel AI Gateway), or, on a Vercel deployment with neither, the project's own OIDC token through AI Gateway, which needs no key at all. AI Gateway gives each Vercel team $5 of free credit every 30 days, and the gateway route defaults to `anthropic/claude-sonnet-5` so that credit goes further. With none of these, the app uses a deterministic rule parser, rule supervisor and templates, so every screen still works. The status bar shows which route is live.

Paste any public Solana address on the home page (or connect Phantom) and build the exit report. With keyless Jupiter access (about one quote every three seconds) a report on six holdings takes a minute or two. A free Jupiter key in `JUPITER_API_KEY` makes it faster.

### Environment

<details>
<summary>Environment variables</summary>

| Variable | Needed for | Notes |
| --- | --- | --- |
| `COINGECKO_API_KEY` | everything | Analyst plan or higher (Pro API) |
| `ANTHROPIC_API_KEY` | Claude agents, direct | optional |
| `AI_GATEWAY_API_KEY` | Claude agents through Vercel AI Gateway | optional; on Vercel the project's OIDC token is used when no key is set |
| `STEWARD_GATEWAY_MODEL` | model through the gateway | `anthropic/claude-sonnet-5` |
| `STEWARD_AI_GATEWAY` | set to `off` to keep a Vercel deployment on the rule fallbacks | on |
| `STEWARD_MODEL` | Claude agents | defaults to `claude-opus-5-5`, one model for all four agents |
| `JUPITER_API_KEY` | faster quotes | optional; keyless works at 0.5 requests per second |
| `SOLANA_RPC_URL` | balances fallback, reading live fills | defaults to the public mainnet RPC |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | shared event log | optional; otherwise events go to `.data/events.jsonl`. Server side only |
| `CRON_SECRET` | scheduled tick endpoint | any long random string |
| `STEWARD_ENABLE_LIVE` | live mode | off unless set to `true` |
| `STEWARD_SCHEDULE_SECRET` | schedule obfuscation | any long random string; without it sales keep their planned hours and sizes |
| `STEWARD_ENABLE_ALLOWANCE` | allowance preview | off unless set to `true` |
| `STEWARD_ALLOWANCE_CLUSTER` | allowance preview | `devnet` by default; mainnet is refused unless this is exactly `mainnet-beta` |
| `STEWARD_ALLOWANCE_MAX_USD` | allowance preview | dollar cap on one allowance, default 100 |
| `STEWARD_EXECUTOR_KEY` | allowance preview | server only: the executor keypair (JSON array or base58). Never logged, never sent to the browser, never in the event log |
| `STEWARD_ALLOWANCE_RPC_URL` | allowance preview | devnet RPC, default `https://api.devnet.solana.com` |
| `STONKFUN_ENABLED` | StonkFun launch records | on by default, no key; `false` turns it off |

</details>

Never commit `.env`. Only `.env.example` with placeholders belongs in the repo.

### Commands

<details>
<summary>CLI commands</summary>

```bash
pnpm dev          # web app
pnpm test         # unit tests for the core, plus the agent evals with deterministic agents
pnpm evals        # agent evals; uses Claude when ANTHROPIC_API_KEY or AI_GATEWAY_API_KEY is set
pnpm kill-test    # day 2 go or pivot test on 20 tokens picked with megafilter
pnpm backtest --mint <mint> [--usd 5000 --days 7 --hours 72]
pnpm backtest --sample          # bands plus at least 10 collapsed tokens
pnpm results                    # the sample behind the Results page, written to apps/web/data/results.json
pnpm results --same-tokens      # the same, rerun on the tokens already in that file
pnpm results:table             # rewrite the README backtest table from that file
pnpm data-sources               # which Coingecko trade and liquidity sources the guards can use
pnpm launch-study               # how fast exits closed on new StonkFun launches, written to apps/web/data/launch-study.json
pnpm ticker [--every 300]       # local stand-in for the hourly cron
pnpm typecheck
pnpm build
pnpm smoke [url]  # smoke test of the built app, or of a deployment when given its URL
```

</details>

## Try a live exit with your own wallet

Paper mode is the default and needs no wallet. To see a real tranche land on chain:

1. **Use a separate wallet.** Create a fresh Phantom account and send it about $20 of one long-tail token plus about 0.05 SOL for fees. Its address shows on every report, run and Blink, so keep your main holdings out of it.
2. **Turn live mode on** for your deployment or local `.env`: `STEWARD_ENABLE_LIVE=true`. A `SOLANA_RPC_URL` from a paid provider makes reading fills back from chain more reliable than the public RPC.
3. **Build the report** for that wallet (connect Phantom or paste its address), press **Plan exit** on the token, choose **Live**, and keep the limits tight, for example "sell all within 2 hours, never lose more than 2% to impact".
4. **Sign each tranche in Phantom.** Steward reruns all eight checks, asks Jupiter for a fresh transaction and logs the signature before sending. Nothing is signed for you, and the server never holds a key.
5. **Check the fill.** The run page shows the fill scored against the pool's same-minute price, with a Solscan link for the transaction.

Never put a seed phrase or private key in `.env`, in a script or in an issue. Steward has no place for one.

## How the Coingecko API is used

All Coingecko calls go through one gateway (`packages/adapters/src/coingecko.ts`) that caches each response for a time set per endpoint (prices 60 seconds, holders 10 minutes, candles 15 minutes), stays under the plan's rate limit, retries with backoff on 429, and wraps every value it returns with its endpoint, parameters and fetch time.

| Endpoint | Used for |
| --- | --- |
| `/onchain/wallets/{address}/balances?networks=solana` | holdings list and marked value |
| `/onchain/wallets/{address}/pnl?networks=solana` | realised and unrealised PnL per token |
| `/onchain/networks/solana/wallets/{address}/transfers` | each top holder's net balance change over seven days, including moves to exchanges (holder race) |
| `/onchain/networks/solana/wallets/{address}/trades` | the execution-quality report; fallback for the holder race when transfers are unavailable |
| `/onchain/networks/solana/tokens/{address}/top_holders` | top holders for the holder race |
| `/onchain/networks/solana/tokens/{address}/holders_chart` | holder count history (analyst tool) |
| `/onchain/networks/solana/tokens/{address}/info` | mint and freeze authority, honeypot flag, verified status, and the creator wallet with its share of supply (creator-wallet trigger) |
| `/onchain/simple/networks/solana/token_price/{addresses}` | SOL price for the dollar value of reclaimable rent in wallet cleanup |
| `/onchain/networks/solana/tokens/{address}/pools` | where the token trades, pool price, 24 hour and 1 hour volume, liquidity |
| `/onchain/networks/solana/pools/{pool}/ohlcv/hour` | hourly volume profile for days to exit and scheduling; backtest prices |
| `/onchain/networks/solana/pools/{pool}/trades/range` | same-minute fill benchmark and the market price for past swaps; backtest prices per hour; unique traders per hour for the volume concentration check |
| `/onchain/networks/solana/pools/{pool}/liquidity_events` | pool depth history for the backtest; LP pull alarm (adds and removes in the last hour); analyst tool |
| `/coins/megafilter?asset_platform_id=solana` | picking kill-test and backtest tokens by market cap band |
| `/coins/list?include_platform=true` | mapping Coingecko ids to Solana mints |
| `/insights` | plain-language context for the analyst agent |

Coingecko owns timing: days to exit, the busiest hours to sell, the holder race and the fill benchmark. Jupiter is used only as the ground truth for price impact, because Coingecko pool reserves misread concentrated liquidity pools.

## StonkFun launch records

StonkFun is a Solana launchpad where every coin pairs with a quote asset of the creator's choice: SOL, a tokenised stock, or another coin. Many tokens are born and die there every day, which makes it a good place to watch exits close. For each holding Steward asks StonkFun's public API (`/api/public/v1/tokens/{mint}`, no key) whether StonkFun launched the token, and if so shows a chip with its stage (on the bonding curve, about to graduate, graduated), its quote pair and its launch tax. A token still on the bonding curve has no DEX pool yet, and Coingecko has no price for it, so it used to drop out as "no price". Now Steward takes StonkFun's curve price as the mark and asks Jupiter for a route to the curve. With a route, the token gets a full report entry: marked value, realisable value from Jupiter's quotes, transfer tax and holders, with a flag saying it is still on the curve and that there is no pool volume, so no days-to-exit estimate and no tranche plan. Without a route, it is listed as skipped with the reason and where it can still be sold (its StonkFun page).

StonkFun supplies only the launch record. Prices, volume, holders and timing still come from Coingecko, and price impact from Jupiter. Calls queue under StonkFun's 60 a minute limit and are cached for five minutes. Set `STONKFUN_ENABLED=false` to turn the lookups off.

**Launch cooldown.** A token that graduated from the StonkFun bonding curve less than 20 minutes ago trades in a pool whose price and depth are still settling. Scheduled sales on it are held back and logged as "Launch cooldown" until the pool has traded for 20 minutes. The wait does not use up a sale's retries. A fired stop-loss (a price stop or a trailing stop) overrides it and sells at once. The graduation time comes from StonkFun's launch record.

### How fast exits close on new launches

`pnpm launch-study` takes the StonkFun launches of the last 30 days that graduated to a pool, spreads a sample of up to 60 across the month, and follows each through its main pool's hourly candles on Coingecko. For every hour it asks whether a $1,000 position could be sold within 24 hours at 10% of the pool's volume. The exit "closes" at the last hour the answer was yes. It writes `apps/web/data/launch-study.json`, which the Results page shows: how many closed within a day and a week, how many never opened, the median time open and the median fall from peak. The core function (`exitWindow` in `packages/core/src/launch-study.ts`) is pure and tested. All flags are optional: `--days`, `--max`, `--usd`, `--share`, `--window`.

## Trade replay

Every run page has a **Replay** tab that plays the run's event log as the stages of an exit:

| Stage | Event | What it shows |
| --- | --- | --- |
| Rule | `mandate_confirmed` | the rule as typed |
| Mandate | `mandate_confirmed`, `tick` | token, share, deadline, impact cap, volume share, floor, trigger, mode; the wait for a trigger |
| Plan | `plan_created`, `proposal` | the sales and their hours; the plan rebuilt when a trigger fires; supervisor calls |
| 8 checks | `guard_blocked`, `tranche_sent` | one light per check: green passed, red stopped the sale with its reason, amber could not run, dark not reached |
| Fill | `fill_recorded`, `tranche_sent` | the fill on Jupiter, paper or live; a live sale waiting for its signature |
| Score | `fill_recorded` | the fill's score in bps against the same-minute pool VWAP |
| Receipt | `run_finished` | tokens sold and dollars received, with the Solana Explorer link on live runs |

`replaySteps()` in `packages/core/src/replay.ts` reads the run's events into these steps; every figure on a step is read from its event, and a sale held by the same check tick after tick shows once with a count. Each stage is a button: it jumps to that stage's latest step, and on the run page opens the matching Desk log entry. Play, pause, step, speed (1x, 2x, 4x), a scrubber and the full step list; reduced motion turns autoplay off. `/run/<id>?tab=replay` opens the tab directly.

The home page and the Method page play two real paper exits recorded on 5 December 2026 with live Coingecko and Jupiter data, kept as their unchanged event logs in `apps/web/data/sample-runs/`: a full ZEC exit, and an AAVE exit held back by the volume-share check.

## Whole-wallet exit

A wallet with five bad positions should not need five trips through the plan page. On an exit report, **Exit the whole wallet** plans every chosen token with one deadline and one set of limits:

- **Order.** Tokens whose top holders are selling, or with an active mint authority, freeze authority or honeypot flag, are urgent: they go first and get half the deadline (at least six hours). The rest follow, slowest exits first, because a token that needs days of volume has to start selling now to finish in time.
- **Budget.** Each token sells only into its own pool, so its volume budget is that pool's hourly volume at your share limit. The preview shows sales, coverage by the deadline and expected proceeds per token and in total, and names any token that cannot be planned and why.
- **Running it.** Starting creates one paper run per token, sharing a group id and one owner token. The wallet exit page shows combined progress in exit order and runs due sales, or the next sale, on every token at once. Each sale still passes all eight checks for its own token.

## Wallet cleanup: reclaim rent

Every token account holds a SOL deposit for rent. After an exit sells a token to zero, the account stays open and the deposit stays locked. **Reclaim rent** on the report opens `/cleanup/<wallet>`:

- **What it reads.** Every token account the wallet owns, for both token programs, with the lamports each one actually holds (`getTokenAccountsByOwner`). The amount is not assumed: deposits differ between classic and Token-2022 accounts. The dollar figure uses the Coingecko onchain SOL price.
- **What it closes.** Accounts with no tokens, owned by the wallet, with no other close authority, which is what the token programs' `CloseAccount` checks. Token-2022 accounts that still hold withheld transfer fees or confidential balances are listed with the reason and left open. Accounts that hold tokens are never touched; Steward does not burn anything.
- **How.** The server builds the close transactions, twenty accounts each, rent back to the wallet, and simulates each on the current chain before handing it out. Phantom signs. The relay route accepts only transactions whose every instruction is a token-program `CloseAccount` paying the signing wallet.
- **As a Blink.** The cleanup page link is a Solana Action: a Blink client shows the amount and builds the first close transaction for that wallet to sign.

Checked on mainnet against one wallet: 14 closable empty accounts holding 0.02166 SOL; the built transaction was 746 bytes and passed simulation using 12,687 compute units.

## Execution-quality report

Before trusting a new exit, a trader should know what their last ones cost. **What past swaps cost** (from any exit report, the home page, or `/execution/<wallet>`) scores a wallet's swaps over the last 30 days against the market:

- **Swaps.** Coingecko's wallet trades endpoint, without trades it flags as anomalous and without the last three minutes, which may not be fully indexed. Each trade that buys or sells a token other than SOL or a stablecoin becomes one swap; a multi-hop route shows one row per pool. The 50 largest by USD value are checked, since that is where the dollars leak. Up to 1,500 trades are read; a wallet that trades more than that in 30 days (a bot or market maker) gets a report over the window its latest trades cover, and the page says so.
- **Market price.** The volume-weighted price of every other wallet's trades in the same pool from two minutes before to one minute after the swap, from the pool trades endpoint, widened to fifteen minutes when that is empty. A swap with no other trades nearby is listed as unpriced and left out of the totals, never guessed.
- **Cost.** A sell under that price or a buy over it is a cost, in bps and in dollars. The page shows the total, the median swap, the most expensive one with its Solscan link, a bar per swap, and the tokens that leaked the most. Every figure carries its source.

The same report is the `execution_report` tool on the MCP server. It is the same benchmark Steward uses for its own fills, so a wallet's history and a Steward exit can be compared like for like.

## Triggers: stop-loss, take-profit, trailing stop

Most holders do not want to sell today. They want to sell carefully if things turn, or take some profit on the way up. A mandate can carry a trigger, and the run then waits, armed, selling nothing:

- **Conditions.** A stop-loss level, a take-profit level, a trailing stop, the holder alarm, the creator wallet selling, or any mix. Any one of them starts the exit, so a take-profit and a stop-loss on one run cancel each other. Write it as a rule ("sell all my BONK within 6 hours if it drops below $0.00002", "sell half when it doubles", "exit WIF if it drops below $1 or rises above $2", "trailing stop 20%", "exit POPCAT if the whales start selling, watch it for 7 days") or set it in the plan form. A take-profit written as a multiple ("2x", "doubles") becomes a price in code from the report's price, not in the agent.
- **Two sources.** A price level fires only when both the Coingecko pool price and a fresh Jupiter quote are past it, so a stale chart or one odd quote cannot start a sale. A source that cannot be read never fires it.
- **Creator wallet.** Coingecko's token info names the creator wallet (`developer_address`) and its share of supply, and the report keeps both. The creator trigger reads that wallet's DEX trades since the run was armed from Coingecko wallet trades and fires once its sells of the token pass $100, naming the wallet, the amount and the latest transaction. "If the dev sells" and "when the creator dumps" set it; whales, top holders and insiders stay on the holder alarm. If Coingecko names no creator, the option is off. It does not see a creator who moves tokens to another wallet before selling.
- **Trailing high.** A trailing stop measures from the highest of the price when the run was armed, every hourly check, and the closes of Coingecko hourly candles since arming. Closes, not wicks, so one spike does not drag the stop up, and a missed tick does not lose the peak. Each check records the high it used.
- **Take-profit ladder.** The plan page can arm several rungs at once, such as 25% at 1.5x, 25% at 2x and 25% at 3x, with an optional stop on every rung. Each rung is its own armed paper run in one group (`/exit/<groupId>`), sells its own share of the position from the report, and passes the usual eight checks when it fires. Rungs must sit above the current price, go up in order and sell at most the whole position. `POST /api/ladder` does the same from code.
- **Every hour.** The hourly tick checks the trigger and writes what it saw, so the run page and the desk log show the last check with both prices and the holder change.
- **When it fires.** The exit is planned again from that hour at the current pool price, the deadline counts from then, and the reason is recorded with the new plan. The first due sale goes straight through the usual eight checks. A holder trigger acknowledges the holder alarm, because selling into it is what was asked for.
- **When it does not.** If the watch window (up to 30 days) ends first, the run finishes without selling. Telegram followers get a message either way.

## Telegram alerts and wallet watch

A desk that only works while the page is open is not much of a desk, and live mode needs a signature for every tranche. With a Telegram bot configured:

- **Run alerts.** The Telegram alerts button on a run subscribes a chat to it: every fill with its market score, every sale held back by a check, a live sale waiting for a signature (with the app link and the Blink), and the finish.
- **Wallet watch.** Watch on Telegram on an exit report subscribes a chat to the wallet. Every hour the scheduled job rechecks the top holders of each token in the wallet's latest report and sends one alert per token per day when they cut their share past the alarm line. Runs from that wallet report to the chat too.
- **Weekly exit brief.** Once a week each watching chat gets a short brief built from a fresh exit report with the same limits as the last one: what the wallet is worth on paper, what selling everything today would bring and what share that was last week, then only the tokens that got harder to sell (top holders started selling, selling at once got at least 5 points costlier or loses a quarter or more, a clean exit got 50% slower or disappeared), plus tokens new or no longer held. `/brief` shows the brief now from the two latest stored reports, with no API calls. The comparison is a pure function (`packages/core/src/brief.ts`), so the same two reports always give the same brief.
- `/status` lists what a chat follows; `/stop` unsubscribes from everything.

Subscriptions, unsubscriptions, sent watch alerts and sent briefs are events in the same append-only log (migrations `0004_alert_events.sql` and `0006_weekly_brief_events.sql` add the types). The hourly tick builds at most one fresh report for briefs per run, so a busy week of watchers can't blow through the tick's time limit. Alert failures never stop a run. The bot token never reaches a log: URLs in HTTP errors are redacted.

Setup: create a bot with @BotFather, set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (any long random string) and `TELEGRAM_BOT_USERNAME`, apply migrations 0004 and 0006, then run `pnpm telegram:setup https://your-deployment` to register the webhook.

## Use Steward from your own agent (MCP)

The desk is also a remote MCP server at `/api/mcp` (Streamable HTTP, stateless, JSON responses). Claude, Cursor or any MCP client can build and read exit reports, preview a plan from a plain-English rule, follow a run and read the backtest results. Every figure comes back with its source endpoint and fetch time so the calling agent can cite it. All tools are read-only or preview-only: the public endpoint cannot start a run or move funds.

```bash
# Claude Code
claude mcp add --transport http steward https://steward-sigma-lemon.vercel.app/api/mcp
```

In Claude Desktop or claude.ai, add a custom connector with the same URL. In Cursor, add `{"mcpServers": {"steward": {"url": "https://steward-sigma-lemon.vercel.app/api/mcp"}}}` to `mcp.json`.

| Tool | What it does |
| --- | --- |
| `build_exit_report` | full exit report for a wallet (one to two minutes) |
| `get_exit_report` | a stored report by scan id |
| `list_recent` | recent reports and runs |
| `preview_exit_plan` | rule to mandate to tranche schedule for one token, nothing started |
| `preview_wallet_exit` | exit order, deadlines, sales and expected proceeds across a whole wallet, nothing started |
| `run_status` | tranches, fills with their market score, held-back sales, supervisor calls |
| `execution_report` | a wallet's swaps over 30 days scored against the same pool that minute |
| `weekly_brief` | what changed between a wallet's two latest exit reports, from stored data only |
| `backtest_results` | the sample behind the Results page |

## How Solana is used

- Phantom through the Solana wallet adapter, to read the address and to sign each live tranche.
- Jupiter Swap API V2: `/order` quotes at several sizes give the real impact curve; in live mode `/order` with the wallet as taker returns the transaction that Phantom signs, and `/execute` lands it.
- Solana RPC: `getAccountInfo` reads each mint's Token-2022 transfer fee (with `getEpochInfo` for scheduled fee changes), `getTransaction` reads the confirmed fill back from chain (token and USDC balance changes for the wallet), `getSignaturesForAddress` finds a Blink sale whose callback never arrived, and `getTokenAccountsByOwner` (jsonParsed) reads every token account, both for the balance fallback and for wallet cleanup. Cleanup also uses `getLatestBlockhash`, `simulateTransaction`, `sendTransaction` and `getSignatureStatuses`.
- Token program `CloseAccount` (instruction 9, classic Token and Token-2022): wallet cleanup closes empty token accounts and returns their rent to the wallet. Steward builds the instructions itself, simulates each transaction, and Phantom signs it.
- Solana Actions and Blinks: each run is an action. A live tranche is a transaction the wallet signs and sends itself, followed by an action-chaining callback that records the fill. Each wallet's cleanup page is an action too.
- No custom program. The server never holds a private key.

## Architecture

Ports and adapters. A pure core in the middle does every calculation; outside services sit behind adapters.

```
apps/web            Next.js app and API routes
packages/agents     intent, analyst, supervisor and narrator agents (Claude, structured output)
packages/engine     application services: report, plan, tranche runner, backtest, kill test
packages/core       pure functions, no I/O, no clock reads: impact curve, days to exit, holder race,
                    planner, guard chain, fill benchmark, backtest, event reducer, grounding check
packages/adapters   Coingecko gateway, Jupiter, Solana RPC, event store (file or Supabase)
packages/evals      44 rule sentences, 20 replayed exits, grounding checks
```

Patterns: gateway with cache-aside for Coingecko, a provenance envelope on every outside value, the specification pattern for mandate rules, a chain of responsibility for the guards, a saga for the tranche runner (each step can retry, pause or abort), and event sourcing (an append-only events table; run state is rebuilt from events).

### The agents

| Agent | Job | Check that follows |
| --- | --- | --- |
| Intent | plain-English rule to a mandate, or one clarifying question | Zod schema, then you confirm the rule on screen |
| Analyst | reads one holding's figures, may pull top-holder trades, liquidity events or Coin Insights | every cited value id must exist in that holding's evidence set |
| Supervisor | each tick proposes continue, slow, speed up, pause or abort | tighten-only rule, then the guard chain |
| Narrator | writes the exit report and fill report text | grounding check: no digit outside a `{{v:id}}` placeholder |

No agent types a number a user sees. Text carries placeholders, a check rejects any digit outside one, and the figures are filled from the stored values. If a model's output fails its check, it is logged and the deterministic fallback is used.

## Event log and scheduling

Without Supabase, events are appended to `.data/events.jsonl`. To use Supabase, run `supabase/migrations/0001_events.sql`, `0003_positions_and_access.sql` and `0005_rate_limits.sql`, then set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. The table grants nothing to the anon and authenticated roles, and even the service role can only insert and select, so the log stays append-only. Optionally run `0002_hourly_tick.sql`, then `0008_tick_every_5_minutes.sql`, after filling in your app URL and `CRON_SECRET`, so Supabase cron calls `/api/cron/tick` every 5 minutes. A sale runs on the first tick after its time. Held-back sales and armed triggers are checked again about an hour after the last check, and wallet watch and weekly briefs run on the first tick of each hour. Locally, `pnpm ticker` does the same job.

Every event in a run has a position, and the store refuses a second event at a position that is already taken. A tick, a control or a live submission that read the run before someone else wrote to it is refused instead of acting on old state, so the scheduled cron, the per-minute toggle and a manual "run now" can never fill the same tranche twice. A repeated fill record for the same tranche or signature is ignored when the run is rebuilt.

In live mode, pressing "Sign and send" first reruns the guards and asks Jupiter for a new transaction, because a transaction prepared by a scheduled tick may have expired by the time you sign. The signature is logged before the transaction is sent. If sending times out, Steward checks the chain before it builds another transaction for that tranche, and it will not build one or let you skip the tranche until two minutes have passed, so one tranche cannot be sold twice.

On Vercel without Supabase the file log lives in `/tmp` and does not persist between invocations, so use Supabase for any deployed demo.

## Access on a public deploy

Anyone can open a report or watch a run by its link. Only the browser that created a run can act on it: creating a run returns a random token that the browser keeps in local storage, the server stores only its SHA-256 hash with the run, and the tick, control, prepare and live routes refuse requests without it. The scheduled cron uses `CRON_SECRET` instead. Upcoming sale times are exact only for that browser; everyone else sees the planned hour (see Schedule obfuscation below).

Routes that spend the Coingecko, Jupiter or Anthropic quota (report, backtest, execution report, intent, narrate, analyze, wallet exit, run creation, heavy MCP tools) have two limits: one per IP address, and a daily budget per route shared by every caller (`DAILY_BUDGET` in `packages/adapters/src/ratelimit.ts`). The daily budget keeps a busy day on the public demo from using up the Coingecko plan. When it runs out, that route answers 429 with a plain message, and stored reports, runs and results keep working.

With Supabase set, the counts live in the database: apply `supabase/migrations/0005_rate_limits.sql` and every server instance shares one count. The SQL function locks the key, drops old hits, counts and records in one transaction, so two instances can't both let the last request through. Without Supabase, or if the database can't be reached, each instance counts in memory and logs that once.

## Schedule obfuscation and sandwich protection

These are two different problems, and Steward treats them separately.

**Copy traders.** A plan sells on the hour, so anyone watching a run could guess when the next sale lands and trade ahead of it. When a run starts, each sale moves 7 to 12 minutes earlier or later and its size varies by up to 10%. The sizes are then rescaled so they still add up to the planned total. No sale goes over the impact cap or the volume share ceiling for its old or new hour, and every time stays between now and the deadline. The offsets come from HMAC-SHA256 keyed with `STEWARD_SCHEDULE_SECRET` over the run id and sale number (`packages/engine/src/schedule.ts`, applied by `obfuscateSchedule` in `packages/core/src/schedule.ts`). They cannot be worked out from the run id. The run page, the run API, the Blink card and the MCP tool show an upcoming sale as its planned hour and a window ("within the next hour"). Only the browser that owns the run gets the exact times and sizes; everyone else sees each upcoming sale as an even share of what is left. Without the secret, obfuscation is off and the run page says so.

The scheduler ticks every 5 minutes (migration `0008`), so a sale runs within 5 minutes of its moved time. A sale is only moved later when its new time is still more than 65 minutes before the deadline, so the last sale can never land after the last tick. If the caps cannot hold the varied sizes, the plan is kept as it was, times and sizes.

**Sandwiches.** Obfuscation does not stop sandwich attacks. A sandwich reacts to a transaction once it is sent, whatever time it is sent. What limits the damage:

- **The fresh-quote impact guard.** Every sale is quoted again at its real size just before it goes out, and is held back if the impact is over your limit.
- **A slippage ceiling.** The slippage asked of Jupiter is the fresh quote's own estimate. Above 1% (`SLIPPAGE_CEILING_BPS`) the sale is held back and logged as "Slippage ceiling". Paper mode applies the same rule. If Jupiter returns a live transaction built with more than 1%, it is not handed to the wallet.
- **Small sales.** The impact cap and the volume share limit keep each sale small next to the pool, so there is little to take from any single one.

None of this makes a sale immune. A sale can still lose up to the slippage it allows.

## Coming next (devnet preview)

**Scoped allowance.** Not a core feature yet, and off unless `STEWARD_ENABLE_ALLOWANCE=true`. It runs on devnet unless `STEWARD_ALLOWANCE_CLUSTER` is exactly `mainnet-beta`, and the run page marks it "Preview" either way. What it does today (`packages/core/src/allowance.ts`, `packages/engine/src/allowance.ts`):

- On a paper run, your wallet signs one `approveChecked` for the run's mint, the exact amount left to sell and the mint's decimals, with the Steward executor as delegate. Token-2022 mints get the Token-2022 program id. The server checks the signed transaction is exactly that instruction before sending it, and records the allowance only once the chain shows it. On devnet you can give a test mint with the same decimals, since mainnet mints do not exist there.
- The allowance is refused above `STEWARD_ALLOWANCE_MAX_USD` (default $100), valued at the higher of today's price (a fresh Jupiter quote, else the Coingecko pool price) and the plan price.
- Each sale still passes every guard. The executor then reads the token account on chain, refuses a sale above the remaining allowance or the delegated amount, and simulates a delegated `transferChecked` signed with `STEWARD_EXECUTOR_KEY` whose output is your own token account. Nothing is sent with the executor key: the sale is recorded as a paper fill, priced from the live Jupiter quote. A real delegated swap is the part still to come.
- When the run finishes, aborts, hits its deadline or the kill switch fires, the executor stops for good and the run shows "Press Revoke to remove the allowance". Only your wallet can revoke, from the Revoke button on the run page. A run resumed after the kill switch goes on as a plain paper run without the executor. A token account that was closed counts as revoked.
- Events: `delegation_approved`, `delegation_used` (with the amount left), `delegation_revoked`, `delegation_revoke_needed`. A Supabase store needs migration `0007_allowance_events.sql` first.

## Devnet test evidence

The app's own transaction code (`sign-tranche.ts`, `cleanup-tx.ts`) was run on **devnet** with a throwaway keypair in place of Mobile Wallet Adapter. See [`scripts/devnet-harness`](scripts/devnet-harness). Every transaction below finalized. Devnet only; no mainnet funds were touched.

| What | Transaction | SOL change |
| --- | --- | --- |
| Sign the labelled memo (`signTranche`, same code path as the Sell screen) | [2k3TBU8Y…](https://explorer.solana.com/tx/2k3TBU8Yjih2ZJhcNMcXD4PmkYjPoJwgVnLz9LKki3nmpQo4tZowZcWfA8MPqPx2Cgm8QRYzTFLFxSGGBWyoYAyc?cluster=devnet) | -0.000005 SOL (fee) |
| Judge flow end to end: proxy `/v1/runs`, `/check` returns the memo, the wallet signs it, `/record` marks tranche 0 signed | [4F9hUtsW…](https://explorer.solana.com/tx/4F9hUtsWBfinRe6YrJQ9hwvE9WyFv2QsSsuEhw5xnLZjXcC8JwRUk6mg1MbywmCJwyWYhBWGrWwFwgwgYfbLj8TZ?cluster=devnet) | -0.000005 SOL (fee) |
| Create demo dust account #1 (`createDemoDust`: new mint + account holding 1 raw unit) | [5RGSy7jU…](https://explorer.solana.com/tx/5RGSy7jUJvQ1nAbU2AhR4BREY21j2V4pNcxZV3T1FjbbDJFie3F2ACwpJFVME1o4ZBmEZBevVAArRUnUXmJgGFH8?cluster=devnet) | -0.001305225 SOL (0.00054075 mint rent + 0.000754475 account rent + 0.00001 fees) |
| Create demo dust account #2 | [TmiHuSFA…](https://explorer.solana.com/tx/TmiHuSFAv7af1i1RViEktjyT5U7Y9b61ei6bTWtySdZU9KJjF8cx2SFmvVQKkJm9FMY4whMZ1Yg9MaxAnHqvGDs?cluster=devnet) | -0.001305225 SOL |
| Burn and close both dust accounts in one transaction (`closeDust`) | [5fRdKPLk…](https://explorer.solana.com/tx/5fRdKPLkw95N7BVWFaEPRnqdYNMdxTa3152yF9ah2TP89PwcGGht4knKcUP5DswL5sXfJ2iP3ubMBq3BHqhfis1z?cluster=devnet) | +0.00150395 SOL net (2 × 0.000754475 rent back, minus the 0.000005 fee) |

Test wallet: [`7M4D1GKwnkFQU9PJh7LUoeyzcCDXeMz54puEHrpXETW1`](https://explorer.solana.com/address/7M4D1GKwnkFQU9PJh7LUoeyzcCDXeMz54puEHrpXETW1?cluster=devnet). The same run found and fixed a bug in demo-dust creation (the mint instruction was one byte short, so the network rejected it). Devnet rent for a token account is 0.000754475 SOL, not mainnet's 0.00203928, so the Clean up screen now reads the rent from the RPC.

## Kill test

`pnpm kill-test` picks 20 Solana tokens with megafilter (five each at $1M to $5M, $5M to $20M and $20M to $50M market cap, and five that lost most of their value), quotes $500, $2,000 and $10,000 sells on Jupiter, pulls volume, holders, holder trades, liquidity events and recent trades from Coingecko, and ranks the tokens twice: by Jupiter impact alone and by Steward's exit score (impact plus days to exit plus holder race). It passes when Coingecko returns holder and trade data for at least 15 of 20 tokens, the two rankings differ for at least 5 tokens, and days to exit can be computed for every token with a live pool.

Result on 2 December 2026: **GO**. Coingecko returned holder and trade data for 16 of 20 tokens, the two rankings differed for 17 tokens, and days to exit was computed for all 14 tokens with a live pool. One example: PORTAL ranked as the easiest exit on Jupiter impact alone (its quotes showed almost no impact) but 13th on the Steward score, because its pools had no volume in the last 24 hours, so there is no clean way out at any size. The first run of the script failed two checks because of two bugs in the script itself (it read candles from the deepest pool instead of the most traded one, and it only looked for trades in the last hour); both were fixed before this result.

## Licence

MIT
