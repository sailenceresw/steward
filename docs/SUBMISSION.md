# Steward: submission text

Long Tail hackathon (Coingecko x Superteam), Trading & Financial Markets track.

- Live demo: https://steward-sigma-lemon.vercel.app (paper mode)
- Code: https://github.com/sailenceresw/steward
- Demo video: link added once recorded

## The problem

A long-tail Solana token's chart price is not what you can sell it for. The chart is the last trade; selling a real position walks down a thin pool. We replayed one week for 14 long-tail tokens: selling a $10,000 bag in one swap would have lost more than half of it in 6 of them, with a median loss of 82%. In the worst two, Jupiter would not quote the full size at all. Portfolio trackers show the chart price, and swap UIs quote one size at one moment. Nobody tells a holder how big the gap is, how long a clean exit takes, or whether the biggest holders are already leaving.

## What Steward does

Steward is an exit desk for long-tail Solana tokens.

1. **Exit report.** For every token in a wallet: marked value next to what it really sells for (live Jupiter quotes at several sizes), days to a clean exit at your impact limit, whether the top ten holders cut their share in the last seven days, security flags, Token-2022 transfer tax, PnL, and the token's creator wallet. Every figure shows its source and fetch time on hover.
2. **Exit plan.** A rule in plain English ("get out of WIF within 3 days, never lose more than 2% to impact", "sell half when it doubles", "trailing stop 20%", "exit if the dev sells") becomes a mandate you confirm. The planner sizes each sale as the smaller of the impact cap and a share of that hour's usual volume, placed in the pool's busiest hours. Triggers can wait for a stop-loss, a take-profit, a trailing stop, the holders leaving or the creator selling; a take-profit ladder sells in steps.
3. **Guarded execution.** Every sale passes eight checks: kill switch, deadline, a Jupiter against Coingecko price check, your price floor, a fresh-quote impact limit, share of last hour's volume, an LP pull alarm (more than 15% of pool depth removed in the last hour), and the holder alarm. Paper mode fills at the live quote; live mode asks Phantom to sign every sale. Each fill is scored in basis points against the same-minute volume-weighted pool price.
4. **The exit kitchen.** A run's event log plays as an order going through a kitchen: counter, pass, head chef, seven guard stations, grill, quality check, handover. Every step is one real event; the 2D version serves reduced motion and browsers without WebGL.
5. **Proof and reach.** A backtest against selling at once and holding, a Results page from a fixed sample, an execution-quality report of a wallet's past swaps, wallet cleanup that closes empty token accounts and returns their rent, Blinks for runs and cleanup, share cards, Telegram alerts, and an MCP server so other agents can use the desk.

Steward doesn't promise a better price. It stops you selling into a pool that can't take the size, and tells you so before you try.

## Built in the hackathon window

The whole project was built during the hackathon, starting 2 December 2026. Highlights in order: the exit report, planner, guard chain and event-sourced runner; the desk interface; Blinks and the Results page; the MCP server; wallet watch and Telegram alerts; whole-wallet exits; price charts; stop-loss triggers; the execution-quality report; shared rate limits and daily budgets; Token-2022 transfer tax; StonkFun launch records and a launch study; take-profit, trailing stops and ladders; wallet cleanup; share cards; the creator-wallet trigger; a Phase 1 check of every feature with smoke tests in CI; and the exit kitchen.

## How Coingecko data is used

Coingecko owns timing and the market; Jupiter is used only as the ground truth for price impact.

- **Holdings and value:** onchain wallet balances and PnL.
- **Where a token trades:** token pools (pool price, 1 hour and 24 hour volume, liquidity) and token info (mint and freeze authority, honeypot flag, creator wallet and its share of supply).
- **Days to exit and scheduling:** hourly pool OHLCV gives each hour's usual volume; the plan sells in the busiest hours and never above a share of them.
- **Holder race:** top holders, then each holder's transfers over seven days.
- **Fill scoring and past swaps:** pool trades by time range give the volume-weighted price of other traders in the same minute; wallet trades feed the execution-quality report and the creator-wallet trigger.
- **Backtest and Results:** OHLCV, trades and liquidity events; megafilter picks the sample by market-cap band.
- **SOL price** for wallet cleanup: onchain simple token price.

Every Coingecko value carries its endpoint, parameters and fetch time, shown on hover, and every block of Coingecko figures is credited "Data by CoinGecko API". One gateway caches each endpoint and stays under the plan's rate limit; quota routes have shared daily budgets.

## How Solana is used

Phantom signs every live sale; Jupiter Swap API V2 quotes and builds the swap; the fill is read back from chain. Runs and wallet cleanup are Solana Actions with Blinks. Token-2022 transfer fees are read from the mint. Wallet cleanup builds `CloseAccount` transactions, simulates each one, and has Phantom sign. No custom program; the server never holds a private key.
