import type { Mandate } from "./types";

/** Specification pattern: one small, testable rule. */
export interface Spec<C> {
  name: string;
  isSatisfiedBy(c: C): boolean;
  explain(c: C): string;
}

export function spec<C>(name: string, test: (c: C) => boolean, explain: (c: C) => string): Spec<C> {
  return { name, isSatisfiedBy: test, explain };
}

export function allOf<C>(specs: Spec<C>[]): (c: C) => { ok: boolean; failures: string[] } {
  return (c) => {
    const failures = specs.filter((s) => !s.isSatisfiedBy(c)).map((s) => `${s.name}: ${s.explain(c)}`);
    return { ok: failures.length === 0, failures };
  };
}

/** Rules a mandate must meet before it can be confirmed. */
export const mandateSpecs: Spec<Mandate>[] = [
  spec("sellFraction", (m) => m.sellFraction > 0 && m.sellFraction <= 1, () => "sell fraction must be above 0 and at most 1"),
  spec("deadline", (m) => m.deadlineHours >= 1 && m.deadlineHours <= 24 * 30, () => "deadline must be between 1 hour and 30 days"),
  spec("impact", (m) => m.maxImpactBps >= 5 && m.maxImpactBps <= 2_000, () => "impact limit must be between 5 and 2000 bps"),
  spec(
    "participation",
    (m) => m.maxParticipationPct > 0 && m.maxParticipationPct <= 50,
    () => "participation must be above 0% and at most 50% of hourly volume",
  ),
  spec("minPrice", (m) => m.minPriceUsd === undefined || m.minPriceUsd > 0, () => "price floor must be positive"),
  spec(
    "trigger",
    (m) => {
      const t = m.trigger;
      if (!t) return true;
      const positive = (v: number | undefined) => v === undefined || (Number.isFinite(v) && v > 0);
      const anyCondition = !!t.priceBelowUsd || !!t.priceAboveUsd || !!t.trailingPct || !!t.onHolderAlarm || !!t.onDevSell;
      return positive(t.priceBelowUsd) && positive(t.priceAboveUsd) && anyCondition;
    },
    () => "a trigger needs a positive price level, a trailing stop, the holder alarm or the creator wallet",
  ),
  spec(
    "trailing",
    (m) => m.trigger?.trailingPct === undefined || (m.trigger.trailingPct >= 1 && m.trigger.trailingPct <= 90),
    () => "a trailing stop must be between 1% and 90% under the high",
  ),
  spec(
    "takeProfitOverStop",
    (m) => !m.trigger?.priceAboveUsd || !m.trigger.priceBelowUsd || m.trigger.priceAboveUsd > m.trigger.priceBelowUsd,
    () => "the take-profit level must sit above the stop-loss level",
  ),
  spec("watch", (m) => !m.trigger || (m.trigger.watchHours >= 1 && m.trigger.watchHours <= 24 * 30), () => "a trigger can be watched for 1 hour to 30 days"),
  spec(
    "floorUnderTrigger",
    (m) =>
      m.minPriceUsd === undefined ||
      ((!m.trigger?.priceBelowUsd || m.minPriceUsd < m.trigger.priceBelowUsd) && (!m.trigger?.priceAboveUsd || m.minPriceUsd < m.trigger.priceAboveUsd)),
    () => "the price floor must sit under the trigger price, or no sale could pass once it fires",
  ),
  spec("mint", (m) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(m.tokenMint), () => "token mint is not a valid Solana address"),
];

export const validateMandate = allOf(mandateSpecs);
