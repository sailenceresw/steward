import { ImpactCurve, type CurvePoint } from "./impact";
import { daysToExit, haircutBps, holderRace, realisableValue, volumeProfile } from "./metrics";
import { derive } from "./provenance";
import { applyTransferFee, quoteShowsTax, type TransferFee } from "./tax";
import type { Candle, Holder, Quote, Sourced } from "./types";

export type HoldingInputs = {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  coingeckoCoinId: string | null;
  poolAddress: string | null;
  balanceTokens: Sourced<number>;
  priceUsd: Sourced<number>;
  markedUsd: Sourced<number>;
  quotes: Sourced<Quote>[];
  ohlcvHourly: Sourced<Candle[]> | null;
  mainPoolH24VolumeUsd: Sourced<number> | null;
  allPoolsH24VolumeUsd: Sourced<number> | null;
  allPoolsH1VolumeUsd: Sourced<number> | null;
  reserveUsd: Sourced<number> | null;
  holders: Sourced<Holder[]> | null;
  holderNetChange: Sourced<Record<string, number>> | null;
  excludeAddresses: string[];
  security: {
    mintAuthority: Sourced<string | null> | null;
    freezeAuthority: Sourced<string | null> | null;
    honeypot: Sourced<string | null> | null;
    verified: Sourced<boolean | null> | null;
    gtScore: Sourced<number | null> | null;
  };
  pnl: { realized: Sourced<number | null>; unrealized: Sourced<number | null> } | null;
  /** Token-2022 transfer tax read from the mint. Absent or null when the token charges none. */
  transferFee?: Sourced<TransferFee> | null;
  errors: string[];
};

export type ReportParams = { maxImpactBps: number; maxParticipationPct: number; holderThresholdPp: number };

export type HoldingReport = {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  coingeckoCoinId: string | null;
  poolAddress: string | null;
  values: {
    balance: Sourced<number>;
    price: Sourced<number>;
    marked: Sourced<number>;
    realisable: Sourced<number | null>;
    haircut: Sourced<number | null>;
    impactAtFull: Sourced<number | null>;
    impactCapUsd: Sourced<number | null>;
    daysToExit: Sourced<number | null>;
    dailyCapacityUsd: Sourced<number | null>;
    volume24h: Sourced<number> | null;
    volume1h: Sourced<number> | null;
    reserve: Sourced<number> | null;
    holderShareNow: Sourced<number> | null;
    holderDelta: Sourced<number> | null;
    holderSellers: Sourced<number> | null;
    realizedPnl: Sourced<number | null> | null;
    unrealizedPnl: Sourced<number | null> | null;
    /** Absent on reports built before transfer tax was read. */
    transferTax?: Sourced<number> | null;
  };
  holderAlarm: boolean;
  flags: Array<{ code: string; text: string; valueId?: string }>;
  curve: { refPriceUsd: number; points: CurvePoint[] } | null;
  profile: { hourlyUsd: number[]; busiestHours: number[] } | null;
  evidence: Sourced<unknown>[];
  errors: string[];
  /** Launchpad record when the token came from one Steward reads (StonkFun). Absent on older reports. */
  launch?: LaunchInfo | null;
  /** Transfer tax in force and whether Jupiter's quotes already price it in. Absent on older reports. */
  tax?: TaxModel | null;
  /** The creator wallet Coingecko names, and its share of supply. Absent on older reports. */
  dev?: { address: string; holdingPct: Sourced<number | null> } | null;
};

export type TaxModel = { bps: number; maxFeeTokens: number | null; inQuote: boolean };

export type LaunchInfo = {
  launchpad: "stonkfun";
  status: string;
  onBondingCurve: boolean;
  graduationProgress: number | null;
  createdAt: string | null;
  graduatedAt: string | null;
  quoteSymbol: string | null;
  feeModel: string | null;
  transferFeeBps: number | null;
  /** Id of the sourced launch record in the evidence list. */
  sourceId: string;
};

/** Turns sourced inputs for one holding into the exit report row. Every output names its inputs. */
export function buildHoldingReport(inp: HoldingInputs, params: ReportParams, at: string): HoldingReport {
  const errors = [...inp.errors];
  const quoteValues = inp.quotes.map((q) => q.value);
  let curve: ImpactCurve | null = null;
  try {
    curve = quoteValues.length ? new ImpactCurve(quoteValues) : null;
  } catch {
    errors.push("no priced Jupiter quote for this token");
  }
  const positionTokens = inp.balanceTokens.value;
  const { realisableUsd, fullSizeQuote } = realisableValue(quoteValues, positionTokens);
  const fullQuoteSourced = inp.quotes.find((q) => q.value === fullSizeQuote) ?? null;
  const k = inp.mint;

  const fee = inp.transferFee?.value ?? null;
  const inQuote = fee ? quoteShowsTax(quoteValues, inp.priceUsd.value, fee) : null;
  const taxed = applyTransferFee(realisableUsd, positionTokens, fee, inQuote);

  const realisable = derive("realisableValue", taxed.realisableUsd, [fullQuoteSourced, inp.transferFee], at, {
    unit: "usd",
    label: taxed.method === "subtracted" ? "Realisable value, after transfer tax" : "Realisable value",
    key: k,
  });
  const transferTax =
    fee && inp.transferFee
      ? derive("transferTaxUsd", taxed.taxUsd, [inp.transferFee, fullQuoteSourced], at, {
          unit: "usd",
          label: taxed.method === "already_in_quote" ? "Transfer tax on a full sale (already in Jupiter's quote)" : "Transfer tax on a full sale (subtracted)",
          key: k,
        })
      : null;
  const haircut = derive("haircutBps", haircutBps(inp.markedUsd.value, taxed.realisableUsd), [inp.markedUsd, realisable], at, {
    unit: "bps",
    label: "Haircut vs marked",
    key: k,
  });
  const impactAtFull = derive("impactAt", curve ? curve.impactAt(positionTokens) : null, inp.quotes, at, {
    unit: "bps",
    label: "Impact selling all now",
    key: k,
  });
  const impactCapTokens = curve ? curve.maxTokensForImpact(params.maxImpactBps) : null;
  const impactCapUsd = derive(
    "impactCapUsd",
    curve && impactCapTokens !== null ? impactCapTokens * curve.refPriceUsd : null,
    inp.quotes,
    at,
    { unit: "usd", label: `Largest sale under ${params.maxImpactBps} bps impact`, key: `${k}:${params.maxImpactBps}` },
  );

  let profile: HoldingReport["profile"] = null;
  let dte: Sourced<number | null>;
  let daily: Sourced<number | null>;
  if (inp.ohlcvHourly && inp.ohlcvHourly.value.length > 0 && impactCapUsd.value !== null) {
    const main = inp.mainPoolH24VolumeUsd?.value ?? 0;
    const all = inp.allPoolsH24VolumeUsd?.value ?? 0;
    const scale = main > 0 && all > main ? Math.min(all / main, 5) : 1;
    const vp = volumeProfile(inp.ohlcvHourly.value, scale);
    profile = { hourlyUsd: vp.hourlyUsd, busiestHours: vp.busiestHours };
    const d = daysToExit(inp.markedUsd.value, vp.hourlyUsd, params.maxParticipationPct, impactCapUsd.value);
    const ins = [inp.markedUsd, inp.ohlcvHourly, impactCapUsd, inp.mainPoolH24VolumeUsd, inp.allPoolsH24VolumeUsd];
    dte = derive("daysToExit", Number.isFinite(d.days) ? d.days : null, ins, at, {
      unit: "days",
      label: `Days to exit at ${params.maxImpactBps} bps impact, ${params.maxParticipationPct}% of volume`,
      key: `${k}:${params.maxImpactBps}:${params.maxParticipationPct}`,
    });
    daily = derive("dailyCapacityUsd", d.dailyCapacityUsd, ins, at, { unit: "usd", label: "Sellable per day under both caps", key: k });
  } else {
    dte = derive("daysToExit", null, [inp.markedUsd], at, { unit: "days", label: "Days to exit", key: k });
    daily = derive("dailyCapacityUsd", null, [inp.markedUsd], at, { unit: "usd", label: "Sellable per day", key: k });
    if (!inp.ohlcvHourly) errors.push("no pool volume history, days to exit not computed");
  }

  let holderShareNow: Sourced<number> | null = null;
  let holderDelta: Sourced<number> | null = null;
  let holderSellers: Sourced<number> | null = null;
  let holderAlarm = false;
  if (inp.holders && inp.holderNetChange) {
    const hr = holderRace(inp.holders.value, inp.holderNetChange.value, {
      exclude: new Set(inp.excludeAddresses),
      thresholdPp: params.holderThresholdPp,
    });
    if (hr) {
      const ins = [inp.holders, inp.holderNetChange];
      holderShareNow = derive("holderRace.shareNow", hr.shareNowPct, ins, at, { unit: "pct", label: "Top holders' share now", key: k });
      holderDelta = derive("holderRace.delta", hr.deltaPp, ins, at, { unit: "pp", label: "Top holders' share change, 7 days", key: k });
      holderSellers = derive("holderRace.sellers", hr.sellers, ins, at, { unit: "count", label: "Top holders net selling", key: k });
      holderAlarm = hr.flagged;
    }
  }

  const flags: HoldingReport["flags"] = [];
  const sec = inp.security;
  if (sec.mintAuthority && sec.mintAuthority.value && sec.mintAuthority.value !== "no")
    flags.push({ code: "mint_authority", text: "Mint authority is still set: supply can grow", valueId: sec.mintAuthority.id });
  if (sec.freezeAuthority && sec.freezeAuthority.value && sec.freezeAuthority.value !== "no")
    flags.push({ code: "freeze_authority", text: "Freeze authority is set: accounts can be frozen", valueId: sec.freezeAuthority.id });
  if (sec.honeypot && sec.honeypot.value === "yes")
    flags.push({ code: "honeypot", text: "Flagged as a possible honeypot", valueId: sec.honeypot.id });
  if (holderAlarm && holderDelta) flags.push({ code: "holder_race", text: "Top holders are cutting their share", valueId: holderDelta.id });
  if (fee && transferTax)
    flags.push({
      code: "transfer_tax",
      text: `The token takes a ${fee.bps / 100}% transfer tax from every sale${taxed.method === "already_in_quote" ? "; Jupiter's quote already prices it in" : ", taken off realisable value"}`,
      valueId: transferTax.id,
    });
  if (realisable.value === null) flags.push({ code: "no_route", text: "No Jupiter route for the full position" });
  if (haircut.value !== null && haircut.value > 500)
    flags.push({ code: "thin", text: "Selling all at once loses a large share to impact", valueId: haircut.id });

  const values: HoldingReport["values"] = {
    balance: inp.balanceTokens,
    price: inp.priceUsd,
    marked: inp.markedUsd,
    realisable,
    haircut,
    impactAtFull,
    impactCapUsd,
    daysToExit: dte,
    dailyCapacityUsd: daily,
    volume24h: inp.allPoolsH24VolumeUsd,
    volume1h: inp.allPoolsH1VolumeUsd,
    reserve: inp.reserveUsd,
    holderShareNow,
    holderDelta,
    holderSellers,
    realizedPnl: inp.pnl?.realized ?? null,
    unrealizedPnl: inp.pnl?.unrealized ?? null,
    transferTax,
  };

  const evidence: Sourced<unknown>[] = [
    ...Object.values(values).filter((v): v is Sourced<any> => !!v),
    ...inp.quotes,
    ...(inp.ohlcvHourly ? [{ ...inp.ohlcvHourly, value: `${inp.ohlcvHourly.value.length} hourly candles` }] : []),
    ...Object.values(sec).filter((v): v is Sourced<any> => !!v),
    ...(inp.transferFee ? [inp.transferFee] : []),
  ];

  return {
    mint: inp.mint,
    symbol: inp.symbol,
    name: inp.name,
    decimals: inp.decimals,
    coingeckoCoinId: inp.coingeckoCoinId,
    poolAddress: inp.poolAddress,
    values,
    holderAlarm,
    flags,
    curve: curve ? { refPriceUsd: curve.refPriceUsd, points: curve.points } : null,
    profile,
    evidence,
    errors,
    tax: fee ? { bps: fee.bps, maxFeeTokens: fee.maxFeeTokens, inQuote: inQuote === true } : null,
  };
}

export type ExitReport = {
  scanId: string;
  wallet: string;
  builtAt: string;
  params: ReportParams;
  holdings: HoldingReport[];
  skipped: Array<{ mint: string; symbol: string; reason: string }>;
  totals: { marked: Sourced<number>; realisable: Sourced<number> };
  balanceSource: "coingecko" | "solana_rpc";
};

export function reportTotals(holdings: HoldingReport[], at: string): ExitReport["totals"] {
  const marked = holdings.reduce((a, h) => a + h.values.marked.value, 0);
  const realisable = holdings.reduce((a, h) => a + (h.values.realisable.value ?? 0), 0);
  return {
    marked: derive("sum", marked, holdings.map((h) => h.values.marked), at, { unit: "usd", label: "Total marked value" }),
    realisable: derive("sum", realisable, holdings.map((h) => h.values.realisable), at, {
      unit: "usd",
      label: "Total realisable value",
    }),
  };
}

/** Rebuilds the impact curve stored in a report. */
export function curveFromReport(c: { refPriceUsd: number; points: CurvePoint[] }): ImpactCurve {
  return new ImpactCurve(
    c.points.map((p) => ({ inputMint: "", outputMint: "", inTokens: p.tokens, outUsd: p.outUsd, jupiterImpactPct: null, router: "", feeBps: 0 })),
  );
}
