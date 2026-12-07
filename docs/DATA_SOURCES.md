# Data sources for the LP pull alarm and the volume check

Two guards need data that Steward did not use before: unique trader counts, and liquidity added or removed in the last hour. Before building on them we checked what the Coingecko onchain API returns on the Analyst plan.

Check: `pnpm data-sources` (`scripts/data-sources.ts`). It calls the endpoints below for three pools from the Results set and prints what comes back.

## Result on 6 December 2026, 03:38 UTC

| Pool | `/trades/range`, last 1h | `/trades/range`, last 24h | `/liquidity_events` | Pool snapshot |
|---|---|---|---|---|
| PANGEA (dead band) | 24 trades, 14 unique traders, 1 page | 408 trades, 116 unique traders, 2 pages, complete | Tracked. 50 events with USD amounts, but the newest is 141 hours old: none in the last hour or 24 hours | `reserve_in_usd` and price present |
| ZEUS ($1M to $5M) | 10 trades, 5 unique traders, 1 page | 1,824 trades, 188 unique traders, 7 pages, complete | HTTP 400: "Liquidity events are not tracked for this network or DEX." | present |
| PNUT ($20M to $50M) | 230 trades, 13 unique traders, 1 page | stopped at 10 pages (3,000 trades) covering the last 18.9 hours, 123 unique traders | HTTP 400, not tracked | present |

Notes:

- `/trades/range` takes `from` and `to` as unix seconds (an ISO time with a trailing `Z` is rejected), returns up to 300 trades a page and pages with `meta.next_cursor`. Each trade has `tx_from_address`, so unique traders can be counted.
- `/trades` (latest trades) returns the newest 300 trades only. For a busy pool that is less than two hours.
- `/liquidity_events` is only tracked on some DEXes. Where it is tracked, events can be days apart.

The volume concentration check, run on the same pools at 04:24 UTC the same day (`pnpm data-sources` now prints it):

| Pool | 1h volume against the 24h median hour | 1h unique traders against their median hour | Result |
|---|---|---|---|
| PANGEA | 0.6x | 0.7x (4 against 6, over 24 hours) | clear |
| ZEUS | 0.8x | 0.5x (8 against 16, over 24 hours) | clear |
| PNUT | 0.5x | 0.7x (10 against 14.5, over the 18 hours that 10 pages covered) | clear |

## What each guard uses

### Unique traders (volume check)

- **One fetch:** `/trades/range` for the last 24 hours, following `next_cursor` for up to 10 pages of 300 trades (`dayTrades` in the Coingecko adapter). Both trader figures come from it.
- **Last hour:** distinct `tx_from_address` values in the last 60 minutes. If the 10 pages do not reach back a full hour, the figure is labelled "from the last N trades". (In that case there is also no 24h median, so the check is skipped.)
- **24h median per hour:** unique traders counted per hour, with the median taken over the hours the trades fully cover. If the pages run out before 24 hours, only the hours after the oldest trade returned count. With fewer than 6 covered hours there is no median.
- **24h median hourly volume:** the median volume of the main pool's last 24 full hourly candles (`/ohlcv/hour`), compared with the main pool's last-hour volume (`volume_usd.h1`). When the check flags, the volume share guard measures the tranche against the smaller of last hour volume (all pools) and this median, and a plan made at that moment caps every hour at it.
- **Missing:** the check is skipped. The volume share guard's trail entry says "volume concentration check unavailable" with the reason, and the plan page says the check was skipped. The volume share limit still applies to last hour volume.
- **Busy pools:** 10 pages are 3,000 trades. A pool with more than about 500 trades an hour fills them before 6 full hours, so the check is skipped there. ZEC on 6 December had about 1,550 trades in the last hour, and its 10 pages covered 1 full hour. The check is aimed at thin long-tail pools, where a few wallets can move the hourly volume. In busy pools the volume share limit alone applies.

### Liquidity change (LP pull alarm)

1. **Liquidity events** for the main pool in the last hour: adds and removes with USD amounts, and the number of removes. Only net removal counts.
2. **Fallback, labelled as an estimate:** the change in pool reserve between two snapshots about an hour apart. Each tick saves the main pool's `reserve_in_usd` and token price in the run's event log. The next tick compares them if the earlier snapshot is 45 to 75 minutes old. A price move changes `reserve_in_usd` even when no liquidity moved, so the comparison uses reserve divided by the square root of the token price, which stays the same under price moves in a constant-product pool. In other pool types it is a rough estimate.
3. **Neither:** the trail says "check unavailable" with the reason. The guard never reports a pass it did not check.

"Check unavailable" is shown in the guard trail and the Replay check lights, not hidden. It does not block the sale by itself: the first tick of every run has no earlier snapshot, so blocking would stop every run at its first tranche. The impact, price-gap and volume-share guards still run on every tranche.
