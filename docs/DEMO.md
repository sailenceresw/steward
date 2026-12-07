# Three-minute demo

**Demo video:** placeholder — the link is not recorded yet. Put the URL here when the cut exists: `DEMO_VIDEO_URL`.

Record this on an Android phone or an emulator with the Solana Mobile Fake Wallet (`com.solana.mobilewalletadapter.fakewallet`), on devnet. Start the proxy first (`npm start` in `apps/api`) and leave the app proxy at `http://10.0.2.2:8787` on an emulator, or `http://<your LAN IP>:8787` on a phone. With `COINGECKO_API_KEY` the book is live. Without a key, say that the three tokens are a labelled sample, not live CoinGecko.

The story is one memecoin whose pool is draining.

0:00 A thin pool is already losing depth. Open Steward, connect the Fake Wallet, leave the cluster on devnet. The banner says judge mode: paper fills, a real devnet signature. If the wallet has no SOL, tap **Request 1 devnet SOL**. On 7 Dec 2026 the public faucets answered HTTP 410, so the screen keeps the address and points at [faucet.solana.com](https://faucet.solana.com). A missing `.skr` name is a line of text, not a crash.

0:25 Book. Quoted value next to what a sale of that size clears. On the sample book, THIN is quoted at $10,000 and would clear about $2,857. SLOW carries a ▼: harder to sell than the quote. Point at **On-chain data provided by** and the GeckoTerminal lockup, and **Data by Coingecko API**.

0:50 The phone buzzes. Pin THIN. Its row already says how much depth the liquidity events removed. Set a liquidity-drop alert at 15% and a size to prefill. The notification is **THIN alert**: "The top pool is being drained," with the percent under it. The same sentence is on the Alerts tab. Nothing is signed.

1:20 Tap the notification. It opens Sell for that mint with the size filled in. It does not open the wallet.

1:40 Tax preview. Enter the Section 104 pool (tokens and cost in pounds) and pounds per dollar. The chunk line shows the gain, the estimate of tax, and what is left of the £3,000 allowance. It says **estimate, not tax advice**. Same-day and 30-day matching are warnings.

2:05 Ladder sell. Three chunks against one sale. The saving is an upper bound, because each chunk is priced as if it were the only sale. Tap **Sign this memo** once. The Fake Wallet asks you to approve a devnet memo, `Steward|judge|THIN|c0|<size>|paper`. The token balance does not move. Stop after one chunk if you want.

2:35 Dust. Open **Clean up**. Tap **Create one demo dust account**. Refresh, select the new account, and **Burn and close selected**. The rent comes back to the wallet. This also needs devnet SOL for the fee. Token-2022 accounts with extensions stay closed-off, with a reason.

Keep it under three minutes. CALM is the clean signature if you want a guard that passes. THIN is the pool that is draining, and it is also the guard example: an exit plan on THIN stops on the LP-pull check before the wallet opens.
