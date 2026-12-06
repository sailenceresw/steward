# Steward: demo video script (under 3 minutes)

Record at 1440 x 900 or larger, dark theme, browser zoom 100%. Speak slowly; each block below is timed for about 130 words a minute. Total 2:50.

Before recording:

- Make one real live sale of about $5 with your own wallet on a live run, so step 5 has a real Solana Explorer link. Keep the run page open in a tab.
- Open these tabs in order: the home page, a sample report, the plan page for one token from it, a paper run on its Kitchen view (`/run/<id>?tab=kitchen`), the live run, the Results page.

---

## 1. The problem (0:00 to 0:25)

**Screen:** home page, the hero and the gap chart under it.

**Say:** "On a long-tail Solana token, the chart price is not what you can sell for. The chart is the last trade. Selling a real position walks down a thin pool. We replayed one week for fourteen long-tail tokens: selling ten thousand dollars in one swap would have lost more than half of it in six of them. The median loss was eighty-two percent. Steward is an exit desk for that problem."

## 2. Exit report and the ladder (0:25 to 1:00)

**Screen:** open the sample report. Hover a dotted figure to show its source. Scroll the exit ladder. Then open a token's plan page and show the take-profit ladder card.

**Say:** "Paste any wallet. For every token Steward shows the marked value next to what Jupiter would really pay, how many days a clean exit takes at your impact limit, and whether the top holders are already selling. Every number shows its Coingecko or Jupiter source on hover. If you would rather sell into strength, the ladder sells a share at one and a half, two and three times today's price, with a stop under every rung."

## 3. A plain-English rule becomes a plan (1:00 to 1:30)

**Screen:** on the plan page, pick the example "sell half my … if it rises above …, trailing stop 20%", press Apply, show the filled settings and the schedule.

**Say:** "Or just say it. 'Sell half if it rises above this price, trailing stop twenty percent.' Steward turns the rule into settings you confirm. The planner sizes each sale to the smaller of the impact cap and a share of that hour's usual volume, and places the sales in the pool's busiest hours, from Coingecko's hourly candles."

## 4. A guarded tranche in the Kitchen view (1:30 to 2:05)

**Screen:** the paper run's Kitchen view. Press Play at 2x. Let it reach the eight stations, then the grill and the quality check. Click a station to jump to the Desk log entry.

**Say:** "Here is a real run, played from its event log. The order, the ticket, the head chef's plan. Then eight stations: kill switch, deadline, a price check, your floor, a fresh impact quote, share of last hour's volume, an alarm for liquidity pulled from the pool, and the holder alarm. If the volume looks concentrated in a few wallets, the volume share uses a normal hour instead. Any red light stops the portion and says why; amber means the data was not there. The grill fills it on Jupiter, and the quality check scores it in basis points against everyone else's trades in the same minute. Every step links back to the Desk log."

## 5. A live fill on Solana (2:05 to 2:25)

**Screen:** the live run page: the signed sale, then its Solana Explorer link.

**Say:** "In live mode Phantom signs every sale. Steward never holds a key. Here is a real sale on mainnet, read back from the chain and scored the same way."

(If there is no live sale yet, replace this block with the Blink: "Every run is also a Solana Action. A live run's own wallet can sign the next sale from any Blink client.")

## 6. Results (2:25 to 2:50)

**Screen:** Results page, the summary, then the table with the Naive DCA column and a row note.

**Say:** "Steward doesn't promise a better price. In the six pools where one swap lost most of the bag, the plan refused to dump. Where the pool could take it, the plan landed close to selling in equal hourly slices, within about two percent, and every row says why one side came out ahead. It stops you selling into a pool that can't take the size, and tells you before you try. Data by Coingecko API. Steward."

---

Figures used here come from `apps/web/data/results.json` (generated 6 December 2026) and are the same as the README's first paragraph. If that file is regenerated, update the numbers in blocks 1 and 6.
