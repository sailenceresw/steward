# Steward

**Know when to get out.**
Know what you can really sell. Then sell it safely.

Steward is the exit desk for Solana long-tail tokens. It shows your Exit cost, plans the exit in safe tranches, and buzzes your phone when each one is due to sign. It also shows how many days a clean exit takes and whether the largest holders are already selling, and it runs eight checks before anything is signed.

The phone has five tabs: Portfolio, Markets, Watchlist, Alerts and History, with Settings behind the gear. The loop is Portfolio, Plan exit, the buzz, Sign exit, then the run screen with its Replay, Desk log and Share.

Tested on a Redmi Note 10 Pro, a standard Android phone. Seeker testing comes as soon as we have the device.

**The judged product is this native Android app.** It was built for the Seeker Mobile Apps track of the Long Tail hackathon (CoinGecko API and Superteam Earn, sponsored by Solana Mobile). Steward is entered in this track only.

Steward was built during the hackathon from 2 Dec 2026. The native Seeker app was built from 7 Dec 2026. The Next.js site is the companion dashboard in the same project: the same exit desk, for a browser. Judges install the APK: [latest release](https://github.com/sailenceresw/steward/releases/latest), [download app-release.apk](https://github.com/sailenceresw/steward/releases/latest/download/app-release.apk).

Submission target: 14 Dec 2026. The track deadline is 15 Dec 2026, 23:59 UTC.

## What the phone does

- Connect and sign with Mobile Wallet Adapter. Devnet and the Fake Wallet are enough for a judge.
- Portfolio: at the top, Wallet says, Cash out and Exit cost for the whole wallet, and a Plan exit button for the token with the highest Exit cost. Each row shows Wallet says and Cash out for one token, and days to a clean exit. A row whose Cash out is red, an Exit cost over 0.5%, has its own Plan exit button. A token with no exit value is left out of the totals, and the card says so. Under it, the Exit cost is split by cause in dollars: Price impact and Transfer tax, which add up to the Exit cost, then No route (no pool or quote) and Held by guards (LP pull, holder race or launch cooldown would hold a sale now). Tap a cause to show only the tokens behind it.
- Exit rank. The hardest token to sell is #1. The rank counts price impact, days to exit and holders who are selling, and a line above each token says when it is harder to sell than its quote.
- All tokens. The second tab on Markets lists every Solana token CoinGecko ranks, from the largest market cap down, 100 at a time. SOL, stablecoins, wrapped and staked coins, and tokenized funds are left out. Its search finds any Solana token with a pool by name, symbol or address. Results are in order of 24h volume and show the address, because anyone can copy a name.
- Price chart. The token screen has candles or a line from the token's main pool, in 12 sizes from 1 minute to 1 year, read again every minute while the screen is open. Touch or drag to read the time, open, high, low, close and volume of one candle. A line under it says the chart is the last trade, and Cash out below is what a sale could really bring.
- Token: holder race, pool liquidity, and risk chips for mint authority, freeze authority and honeypot: red when live or flagged, grey when CoinGecko has no record, green only when it says cleared. Portfolio and Watchlist rows show the same chips.
- Where a number comes from. Long-press a figure on Portfolio rows, the token screen, a plan or a run to see its source: CoinGecko, Jupiter or Solana RPC, the request path, the pool, and when the provider answered. A cached answer keeps the time of the call that filled the cache. The path never carries the API key, which travels in a header.
- Transfer tax. A Token-2022 mint with a transfer fee shows "Transfer tax x%" on Portfolio and the token screen. The proxy reads the fee from Solana RPC and takes it out of what a sale clears and out of each tranche, once.
- Launch cooldown. On a coin StonkFun launched, a scheduled sale waits until the pool has traded for 20 minutes after it left the bonding curve. A fired stop or trailing stop goes ahead. The run screen shows the reason, and the tranche stays pending.
- Plan an exit from a sentence such as `sell all within 2 hours, never lose more than 2% to impact`.
- Arm a trigger: `stop loss at $1`, `take profit at 2x`, `sell half when it doubles`, `trailing stop 20%`, or `exit if the dev sells`. The proxy checks it every 5 minutes against the pool price and a Jupiter quote, and both must cross the level. When it fires, the proxy plans the exit from that moment and the phone gets a notification that opens the run. You still sign each sale.
- Sign each tranche from its planned time, and only after the guard checks. Before that time the button shows when it is due. In judge mode the signature is a real devnet memo and the fill is paper. On mainnet the same checks gate a Jupiter swap.
- Advice on the next sale. The card for the next sale says on track, wait or hold, with one reason from a fresh market read: the holders and the price, and once the sale is due the volume of the last hour. Fixed rules, no AI model. It never changes the sale.
- Sign the part that fits. When only the hour's volume stops a due sale, the phone offers a smaller one with its size on the button. It is never larger than planned, the same checks run again at that size, and the wallet signs it. What the exit sold in the last hour counts, so the limit cannot be beaten by signing twice. The rest becomes a sale at least an hour later with its own buzz, or stays in the wallet when the deadline comes first.
- Finish what you signed. If the connection drops or the app closes after the wallet signs, the phone keeps that sale, records it when the exit is opened again, and will not ask for it a second time. A mainnet swap counts as sold only once Solana confirms it. One that Solana rejects is not added to History and can be signed again.
- When an exit ends with sales left unsigned, the run screen says how many tokens stayed in the wallet and offers to plan it again. It shows no Sign button, because the checks refuse every sale after the deadline.
- Replay. The run screen has a Replay tab. It walks the run through seven stages, one tap each: rule, mandate, plan, checks, fill, score and receipt. The checks stage lights the eight guard lamps in order. Each step comes from an event the proxy recorded for that run. A fill is scored against the pool's other trades in the 2 minutes before it, or 15 if there were none. With Remove animations on, the lamps show at once.
- Fill score. Under each signed tranche the run screen shows the fill price, the market price (the pool's volume-weighted price over the 2 minutes before the fill, or 15 if 2 had no trades) and the difference in bps. The run's average sits at the top. A fill with no other trades nearby says so instead of showing a number.
- Desk log. A third tab on the run screen, beside Run and Replay. For each tranche: the planned time, every check with its value, limit and lamp (pass, stop, could not check, not reached), the slippage that applies, and the fill with its score. It reads the same recorded events as the Replay. A mainnet swap asks Jupiter for 50 bps, under the 100 bps ceiling; a devnet run swaps nothing. Phone runs keep their planned times.
- Backtest. The third tab on Markets: how many of the replayed Solana tokens lost more than half of a $10,000 bag in one swap, the median Exit cost of one swap, the most the plan paid on any token, how many bags it sold in full by the deadline, charts by loss and by market cap, and the result against equal hourly slices. Tap a bar to list its tokens, search by symbol or mint, and tap a token to open it. It also says what was left out and why. The numbers are copied from `apps/web/data/results-all.json` at build time by `apps/mobile/scripts/backtest-summary.cjs`, so the tab makes no network call. A card in Settings shows the headline and opens the tab.
- Share. The plan and run screens have a **Share** button. It previews a receipt and sends it as an image through the Android share sheet: the Exit cost of one swap next to the Exit cost of the plan, both against the same pool price, with the tranche count, when the last tranche is due, and the CoinGecko and GeckoTerminal attribution. A run's receipt also says how many tranches are signed.
- How it works. The first card in Settings opens a plain-words screen: where the numbers come from, what Exit cost means, how a plan is sized, what each of the eight checks does, and that the wallet signs every sale. **Read the full method** opens the web Method page.
- Alerts. Tranche buzzes are scheduled on the phone when the plan is armed. The server checks for due or blocked tranches every 30 seconds, and price and pool rules run on the phone about every 15 minutes. A due notification has a **Sign exit** action. One tap opens that tranche and asks the wallet to sign. A sale held by a quiet hour keeps waiting: it is announced once, checked again, and its reason goes away when the checks would pass.
- Scan or paste a wallet or a mint. A wallet's Receive QR, a bare address or a `solana:` link opens that wallet's portfolio read-only, without connecting. A mint opens its token screen. Before you connect, Portfolio has the same paste box. Signing still needs a connected wallet.
- Seeker Genesis Token holders skip the shared daily CoinGecko budget, after a signed message and a mainnet check with `@solana-mobile/skr-genesis-token`. A `.skr` name, when the wallet has one, shows on Portfolio. Devnet degrades without crashing.
- Any SPL or Token-2022 mint in the wallet, plus native SOL. Listed coins are matched through CoinGecko's platform map (`/coins/list?include_platform=true`). Unlisted mints use the on-chain pool endpoints. A mint with neither is shown as **No market data**, not as a zero.
- Watchlist. Pin a mint from the wallet, paste one on the Watchlist tab, or star one on the Markets tab. Trending shows CoinGecko's on-chain trending Solana pools, one row per token, without SOL and stablecoin pools. All tokens shows CoinGecko's Solana ecosystem in market cap order, without SOL, stablecoins, and coins that stand for another asset (wrapped BTC, staked SOL, LP shares, yield vaults, tokenized funds, gold and stocks), and only coins with a Solana mint. A tap opens the token screen. The pin list stays on the phone. Each row shows the proxy's price, 24h change when CoinGecko sends it, pool liquidity, and a risk score from the Exit cost, pool depth, LP pull, and holder alarm.
- Alerts on a pin: price above, price below, or a pool-liquidity drop. Checks call the proxy at most every 15 minutes. Tapping the notification opens the sell screen with the size filled in. Nothing is signed automatically.
- Sell ladder. Split a sale into 2–5 chunks. Each chunk shows an estimated fill and the impact saved versus one sale, as an upper bound. Devnet signs a memo per chunk. Mainnet signs a separate Jupiter transaction per chunk. Stop whenever you want.
- Exit history on the phone: token, amount, USD at signing, signature, Solscan link, and the estimated saving versus one sale. Share sends that text.
- UK capital gains preview on the sell screen. Section 104 average cost, the £3,000 annual exempt amount, and 18% or 24%. Same-day and 30-day rules are warnings. Labelled as an estimate, not tax advice. The numbers stay on the phone.
- Dust cleanup. Burn a near-zero balance and close the account to reclaim rent, for SPL Token and Token-2022. Accounts with extensions or a freeze are skipped with a reason. Balances above $0.05 need an extra confirm. On devnet, **Create one demo dust account** makes a 1-raw-unit mint you can close.
- "Why it might be dumping" on the token screen. Rule-based, from the pool, volume, and holder numbers already loaded. Missing data is left blank.

## Judge mode

The amber banner says **JUDGE MODE · DEVNET · PAPER FILL**. It is the default.

What the wallet signs on devnet is a **memo**, not a swap. The memo text is `Steward|judge|<symbol>|t<index>|<size>|paper`. Mobile Wallet Adapter `sign_and_send_transactions` sends that memo to devnet. The number stored next to it is a paper fill from the exit math. The token balance does not move. Jupiter has no devnet, so there is no swap to sign there.

On mainnet, with judge mode off and a mainnet RPC set, the same button signs the Jupiter Swap API v2 transaction.

A funded Fake Wallet finishes the devnet path in one tap on the tranche: **Sign and send devnet memo**. Open **CALM**. Its guards pass. **THIN** is the guard example: the LP-pull check blocks it and the wallet is not opened.

The in-app **Get devnet SOL for the fee** button asks the Steward API for 0.01 devnet SOL. That pays for about 2,000 memos. The API sends it from a devnet-only wallet set in `DEVNET_FAUCET_SECRET`: one drip per wallet per 24 hours, at most `DRIP_DAILY_CAP` a day for the whole server, and none for a wallet that already holds enough for the fee. The drip exists because public faucets stopped working: on 7 Dec 2026 the official devnet RPC answered HTTP 410 and the other public airdrop endpoints wanted an API key or were down. If the drip is off or empty, the button still tries those endpoints, then shows the wallet address and points at [faucet.solana.com](https://faucet.solana.com), which needs a GitHub login.

Without `COINGECKO_API_KEY` the proxy serves a sample portfolio of three pools, labelled **SAMPLE PORTFOLIO · NOT LIVE COINGECKO**. Set the key before recording the demo.

## Where the code is

| Folder | What it holds |
| --- | --- |
| `apps/mobile` | The Android app. |
| `apps/api` | The proxy the phone talks to. It plans and checks each sale with `@steward/core`. |
| `packages/core` | The planner, the eight checks, the fill score and the backtest. |
| `packages/desk` | The sell ladder, the plain-English rule and UK capital gains, shared by the phone and the proxy. See `packages/desk/NOTICE.md`. |

Before a sale is checked the server reads the pool, its volume, its liquidity events and the holders again if the last read is over a minute old (the holder list is cached for 10 minutes). If that read fails, a mainnet sale is refused and a paper sale uses the last read.

The companion web desk is not part of the APK. Its guide is [WEB.md](WEB.md).

## Setup

Node 22. The app was scaffolded with the official Solana Mobile CLI:

```bash
npx solana-mobile@latest create steward-pocket --template gh:solana-mobile/templates/mobile/expo-kit-wallet
```

That template is Expo and React Native. Expo Go cannot load Mobile Wallet Adapter. Use a development build or the APK.

```bash
cp apps/api/.env.example apps/api/.env
# Put the CoinGecko Analyst key in COINGECKO_API_KEY. Do not commit that file.

npm install --prefix packages/desk
npm install --prefix apps/api
npm install --prefix apps/mobile

npm test
npm run api
```

The proxy listens on port 8787.

```bash
cp apps/mobile/.env.example apps/mobile/.env
cd apps/mobile
npm run android
```

On an emulator the proxy URL is `http://10.0.2.2:8787`. On a phone, set Settings → Steward server to `http://<your computer LAN IP>:8787`.

Install the Fake Wallet, connect it on devnet, and tap **Get devnet SOL for the fee** so the memo has a fee payer.

### Environment

Secrets live only in `apps/api/.env`, which is gitignored. `apps/api/.env.example` lists every variable:

| Variable | Purpose |
| --- | --- |
| `COINGECKO_API_KEY` | Analyst or demo key. Required for live data. |
| `COINGECKO_API_BASE` | `https://pro-api.coingecko.com/api/v3` for a pro key. Demo keys use `https://api.coingecko.com/api/v3`. |
| `COINGECKO_KEY_HEADER` | `x-cg-pro-api-key` or `x-cg-demo-api-key`. |
| `POCKET_DAILY_BUDGET` | Shared CoinGecko calls per UTC day. Default 3000. |
| `DEVNET_FAUCET_SECRET` | Devnet-only keypair for the judge drip: base58 secret or the `solana-keygen` JSON array. Empty turns the drip off. Never put a mainnet key here. |
| `DRIP_DAILY_CAP` | Most drips per UTC day for the whole server. Default 100. |
| `MAINNET_RPC_URL` | Used only on the proxy to read Seeker Genesis Token accounts and each mint's Token-2022 transfer fee. |
| `STONKFUN_API_URL` | StonkFun public API for launch records. Default `https://stonkfun.xyz/api/public/v1`. No key. |
| `STONKFUN_ENABLED` | `false` turns the StonkFun lookups and the launch cooldown off. |
| `EXPO_ACCESS_TOKEN` | Optional. Remote push. The in-app inbox and local notifications work without it. |
| `DEVNET_RPC_URL` | Reads a judge wallet's token accounts. Default `https://api.devnet.solana.com`. |
| `JUPITER_ORDER_URL` | Swap API v2 order endpoint. Default `https://api.jup.ag/swap/v2/order`. `JUPITER_QUOTE_URL` is the older name for the same value. |
| `JUPITER_SWAP_URL` | Jupiter's `/execute` landing endpoint. The phone does not call it. Default `https://api.jup.ag/swap/v2/execute`. |
| `JUPITER_API_KEY` | Optional. |
| `POCKET_POLL_MS` | How often the proxy looks for a due or blocked tranche. |

`EXPO_PUBLIC_STEWARD_API_URL` is the proxy URL baked into a phone build. It is not a key. `EXPO_PUBLIC_API_URL` is the older name and is used only when the Steward name is unset. Do not put the CoinGecko key in the mobile env. Settings on the phone can still override the baked-in URL.

## How CoinGecko API is used

The same section is in the repository [README](../README.md#how-coingecko-api-is-used), which is what the hackathon form reads.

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
| `GET /v1/tokens/{mint}/chart?interval=` | Up to 60 candles from the token's main pool, from CoinGecko's `/onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}`. The 2m, 10m and 30m sizes are built from smaller candles, and week, month and year from daily ones. Candles are cached for one minute and the pool for ten. |
| `GET /v1/book`, `GET /v1/tokens/{mint}` | Each row carries `transferTaxBps`: the mint's rate, 0 for none, null when the RPC read failed. |
| `GET /v1/resolve?address=` | Wallet or mint, from one mainnet `getAccountInfo`. A token mint account is a mint. Anything else is a wallet. Not a CoinGecko call. |
| `GET /v1/runs/{id}/replay` | The run's recorded events, read into replay steps by `@steward/core`. Each step names its stage. A checks step carries the eight lamps. `execution` says the slippage a sale asks for and that the schedule is not moved. |
| `GET /v1/runs/{id}/fills` | Each signed tranche's fill against the pool's volume-weighted price in the minutes before it, scored by `fillBenchmarkBps` in `@steward/core`, or the reason it has no score. Also the run's average, weighted by dollars. |
| `GET /v1/runs/{id}/advice` | A fresh market read and one reason for the next sale: on track, wait, or hold. It uses the fixed supervisor rules in `@steward/core` and no model. It is advice only. The size, the time, the limits and the checks stay as they were. `null` when no sale waits. |
| `POST /v1/runs/{id}/tranches/{n}/check` | Runs the checks for one sale and returns what the wallet signs. When only the hour's volume stops it, `fit` is the part that passes. Send `sizeTokens` to check a smaller sale; a larger one is refused. `record` then stores the sale that passed, and `rest` says where the remainder went. |
| `GET /v1/all?page=` | Every Solana token CoinGecko ranks, 100 to a page before the same filters as `/v1/top`, from `/coins/markets`. `more` says whether another page follows. Cached for ten minutes. |
| `GET /v1/search?q=` | Solana tokens by name, symbol or address, from CoinGecko's `/onchain/search/pools`, one row per token, the most traded first. Covers tokens with no rank. Cached for two minutes. |
| `GET /v1/top` | Top Solana tokens by market cap from one cached CoinGecko list: mint, symbol, price, 1h and 24h change, market cap, CoinGecko rank, 24h volume. SOL, coins with no Solana mint, coins within 3% of $1 or with "usd" in the symbol, and coins in the nine skip categories are left out. |
| `GET /v1/trending` | Trending Solana tokens from one cached CoinGecko call: mint, symbol, price, 1h and 24h change, liquidity, 24h volume. Pools with SOL, USDC or USDT as the base are left out. |
| `GET /v1/watch` | Up to 12 pins. Pool, price, and liquidity-event responses are cached for 15 minutes so a background check inside that window does not call CoinGecko again. The row includes the net percent of depth removed, which is what a liquidity alert explains. |

Jupiter Swap API v2 (`GET /swap/v2/order`) builds the mainnet transaction. The phone signs that transaction and sends it. The proxy does not call `/execute` and never holds a key.

A mainnet simulation of a real order, with `sigVerify` off and no signature, was run on 7 Dec 2026. A sell of 100,000,000 BONK (about $195) for the public holder `51yZyDSnec4xnUv7XLRVYcDyV4x3wUtzrDcRaYbmQU5j` came back from router `metis` and `simulateTransaction` succeeded (`err: null`, 94,233 compute units, Jupiter program `JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4`). Nothing was broadcast. The remaining mainnet step is a person signing a small live trade on their own phone.

## How Solana Mobile is used

The same section is in the repository [README](../README.md#how-solana-mobile-is-used).

- **Scaffold.** `npx solana-mobile@latest create` with the `expo-kit-wallet` template. Expo, React Native, `@wallet-ui/react-native-kit`, `@solana/kit`.
- **Connect.** `useMobileWallet().connect()`. The wallet sees the app as Steward. Solana Mobile lists Phantom and Solflare as Mobile Wallet Adapter wallets. MetaMask Mobile can do Solana through MetaMask Connect, and on a phone that path is mainnet-only. It is not an MWA wallet, so Steward does not add a separate MetaMask button. The MetaMask agent CLI does not drive this Android flow.
- **Sign and send.** Each tranche uses Mobile Wallet Adapter `sign_and_send_transactions`. Judge mode builds a Memo with the template's kit signer. Mainnet mode passes the Jupiter transaction to `signAndSendTransactions`.
- **Sign a message.** The Genesis perk asks the wallet to sign a one-time challenge. The proxy checks the signature, then reads Seeker Genesis Tokens on mainnet with `@solana-mobile/skr-genesis-token`. A devnet Fake Wallet does not hold one. The screen says so and keeps the shared budget.
- **.skr.** `@solana-mobile/skr-domain` resolves the wallet's primary Seeker name from mainnet and shows it on Portfolio.
- **Seed Vault.** Steward signs only through Mobile Wallet Adapter, so on a Seeker the wallet keeps its keys in Seed Vault and Steward never sees one. Not yet tried on a Seeker.
- **Camera.** `expo-camera` reads a wallet or mint QR.
- **Notifications.** Arming an exit schedules a local notification with a **Sign exit** action. Tapping it opens that tranche and starts the wallet prompt. The proxy poll writes due and blocked alerts. The run screen leads with the next sale: its time, its size, and "Steward will buzz you then." Arming any exit asks for notification permission, and the card says so if notifications are off. On Android 12 and later a tranche buzz is only on the minute with "Alarms and reminders" allowed; without it Android can hold the buzz back by up to an hour, so the card offers to allow it and sets the run's buzzes again. The phone reads them once a minute while the app is open, and on Android's background fetch, and shows a new one as a notification for its run. Remote Expo push is optional.
- **Devnet SOL.** **Get devnet SOL for the fee** on Portfolio asks the Steward API for 0.01 devnet SOL, which pays for about 2,000 memos.
- **Sell ladder.** Each chunk uses the same sign-and-send path. Judge mode sends `Steward|judge|<symbol>|c<index>|<size>|paper`. Mainnet sends that chunk's Jupiter transaction. The user signs one chunk at a time.
- **Dust.** Burn and close are wallet transactions. A devnet-only helper creates a throwaway mint and a 1-raw-unit account so a judge can close it and see the rent return. Token-2022 accounts with extensions are not closed.
- **Notifications.** A price or liquidity alert opens `/sell/<mint>` with the size. It does not sign. The Android notification uses the `watch` channel so it can buzz. Android 13+ permission is requested when the alert is saved. If the user says no, the rule is still stored and the Alerts tab still shows the reason.

## APK

The release APK is arm64-v8a only (`lib/arm64-v8a`), with Hermes minifying the JavaScript and R8 shrinking the native code. A debug APK that ships every CPU is about 317 MB because the libraries are unstripped. The release file built on 7 Dec 2026, after `npx expo prebuild -p android` linked `expo-task-manager` and `expo-background-fetch`, is 53,446,739 bytes (51 MB). It is signed with the Android debug certificate so a judge can install it. It is the one to attach to the submission. An x86_64 emulator cannot install the arm64 APK. Install a debug build on an emulator, and the release APK on a phone.

From `apps/mobile`, with `ANDROID_HOME` set:

```bash
bash scripts/release-apk.sh
```

The file is `apps/mobile/android/app/build/outputs/apk/release/app-release.apk`. Expo's prebuild signs that release build with the debug keystore so a judge can install it. That key is not a dApp Store key. Generate a private keystore outside the repo before a store listing, and do not commit it.

Attach it to a GitHub release:

```bash
gh release create v0.1.0 apps/mobile/android/app/build/outputs/apk/release/app-release.apk \
  --title "Steward for Seeker" \
  --notes "Arm64 release APK. Devnet signs a memo. Mainnet signs a Jupiter swap."
```

The release page then has a download link to put in the Superteam submission. `eas.json` can also build an APK in the cloud with `npx eas-cli build -p android --profile preview` if you have an Expo account.

## What was verified on 11 Dec 2026

Redmi Note 10 Pro, Android 13, the arm64 release APK that CI builds for each change, the hosted API on Render, devnet wallet in judge mode.

| Flow | Result |
| --- | --- |
| Portfolio | Wallet says $10,000, Cash out $9,923, Exit cost $76.96 (0.8%) across four paper positions, with the breakdown by cause. Tapping a cause filtered the rows to the tokens behind it. |
| Plan exit on a row | Only the row whose Exit cost was over 0.5% (Bonk, 2.6%) showed its own Plan exit. |
| Risk chips | Mint authority off and freeze authority off in green, honeypot unknown in grey, on Portfolio, the token screen and Watchlist. |
| Where a number comes from | A long-press opened the source sheet with the CoinGecko endpoint, the pool and the fetch time. |
| Plan and arm | "sell all within 2 hours, never lose more than 2% to impact" became two tranches on the hour, with the part that does not fit before the deadline named. Arming asked for notification permission and scheduled one buzz per tranche. |
| On-time buzz | Before exact alarms, an 08:00 buzz came at 08:06. After **Allow on-time buzz**, Android listed the next alarm as exact, and the 11:00 tranche buzz arrived at 11:00:01 with its **Sign exit** action. |
| Guards | A tranche of $579.96 against $3,061.76 of hourly volume stopped on the volume share check before the wallet opened. Another tranche passed the checks, and the wallet prompt was declined without signing. The Desk log then listed all eight checks with their notes. |
| Share | The receipt rendered on the plan and run screens and went to the Android share sheet as a PNG. |
| Backtest card and How it works | Both open from Settings. Their links open the web Results and Method pages. |
| Part that fits | 12 Dec 2026, 09:00 UTC, live Bonk data: a $693 sale was due with $2,142 traded in the last hour. The phone offered **Sign the part that fits: about $207.73**. The checks passed at that size and Android asked which wallet to open. It was cancelled there, and the tranche stayed unsigned. |
| Not yet done | A signed devnet memo with a wallet approval on this phone, so the fill score rows have not been seen with a real signature. A small live mainnet sale. A Seeker. |

## What was verified on 7 Dec 2026

Android 16 emulator, Steward development build, official Fake Wallet APK from the Solana Mobile `mobile-wallet-adapter-protocol` 3.0.2 release.

| Flow | Result |
| --- | --- |
| Connect | Fake Wallet showed Authorize for Steward, `steward://steward`, cluster devnet. Authorize connected. The debug build says "Verification failed" on the identity icon. That does not block authorization. |
| Decline | Decline returned to the book. The wallet stayed disconnected. |
| Book without a CoinGecko key | Labeled sample book. CALM, THIN, and SLOW rendered with quoted value, exit value, and the ▼ on SLOW. |
| .skr | "No .skr name on this wallet." The screen did not crash. |
| Plain-English plan | "sell all within 2 hours, never lose more than 2% to impact" became a 200 bps cap and tranches. |
| Guards, bad sale | THIN was blocked before the wallet opened: LP pull 23.8% against a 15% limit. |
| Guards, clean sale | CALM passed the kill switch and the deadline. The app then stopped with "Not enough SOL to pay transaction fees" and did not open the wallet. |
| Devnet airdrop | Tried, with no login and no API key: `api.devnet.solana.com` (HTTP 410), `devnet.rpcpool.com` (HTTP 410), `devnet.solana.publicnode.com` (TLS handshake failed), `rpc.ankr.com/solana_devnet` (API key required), `solana-devnet.drpc.org` (paid plan). `faucet.solana.com` asks for a GitHub login. The Book button reports that and keeps the wallet address. No private key was created or imported, so sign-and-send could not be completed here. A wallet that already holds devnet SOL finishes it in one tap: **Sign and send devnet memo**. |
| Jupiter mainnet | `simulateTransaction` of a real Swap API v2 order succeeded for a ~$195 BONK sell. See above. Nothing was signed or sent. |
| Phantom, Solflare | Not installed. Official builds are on Google Play. |
| MetaMask Mobile | Not tested. It does not implement Mobile Wallet Adapter. Its Solana path is MetaMask Connect, and on a phone that path is mainnet-only. |
| No wallet | The book stays on Connect wallet. Opening a mint before connect says to connect first. |
| Empty balances | A book with no rows and no unpriced mints says "This wallet has no token balances to show." |
| Dead proxy | Portfolio says Steward's server did not answer and offers Try again. A malformed address in Settings says the server address is not valid. |
| CoinGecko 429 | The book shows "CoinGecko rate limit. Try again in a minute." The shared daily budget returns the same status when it is spent. |
| No market data | An unknown mint shows "No market data" and the reason. It does not show a price. A price with no pool depth leaves the exit value blank. |
| Declined connect | Decline on the Fake Wallet returns to the book with the wallet disconnected. A declined memo is mapped to "The wallet declined the signature. The tranche stays unsigned." That sheet was not opened here, because the fee check stops first when the wallet has no SOL. |
| Light text | Page titles, the devnet SOL button, and the faucet instructions were cream on the light background. They are now dark ink on a light page and cream on a dark page. |

A later pass the same day, Android 15 emulator, x86_64 debug build (114,420,952 bytes), Fake Wallet from mobile-wallet-adapter-protocol 3.0.2: connect, sample book (CALM / THIN / SLOW ▼), THIN "The top pool is being drained" at 23.8%, watch pin with that percent, liquidity alert, notification on the `watch` channel, tap-through to Sell with 1,000,000 tokens filled in, UK CGT line, ladder saving, Settings Genesis line, and **Create one demo dust account**. Public devnet airdrop returned HTTP 410, so the memo and the demo dust account both stopped with "Not enough SOL to pay transaction fees on this cluster." No key was created and nothing was signed. White CoinGecko lockups were invisible on the light page; they now sit on a dark chip. The official files are unchanged.

The emulator pass on 7 Dec 2026 used an x86_64 debug build, not the arm64 release file. Neither APK is committed. Attach the release APK to a GitHub release with the command above. The release notes should say: Arm64 release APK for Solana Seeker. Devnet signs a memo per sale; mainnet signs a Jupiter swap. Needs a running Steward API with COINGECKO_API_KEY.

## Demo and screenshots

The speaking script is [docs/DEMO.md](DEMO.md). Keep it under three minutes. The story follows the video: the welcome screen, a wallet QR scan, the Exit cost headline and its breakdown, a plan, the buzz, Sign, the share card, then the Genesis perk.

**Demo video:** placeholder. The link is not recorded yet. Put it in [docs/DEMO.md](DEMO.md) as `DEMO_VIDEO_URL`.

Screenshots from the Redmi Note 10 Pro on 11 and 12 Dec 2026, judge mode on devnet, are in [docs/screenshots](screenshots):

1. `seeker-portfolio.png`: Wallet says, Cash out and Exit cost for the wallet, Plan exit for the token with the highest Exit cost, and the breakdown by cause.
2. `seeker-portfolio-rows.png`: the judge mode banner and a row with Wallet says, Cash out, days out, its risk chips and its own Plan exit.
3. `seeker-token.png`: Bonk with Wallet says, Cash out, Exit cost, days to exit, Can sell / day and the holder race.
4. `seeker-plan.png`: "sell all within 2 hours, never lose more than 2% to impact" read into two tranches, with Share and Arm this exit.
5. `seeker-share.png`: the receipt: Exit cost of one swap next to the plan's, tranche count, and both attribution lockups.
6. `seeker-run.png`: the next sale, when it is due, and "Steward will buzz you then."
7. `seeker-desk-log.png`: rule received, mandate set and exit planned, then tranche 1 with its time window, checks, slippage and fill.
8. `seeker-how-it-works.png`: the How it works screen from Settings.
9. `seeker-notification.png`: the buzz for tranche 1 at 11:00, with its **Sign exit** action. Cropped to the Steward notification.
10. `seeker-part-that-fits.png`: a Bonk sale due in a quiet hour, the advice to wait, and **Sign the part that fits** with the smaller size.

## Tests

```bash
npm test
```

`packages/desk` covers the ladder, the planner, the guards, the plain-English rule, capital gains, alerts, and dust classification. `apps/api` covers the sample portfolio, a paper plan that records a signature, the refusal of a live swap on devnet, the shared budget, the signed Genesis check, a rejected mint, a price with no pool (Cash out stays blank), no market data, a CoinGecko 429, and the sample watch row that reports THIN's pool drain. Neither suite calls the live CoinGecko or Jupiter hosts. On 7 Dec 2026 that was 17 desk tests and 13 API tests. `apps/mobile` is typechecked with `tsc --noEmit`.

## Honest limits

- Tested on a Redmi Note 10 Pro, a standard Android phone. Seeker testing comes as soon as we have the device.
- Judge-mode fills are paper. The devnet signature is a memo, `Steward|judge|<symbol>|t<index>|<size>|paper`, sent with Mobile Wallet Adapter sign-and-send. It does not move the token. The memo fee needs devnet SOL. Public RPC airdrops were closed on 7 Dec 2026, so a judge requests 1 SOL at faucet.solana.com and then taps **Sign and send devnet memo** once.
- Jupiter quotes and swaps run on mainnet only.
- Live wallet balances need the CoinGecko wallet endpoint and a mainnet RPC. Devnet token accounts are not priced.
- The holder race uses top holders and the pool's recent trades.
- Remote push needs an Expo access token and FCM on a release build. Local notifications, the Sign exit action, and the alerts list do not.
- There is no home-screen widget in this build.
- The sample portfolio is for when the key is missing. The label says it is not live CoinGecko data.
- A Seeker device is not required to demo connect and sign. It is required to show a real Genesis Token or a `.skr` name.
- Phantom and Solflare ship through Google Play, not as official sideload APKs. An emulator without a Play account cannot install them from the store. The Fake Wallet APK from the Solana Mobile releases is the wallet this environment can install. A judge with Play Store can use Phantom or Solflare with the same Mobile Wallet Adapter flow.
- The proxy plans and checks sales with `@steward/core`. `packages/desk` still does the ladder, rule parsing and UK CGT until the app imports `@steward/core` and `@steward/adapters`.
- The ladder saving assumes each chunk is the only sale against the current pool. Doing them in order moves the price, so the saving on screen is an upper bound.
- Capital gains use a £ per $ rate the user types, Section 104 only, and UTC for the 6 April boundary. Same-day and 30-day matching are warnings, not a full HMRC computation. It is not tax advice. Allowance £3,000 and rates 18% and 24% are the GOV.UK figures for 2026/27, checked 7 Dec 2026.
- Background fetch needs a build from `npx expo prebuild -p android` after `expo-task-manager` and `expo-background-fetch` are in the app config. That prebuild is what links them. Opening the app runs the same check either way. The operating system may delay the background run. `expo-background-fetch` prints a deprecation warning and points at `expo-background-task`; this build still uses the packages named above.
- Dust values use the mint's on-chain decimals and the proxy price. A mint with no price and at least 1 token is treated as value and needs the extra confirm.
- "Why it might be dumping" names a single large trade when the biggest trade in the main pool's last hour is at least 5% of the pool reserve. It reads one page of up to 300 trades, so on a very busy pool the hour can be partial, and trades GeckoTerminal marks anomalous are skipped. One-hour and 24-hour price-change percents are shown when the pool payload includes them on the watchlist.
