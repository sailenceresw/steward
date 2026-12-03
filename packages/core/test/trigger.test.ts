import { describe, expect, it } from "vitest";
import { triggerDecision, validateMandate, type Mandate } from "../src";

const base: Mandate = { tokenMint: "9nXDunV8eNvYSVys7JSBkm2hz9Q79Q3EYeko19srVeMC", sellFraction: 1, deadlineHours: 6, maxImpactBps: 200, maxParticipationPct: 10, mode: "paper" };
const obs = { marketPriceUsd: 0.9, probePriceUsd: 0.95, holderFlagged: false, holderDeltaPp: -0.5 };

describe("exit triggers", () => {
  it("fires on price only when both the pool price and the Jupiter quote are under the level", () => {
    const t = { priceBelowUsd: 1, watchHours: 24 };
    expect(triggerDecision(t, obs).fire).toBe(true);
    expect(triggerDecision(t, { ...obs, probePriceUsd: 1.01 }).fire).toBe(false);
    expect(triggerDecision(t, { ...obs, probePriceUsd: null }).fire).toBe(false);
    expect(triggerDecision(t, { ...obs, marketPriceUsd: null }).reason).toContain("could not be read");
  });

  it("fires on the holder alarm, and never on an unknown holder check", () => {
    const t = { onHolderAlarm: true, watchHours: 24 };
    expect(triggerDecision(t, { ...obs, holderFlagged: true, holderDeltaPp: -3.2 })).toEqual({ fire: true, reason: "top holders cut their share by 3.20 pp in seven days" });
    expect(triggerDecision(t, { ...obs, holderFlagged: null }).fire).toBe(false);
  });

  it("rejects empty triggers, bad watch windows and a floor above the trigger", () => {
    expect(validateMandate({ ...base, trigger: { watchHours: 24 } }).ok).toBe(false);
    expect(validateMandate({ ...base, trigger: { priceBelowUsd: 1, watchHours: 0 } }).ok).toBe(false);
    expect(validateMandate({ ...base, minPriceUsd: 1.2, trigger: { priceBelowUsd: 1, watchHours: 24 } }).ok).toBe(false);
    expect(validateMandate({ ...base, minPriceUsd: 0.5, trigger: { priceBelowUsd: 1, onHolderAlarm: true, watchHours: 24 } }).ok).toBe(true);
  });
});
