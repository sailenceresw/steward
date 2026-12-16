<img src="docs/steward-icon.svg" width="96" alt="Steward's icon: an S in three parts whose last stroke is an arrow out" />

# Steward

**Know when to get out.**
Know what you can really sell. Then sell it safely.

Steward is the exit desk for Solana long-tail tokens. It shows your Exit cost, plans the exit in safe tranches, and buzzes your phone when each one is due to sign. For each token in a wallet it puts what the wallet says next to what one swap would really cash out, how many days a clean exit takes, and whether the biggest holders are already selling. Each tranche runs through eight checks, your wallet signs every sale, and every fill is scored against the market price in the same minute.

**Seeker APK:** [latest arm64 release](https://github.com/sailenceresw/steward/releases/latest) · [download app-release.apk](https://github.com/sailenceresw/steward/releases/latest/download/app-release.apk) (53 MB, arm64-v8a, debug-signed so a judge can install it). Devnet signs a memo per sale. Mainnet signs a Jupiter swap. The phone needs this API running, with `COINGECKO_API_KEY` set on the server.

- **Demo video:** [watch on X](https://x.com/ManOfTheKarma/status/2132916970488283317)
- Built for the Seeker Mobile Apps track of the Long Tail hackathon (Coingecko x Superteam), from 2 December 2026. Submission text: [docs/SUBMISSION.md](docs/SUBMISSION.md) · video script: [docs/DEMO.md](docs/DEMO.md) · full phone guide: [docs/SEEKER.md](docs/SEEKER.md)

**On the phone.** Five tabs: Portfolio, Markets, Watchlist, Alerts and History, with Settings behind the gear. The loop:

1. **Portfolio** shows Wallet says, Cash out and Exit cost for the whole wallet, and splits the Exit cost by cause: price impact, transfer tax, no route, and sales the guards would hold right now. Each row carries risk chips (mint authority, freeze authority, honeypot), and a row whose Exit cost is over 0.5% gets its own **Plan exit**. Long-press any figure to see the CoinGecko, Jupiter or Solana RPC request it came from.
2. **Plan exit** turns a sentence such as "sell all within 2 hours, never lose more than 2% to impact" into tranches sized to the pool.
3. The phone **buzzes** when a tranche is due. **Sign exit** on the notification opens that tranche, runs the eight checks, and asks the wallet to sign. If the hour is too quiet for the whole sale, it offers the part that fits. Nothing sells without your signature.
4. The **run screen** shows the next sale with a line of advice (on track, wait or hold, and why), each fill against the market, a **Replay** of the run and a **Desk log** of every check. **Share** sends the plan as an image: the Exit cost of one swap next to the Exit cost of the plan.

Tap a token for its **price chart**: candles or a line, from 1 minute to 1 year, with a crosshair you drag. The chart is the last trade, so Cash out sits right below it. **Markets** lists trending tokens and every Solana token CoinGecko ranks, and its search finds any other by name, symbol or address.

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
  <img src="docs/screenshots/seeker-part-that-fits.png" width="240" alt="A quiet hour: the sale is too big for it, so Steward offers to sign the part that fits" />
  <img src="docs/screenshots/seeker-backtest.png" width="240" alt="Markets, Backtest: 1,564 of 3,075 tokens lost more than half of $10,000 in one swap" />
  <img src="docs/screenshots/seeker-notification.png" width="320" alt="The buzz: Bonk tranche 1 is due, with a Sign exit action" />
</p>

## For judges: three minutes

1. Install the APK, connect a wallet with Mobile Wallet Adapter on devnet, and leave judge mode on. The welcome screen opens on "Know when to get out."
2. Portfolio: read Wallet says, Cash out and Exit cost, then tap a cause in the breakdown to see the tokens behind it.
3. Press **Plan exit**, keep the example rule, press **Preview the plan**, then **Share** to see the receipt and **Arm this exit**.
4. When the phone buzzes, tap **Sign exit**. The checks run first. If the hour is too quiet for the whole sale, tap **Sign the part that fits**. On devnet the wallet signs a memo and the fill is paper. Open the **Desk log** tab to see every check.
5. Open **Markets**, then **Backtest**: every token we replayed, with charts by loss and by market cap. Tap a bar to list the tokens behind it.
6. Settings has **How it works** and the Seeker Genesis perk.

## Backtest

**One swap on 3,075 tokens.** Selling $10,000 in one swap lost more than half of it in 1,564 of 3,075 Solana tokens (51%). That is every Solana token CoinGecko lists with trading volume in the last day, a pool, 7 days of history and a Jupiter route. In 1,393 of the 1,564, Jupiter quoted the full size; the rest are estimated past its largest quote. The median Exit cost of one swap is 50.7%, from 57.2% under $1M in market cap to 0.1% above $50M.

**The plan on the same tokens.** It never paid more than 1.8% on what it sold. Within 72 hours it sold the whole bag for 159 tokens. For the other 2,916 it still held some or all of the bag, because the pool could not take more under the 2% impact cap and 10% of each hour's volume. For 858 of the 2,916 it sold nothing. You keep those tokens and their risk. Against equal hourly slices, with unsold tokens counted at the last price, the plan was ahead in 1,807, the slices in 706, and 562 were within 1%. The phone shows every token under Markets, Backtest. (Estimates from `apps/web/data/results-all.json`, 12 December 2026.)

Every row is in [results-all.csv](apps/web/data/results-all.csv). Steward does not promise a better price. It stops you selling into a pool that cannot take the size, and tells you so before you try.

`pnpm results:all` reruns it: the largest market cap first, with prices and pool depth from CoinGecko and price impact from today's Jupiter quotes. A stopped run continues where it left off. Every token left out is listed with its reason in `apps/web/data/results-all.json`.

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
| `/onchain/networks/solana/tokens/{mint}/info` | Symbol, decimals, mint authority, freeze authority, honeypot flag. The creator wallet for the dev trigger. |
| `/onchain/search/pools` | Search on the Markets tab: any Solana token with a pool, by name, symbol or address. |
| `/onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}` | The price chart on the token screen, from minute, hour and day candles. |
| `/onchain/networks/solana/pools/{pool}/ohlcv/hour` | Hourly volume, days to exit, which hours can take a tranche. Hourly closes since arming set a trailing stop's high. |
| `/onchain/networks/solana/wallets/{address}/trades` | The creator wallet's sells of the token since a dev trigger was armed. It fires past $100. |
| `/onchain/networks/solana/tokens/{mint}/top_holders` | Holder race. |
| `/onchain/networks/solana/pools/{pool}/trades/range` | Whether those holders bought or sold in the last day. The trades just before a fill, to score it in the replay. |
| `/onchain/networks/solana/pools/{pool}/liquidity_events` | LP-pull guard. Net removal over 15% of depth blocks the tranche. |
| `/onchain/wallets/{address}/balances?networks=solana` | Mainnet Portfolio, when judge mode is off. |
| `/onchain/networks/solana/trending_pools?include=base_token` | Trending list on the Markets tab. One shared list, cached for 10 minutes. |
| `/coins/markets?category=solana-ecosystem&order=market_cap_desc` | All tokens on the Markets tab, by market cap. Each page is shared and cached for 10 minutes. Coins map to mints through `/coins/list`. The same endpoint with nine other categories (wrapped tokens, tokenized BTC, crypto-backed tokens, liquid staking tokens, LP tokens, stablecoins, yield-bearing stablecoins and tokens, tokenized assets) lists coins to leave out, read once a day. |
| `/coins/{id}/history?date=` | Optional cost basis: the USD price on a date the user picks. Cached for a day. |
| Solana RPC `getAccountInfo` (jsonParsed) | A mint's Token-2022 transfer fee, for the tax on each sale. Cached for an hour. Not a CoinGecko call. |
| StonkFun `/api/public/v1/tokens/{mint}` | Whether StonkFun launched the coin and when it graduated, for the launch cooldown. Read for the token screen, plans and runs, not the whole Portfolio. Not a CoinGecko call. |
| `GET /v1/book`, `GET /v1/tokens/{mint}` | Each row carries `transferTaxBps`: the mint's rate, 0 for none, null when the RPC read failed. |
| `GET /v1/resolve?address=` | Wallet or mint, from one mainnet `getAccountInfo`. A token mint account is a mint. Anything else is a wallet. Not a CoinGecko call. |
| `GET /v1/runs/{id}/replay` | The run's recorded events, read into replay steps by `@steward/core`. Each step names its stage. A checks step carries the eight lamps. `execution` says the slippage a sale asks for and that the schedule is not moved. |
| `GET /v1/runs/{id}/fills` | Each signed tranche's fill against the pool's volume-weighted price in the minutes before it, scored by `fillBenchmarkBps` in `@steward/core`, or the reason it has no score. Also the run's average, weighted by dollars. |
| `GET /v1/all?page=` | Every Solana token CoinGecko ranks, 100 to a page before the same filters as `/v1/top`, from `/coins/markets`. `more` says whether another page follows. Cached for ten minutes. |
| `GET /v1/search?q=` | Solana tokens by name, symbol or address, from CoinGecko's `/onchain/search/pools`, one row per token, the most traded first. Covers tokens with no rank. Cached for two minutes. |
| `GET /v1/top` | Top Solana tokens by market cap from one cached CoinGecko list: mint, symbol, price, 1h and 24h change, market cap, CoinGecko rank, 24h volume. SOL, coins with no Solana mint, coins within 3% of $1 or with "usd" in the symbol, and coins in the nine skip categories are left out. |
| `GET /v1/trending` | Trending Solana tokens from one cached CoinGecko call: mint, symbol, price, 1h and 24h change, liquidity, 24h volume. Pools with SOL, USDC or USDT as the base are left out. |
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
- **Devnet SOL.** **Get devnet SOL for the fee** on Portfolio asks the Steward API for 0.01 devnet SOL, which pays for about 2,000 memos.
- **Sell ladder.** Each chunk uses the same sign-and-send path. Judge mode sends `Steward|judge|<symbol>|c<index>|<size>|paper`. Mainnet sends that chunk's Jupiter transaction. The user signs one chunk at a time.
- **Dust.** Burn and close are wallet transactions. A devnet-only helper creates a throwaway mint and a 1-raw-unit account so a judge can close it and see the rent return. Token-2022 accounts with extensions are not closed.
- **Notifications.** A price or liquidity alert opens `/sell/<mint>` with the size. It does not sign. The Android notification uses the `watch` channel so it can buzz. Android 13+ permission is requested when the alert is saved. If the user says no, the rule is still stored and the Alerts tab still shows the reason.

The longer notes, the demo script, and the rest of the screenshots stay in [docs/SEEKER.md](docs/SEEKER.md).

## Safety

- **You sign every sale.** The server never holds a key. It builds the transaction, and the wallet signs it through Mobile Wallet Adapter.
- **Eight checks run before the wallet opens:** kill switch, deadline, the Jupiter price against the CoinGecko price, your price floor, the impact of a fresh quote, share of the last hour's volume, an LP pull alarm and a holder alarm. If one stops the sale, the screen says which one and why.
- **Every figure has a source.** Long-press one on Portfolio, the token screen, a plan or a run to see the provider, the request and when it was answered.
- **Looking needs no wallet.** Paste or scan any address to open its portfolio read-only.
- **Judge mode is the default.** It signs a labelled memo on devnet and the fill is paper. No token moves.

## Limits

- Solana and Jupiter only, and the sell side only.
- Seeker testing comes as soon as we have the device.
- Backtest figures are estimates. Past pool depth is assumed constant where CoinGecko has no liquidity events.
- The hosted API is on a free plan. It can take up to 70 seconds to wake, and runs and alerts kept on it reset when it restarts.
- The full list is in [docs/SEEKER.md](docs/SEEKER.md#honest-limits).

## Where the code is

```
apps/mobile      the Android app: Expo, React Native, Mobile Wallet Adapter
apps/api         the server the phone talks to: CoinGecko, Jupiter and Solana RPC calls
packages/core    planner, eight checks, fill score and backtest: pure functions, no network
packages/desk    sell ladder, plain-English rules and UK capital gains, shared by phone and server
```

Build the app and the APK: [docs/SEEKER.md](docs/SEEKER.md#setup). Tests: `npm test`.

The same planner and checks also run a companion web desk, which is where the project started. It is not the judged entry. Its guide is [docs/WEB.md](docs/WEB.md).

## Run the backend

The phone talks to `apps/api`. The hosted API is https://steward-api-avmj.onrender.com (`GET /health`). The CoinGecko key lives only as a Render secret. It is not in the repo, the APK, or the client. A [Render](https://render.com) blueprint is in [`render.yaml`](render.yaml): web service `steward-api`, Node, Frankfurt, free plan, health check `GET /health`.

```bash
npm ci --include=dev --prefix packages/desk
npm ci --prefix apps/api
npm start --prefix apps/api
```

The process listens on `0.0.0.0` and `PORT` (8787 locally, Render's port in production). Without a key, `GET /health` returns `{ "ok": true }` and the sample portfolio still loads. A historical price returns 503 and names `COINGECKO_API_KEY`. On Render the JSON store is `/tmp/steward-pocket.json`. A missing or unreadable file starts an empty store instead of crashing. Runs and alerts kept only in that file reset when the instance restarts. A free instance sleeps after 15 minutes with no visits and restarts on the next one, so on Render the server asks for its own `/health` every 8 minutes (`RENDER_EXTERNAL_URL`, which Render sets). Armed exits then last until their sales. `KEEP_AWAKE=false` turns this off; `KEEP_AWAKE_MS` changes the interval.

The service is already deployed from `cursor/render-deploy-4914`. `COINGECKO_API_KEY` is set in the Render dashboard only. Do not commit it. A demo key also needs `COINGECKO_API_BASE=https://api.coingecko.com/api/v3` and `COINGECKO_KEY_HEADER=x-cg-demo-api-key` on that service. `JUPITER_API_KEY` and `EXPO_ACCESS_TOKEN` can stay empty. Release builds bake in `EXPO_PUBLIC_STEWARD_API_URL=https://steward-api-avmj.onrender.com`. Local dev leaves that unset and uses `http://10.0.2.2:8787`. The phone's Settings screen can still override the URL. If the instance was asleep anyway, the app waits up to 70 seconds and shows **Waking up the server…**. A GitHub Action asks to ping `/health` every 10 minutes, but GitHub ran it only about every 12 hours between 8 and 10 Dec 2026, so it is a backup only. An external pinger such as UptimeRobot at `https://steward-api-avmj.onrender.com/health` every 5 minutes is a second backup. One always-on free service fits in Render's 750 free hours a month; a paid instance does not sleep at all.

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

## Licence

MIT
