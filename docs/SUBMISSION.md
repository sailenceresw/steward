# Steward: submission text

Long Tail hackathon (Coingecko x Superteam), Seeker Mobile Apps track. The judged product is the native Android app in `apps/mobile`. The web desk below is its companion dashboard. Phone setup is in [SEEKER.md](SEEKER.md).

- Seeker APK: https://github.com/sailenceresw/steward/releases/latest (arm64, debug-signed so a judge can install it)
- Live demo: https://steward-sigma-lemon.vercel.app (paper mode)
- Code: https://github.com/sailenceresw/steward
- Demo video: https://x.com/ManOfTheKarma/status/2132916970488283317

**Know when to get out.**
Know what you can really sell. Then sell it safely.

Steward is the exit desk for Solana long-tail tokens. It shows your Exit cost, plans the exit in safe tranches, and buzzes your phone when each one is due to sign.

## The phone

Five tabs: Portfolio, Markets, Watchlist, Alerts and History, with Settings behind the gear.

1. **Portfolio**: Wallet says, Cash out and Exit cost for the whole wallet, the Exit cost split by cause (price impact, transfer tax, no route, held by guards), risk chips on every row, and **Plan exit** on any row whose Exit cost is over 0.5%. Long-press a figure for the request it came from.
2. **Plan exit**: a sentence becomes tranches sized to the pool. **Share** sends the receipt as an image.
3. **The buzz**: a notification when each tranche is due, with a **Sign exit** action.
4. **Sign**: the eight checks run first, then Mobile Wallet Adapter asks the wallet to sign. If the hour is too quiet for the whole sale, the phone offers the part that fits, and the rest gets a later time. On devnet the wallet signs a memo and the fill is paper; on mainnet it signs a Jupiter swap.
5. **The run screen**: the next sale, each fill against the market, a Replay of the run and a Desk log of every check.

Seeker features: Mobile Wallet Adapter for every connect and signature (on a Seeker the wallet keeps its keys in Seed Vault), the Seeker Genesis Token perk, the wallet's `.skr` name, local notifications on the minute when Android allows exact alarms, and a camera QR scan. Markets lists every Solana token CoinGecko ranks and searches the rest by name, symbol or address. Every token has a price chart in 12 candle sizes with a crosshair, next to what a sale would really bring. Markets has a Backtest tab with every token we replayed, and Settings has a plain-words How it works screen.

## The problem

A long-tail Solana token's chart price is not what you can sell it for. The chart is the last trade; selling a real position walks down a thin pool. We replayed one week for 14 long-tail tokens: selling a $10,000 bag in one swap would have lost more than half of it in 6 of them, with a median loss of 82%. In the worst two, Jupiter would not quote the full size at all. Portfolio trackers show the chart price, and swap UIs quote one size at one moment. Nobody tells a holder how big the gap is, how long a clean exit takes, or whether the biggest holders are already leaving.

## What Steward does

The same desk runs behind the phone and the web dashboard.

1. **Exit report.** For every token in a wallet: Wallet says next to Cash out (live Jupiter quotes at several sizes), days to a clean exit at your impact limit, whether the top ten holders cut their share in the last seven days, security flags, Token-2022 transfer tax, PnL, and the token's creator wallet. Every figure shows its source and fetch time: on hover on the web, on a long-press on the phone.
2. **Exit plan.** A rule in plain English ("get out of WIF within 3 days, never lose more than 2% to impact", "sell half when it doubles", "trailing stop 20%", "exit if the dev sells") becomes a mandate you confirm. The planner sizes each sale as the smaller of the impact cap and a share of that hour's usual volume, placed in the pool's busiest hours. Triggers can wait for a stop-loss, a take-profit, a trailing stop, the holders leaving or the creator selling; a take-profit ladder sells in steps.
3. **Guarded execution.** Every sale passes eight checks: kill switch, deadline, a Jupiter against Coingecko price check, your price floor, a fresh-quote impact limit, share of last hour's volume, an LP pull alarm (more than 15% of pool depth removed in the last hour, net of adds), and the holder alarm. The volume share check also flags volume that looks concentrated in few wallets (last hour volume over 3x the day's median hour while unique traders stay under 1.2x theirs) and then measures the sale against the median hour instead. The slippage asked of Jupiter comes from the fresh quote and is refused above 1%. Each sale moves 7 to 12 minutes from its planned hour and varies in size by up to 10%, so watchers cannot predict it; this does not stop sandwich attacks, and the docs say so. Paper mode fills at the live quote; live mode asks Phantom to sign every sale. Each fill is scored in basis points against the same-minute volume-weighted pool price.
4. **Trade replay.** A run's event log plays stage by stage: rule, mandate, plan, eight checks, fill, score, receipt. Every step is one real event, and each stage is a button that opens its Desk log entry.
5. **Proof and reach.** A backtest against selling at once, Naive DCA (equal hourly slices to the deadline) and holding, a Results page from a fixed sample with a note on each row saying why Steward or Naive DCA came out ahead, an execution-quality report of a wallet's past swaps, wallet cleanup that closes empty token accounts and returns their rent, Blinks for runs and cleanup, share cards, Telegram alerts, and an MCP server so other agents can use the desk.

## The result

Across the 14 tokens, Steward came out ahead of Naive DCA in 6, Naive DCA in 4, and 4 landed within 1%. In the five pools where the plan sold the whole bag, the two landed between Naive DCA 2.0% ahead and Steward 0.3% ahead. All six Steward wins came from tokens its caps held back while the price ended higher. [WEB.md](WEB.md) shows the table row by row.

We then ran the same test on 3,075 Solana tokens: every one CoinGecko lists with trading volume in the last day, a pool, 7 days of history and a Jupiter route. One swap lost more than half of the $10,000 in 1,564 of them, 51%. The plan never paid more than 1.8% on what it sold. It sold the whole bag within 72 hours for 159 tokens and held some or all of it for the rest, because those pools could not take more. For 858 of them it sold nothing. The phone shows every one under Markets, Backtest.

Steward doesn't promise a better price. It stops you selling into a pool that can't take the size, and tells you so before you try.

## Built in the hackathon window

The whole project was built during the hackathon, starting 2 December 2026. Highlights in order: the exit report, planner, guard chain and event-sourced runner; the desk interface; Blinks and the Results page; the MCP server; wallet watch and Telegram alerts; whole-wallet exits; price charts; stop-loss triggers; the execution-quality report; shared rate limits and daily budgets; Token-2022 transfer tax; StonkFun launch records and a launch study; take-profit, trailing stops and ladders; wallet cleanup; share cards; the creator-wallet trigger; a Phase 1 check of every feature with smoke tests in CI; the trade replay; then a check of which Coingecko sources the new guards can rely on, the Naive DCA benchmark, the LP pull alarm, the volume concentration check, schedule obfuscation with a slippage ceiling, and these docs.

## How Coingecko data is used

Coingecko owns timing and the market; Jupiter is used only as the ground truth for price impact.

- **Holdings and value:** onchain wallet balances and PnL.
- **Where a token trades:** token pools (pool price, 1 hour and 24 hour volume, liquidity) and token info (mint and freeze authority, honeypot flag, creator wallet and its share of supply).
- **Days to exit and scheduling:** hourly pool OHLCV gives each hour's usual volume; the plan sells in the busiest hours and never above a share of them.
- **All tokens and search:** ranked Solana coins by market cap, and on-chain pool search for tokens with no rank, the most traded first.
- **Price chart:** minute, hour and day pool OHLCV on the phone's token screen, read again every minute.
- **Holder race:** top holders, then each holder's transfers over seven days.
- **Fill scoring and past swaps:** pool trades by time range give the volume-weighted price of other traders in the same minute, and unique traders per hour for the volume concentration check; wallet trades feed the execution-quality report and the creator-wallet trigger.
- **LP pull alarm:** liquidity events for the last hour where Coingecko tracks the DEX, otherwise two pool reserve snapshots about an hour apart, adjusted for the price move. Which source works on which pool is recorded in `docs/DATA_SOURCES.md`.
- **Backtest and Results:** OHLCV, trades and liquidity events; megafilter picks the sample by market-cap band.
- **SOL price** for wallet cleanup: onchain simple token price.

Every Coingecko value carries its endpoint, parameters and fetch time, shown on hover, and every block of Coingecko figures is credited "Data by Coingecko API". One gateway caches each endpoint and stays under the plan's rate limit; quota routes have shared daily budgets.

## How Solana is used

Phantom signs every live sale; Jupiter Swap API V2 quotes and builds the swap; the fill is read back from chain. Runs and wallet cleanup are Solana Actions with Blinks. Token-2022 transfer fees are read from the mint. Wallet cleanup builds `CloseAccount` transactions, simulates each one, and has Phantom sign. No custom program; the server never holds a private key.


## Safety

- Every figure carries its source, and agent text may only cite figures as `{{v:id}}` references, checked before it is shown.
- Non-custodial: the server never holds a key; Phantom or the run's wallet signs every live sale.
- Append-only event log: in Supabase the events table allows insert and select only.
- The MCP server is read-only or preview-only.
- Wallet cleanup closes only empty token accounts, including Token-2022 ones, and simulates every transaction first.

## Limits

- Tested on a Redmi Note 10 Pro, a standard Android phone. Seeker testing comes as soon as we have the device.
- Solana, Jupiter and the sell side only. Ticks every 5 minutes; held-back sales and triggers are rechecked about once an hour.
- Backtest figures are estimates; past pool depth is assumed constant where Coingecko has no liquidity events.
- The LP pull alarm shows "check unavailable" on a run's first sale in an untracked pool. Busy pools skip the volume concentration check.
- Schedule obfuscation hides timing from watchers; it does not stop sandwich attacks.
