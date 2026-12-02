export default function About() {
  const rows: Array<[string, string]> = [
    ["Marked value", "Coingecko wallet balances (/onchain/wallets/{address}/balances): balance times Coingecko onchain price."],
    ["Realisable value", "Jupiter Swap API V2 quote for selling the full position into USDC, right now."],
    ["Impact curve", "Jupiter quotes at a small probe size, a quarter, half and all of the position. Impact at each size is the shortfall of the average fill price against the probe price."],
    ["Days to exit", "Each hour can take the smaller of the impact-capped size and your share of that hour's usual volume. Usual volume per hour comes from seven days of hourly pool candles (Coingecko pool OHLCV), scaled to the token's volume across all its pools."],
    ["Holder race", "Coingecko top holders, minus pool and LP accounts. For each of the top ten, their token transfers in and out over seven days (Coingecko wallet transfers, which include swaps and moves to exchanges) rebuild their holding a week ago. The flag trips when their combined share fell by more than two percentage points."],
    ["Exit plan", "The planner fills the busiest hours before the deadline first, each tranche under both caps, and reports any shortfall."],
    ["Guard chain", "Before every tranche: kill switch, deadline, price gap between Jupiter and Coingecko (blocks above 200 bps), price floor, fresh-quote impact, share of last hour's volume, holder alarm (pauses)."],
    ["Fill score", "Fill price against the volume-weighted price of pool trades in the same minute (Coingecko trades by time range), in signed bps."],
    ["Backtest", "Today's Jupiter impact curve, scaled by pool depth rebuilt from Coingecko liquidity events, replayed against historical hourly volume and trades. Always labelled as an estimate."],
  ];
  return (
    <div className="max-w-3xl space-y-5">
      <h1 className="text-xl font-semibold">Where every number comes from</h1>
      <p className="text-sm text-muted">
        All maths runs in a deterministic core with unit tests. The four Claude agents only translate your rule, choose extra data, propose a step, and write
        text. None of them types a number: text uses placeholders that are filled from the event log, and a check rejects any digit outside one.
      </p>
      <div className="card divide-y divide-line">
        {rows.map(([k, v]) => (
          <div key={k} className="grid gap-1 p-4 sm:grid-cols-[180px_1fr]">
            <div className="text-sm font-semibold">{k}</div>
            <div className="text-sm text-muted">{v}</div>
          </div>
        ))}
      </div>
      <p className="text-sm text-muted">
        Paper mode is the default: live Jupiter quotes, simulated fills, no keys. Live mode asks Phantom to sign each tranche; Jupiter lands the swap and the fill is read back from
        the chain.
      </p>
    </div>
  );
}
