import {
  buildHoldingReport,
  checkGrounding,
  makeSource,
  reportTotals,
  sourced,
  type Candle,
  type ExitReport,
  type HoldingInputs,
  type Quote,
} from "@steward/core";
import { exitReportNarration, narrate, runNarration, type Narration } from "@steward/agents";

const AT = "2026-12-01T12:00:00.000Z";

/** A deterministic exit report built through the real core from fixed inputs. */
export function fixtureReport(): ExitReport {
  const src = (e: string) => makeSource("coingecko", e, { fixture: "1" }, AT);
  const jup = makeSource("jupiter", "/swap/v2/order", { fixture: "1" }, AT);
  const holdings = [
    { symbol: "PIPPIN", mint: "Dfh5DzRgSvvCFDoYc2ciTkMrbDfRKybA4SoFbPmApump", price: 0.014, bal: 350_000, depth: 3_000_000 },
    { symbol: "AI16Z", mint: "HeLp6NuQkmYB4pYWo2zYs22mESHXPQYzXbB8n4V98jwC", price: 0.12, bal: 40_000, depth: 400_000 },
    { symbol: "THIN", mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr", price: 0.0004, bal: 9_000_000, depth: 30_000 },
  ].map((h, i) => {
    const qs: Quote[] = [0.001, 0.25, 0.5, 1].map((f) => {
      const tokens = f === 0.001 ? 20 / h.price : h.bal * f;
      const usd = tokens * h.price;
      return { inputMint: h.mint, outputMint: "USDC", inTokens: tokens, outUsd: usd * (1 - Math.min(0.9, usd / h.depth)), jupiterImpactPct: null, router: "metis", feeBps: 0 };
    });
    const candles: Candle[] = [];
    for (let t = 0; t < 168; t++) candles.push([Date.parse(AT) / 1000 - (168 - t) * 3600, h.price, h.price, h.price, h.price, h.depth * 0.02 * (1 + Math.sin(t / 4))]);
    const inp: HoldingInputs = {
      mint: h.mint,
      symbol: h.symbol,
      name: h.symbol,
      decimals: 6,
      coingeckoCoinId: null,
      poolAddress: `POOL${i}`,
      balanceTokens: sourced(h.bal, src("/balances"), `${i}.bal`, { unit: "tokens", label: "Balance" }),
      priceUsd: sourced(h.price, src("/balances"), `${i}.price`, { unit: "price", label: "Price" }),
      markedUsd: sourced(h.bal * h.price, src("/balances"), `${i}.value`, { unit: "usd", label: "Marked value" }),
      quotes: qs.map((q, j) => sourced(q, jup, `${i}.q${j}`, { unit: "usd", label: "Jupiter quote" })),
      ohlcvHourly: sourced(candles, src("/ohlcv"), `${i}.ohlcv`, { label: "Hourly pool candles" }),
      mainPoolH24VolumeUsd: sourced(h.depth * 0.5, src("/pools"), `${i}.v24`, { unit: "usd" }),
      allPoolsH24VolumeUsd: sourced(h.depth * 0.5, src("/pools"), `${i}.v24all`, { unit: "usd" }),
      allPoolsH1VolumeUsd: sourced(h.depth * 0.02, src("/pools"), `${i}.v1`, { unit: "usd" }),
      reserveUsd: sourced(h.depth, src("/pools"), `${i}.res`, { unit: "usd" }),
      holders: sourced(
        [
          { address: `A${i}`, label: null, amount: 1e8, percentage: 10 },
          { address: `B${i}`, label: null, amount: 5e7, percentage: 5 },
        ],
        src("/top_holders"),
        `${i}.holders`,
      ),
      holderNetChange: sourced({ [`A${i}`]: i === 2 ? -4e7 : 1e6 }, src("/wallet_trades"), `${i}.net`),
      excludeAddresses: [],
      security: { mintAuthority: null, freezeAuthority: null, honeypot: null, verified: null, gtScore: null },
      pnl: null,
      errors: [],
    };
    return buildHoldingReport(inp, { maxImpactBps: 200, maxParticipationPct: 10, holderThresholdPp: 2 }, AT);
  });
  return { scanId: "fixture", wallet: "fixture", builtAt: AT, params: { maxImpactBps: 200, maxParticipationPct: 10, holderThresholdPp: 2 }, holdings, skipped: [], totals: reportTotals(holdings, AT), balanceSource: "coingecko" };
}

export type GroundingEval = { cases: number; passed: number; byModel: number; fallbacks: number; failures: string[] };

/** Every narrator output must pass the grounding check: no digit outside a placeholder. */
export async function runGroundingEval(): Promise<GroundingEval> {
  const r = fixtureReport();
  const inputs = [exitReportNarration(r)];
  const v = (x: number, label: string, unit: "tokens" | "usd" | "count" | "bps") => sourced(x, makeSource("steward", "core/run", {}, AT), label, { unit, label });
  inputs.push(
    runNarration({
      symbol: "AI16Z",
      status: "running",
      sold: v(12000, "Tokens sold", "tokens"),
      target: v(40000, "Tokens to sell", "tokens"),
      proceeds: v(1400, "Proceeds", "usd"),
      fills: v(3, "Fills", "count"),
      blocks: v(1, "Guard blocks", "count"),
      avgBenchmarkBps: v(-12, "Average fill vs market", "bps"),
      avgImpactErrorBps: v(8, "Average impact estimate error", "bps"),
    }),
  );
  const res: GroundingEval = { cases: 0, passed: 0, byModel: 0, fallbacks: 0, failures: [] };
  for (const inp of inputs) {
    res.cases++;
    const n: Narration = await narrate(inp);
    const ids = new Set(inp.values.map((x) => x.id));
    const g = checkGrounding(n.text, ids, inp.allowWords);
    if (g.ok) res.passed++;
    else res.failures.push(`${inp.kind}: ${g.errors.join("; ")}`);
    if (n.by === "claude") res.byModel++;
    else res.fallbacks++;
  }
  return res;
}
