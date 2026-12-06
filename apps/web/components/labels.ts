export const GUARD_NAMES: Record<string, string> = {
  killSwitch: "Kill switch",
  deadline: "Deadline",
  priceGap: "Price check",
  minPrice: "Price floor",
  impactCap: "Impact limit",
  participationCap: "Volume share",
  lpPull: "LP pull alarm",
  holderAlarm: "Holder alarm",
};

/** Reasons a sale can be held back outside the eight checks. */
export const OTHER_BLOCKS: Record<string, string> = { minSize: "Under $1", jupiterOrder: "Jupiter order failed", slippageCeiling: "Slippage ceiling", launchCooldown: "Launch cooldown", allowance: "Allowance check" };

export const blockName = (g: string) => GUARD_NAMES[g] ?? OTHER_BLOCKS[g] ?? g;

export const ACTIONS: Record<string, string> = { continue: "Continue", slow: "Slow down", speed_up: "Speed up", pause: "Pause", abort: "Abort" };

export const CONTROLS: Record<string, string> = { kill: "Kill switch pulled", resume: "Resumed", ack_alarm: "Holder alarm acknowledged", cancel_signature: "Signature cancelled" };

/** Short relative time for feeds. */
export function ago(iso: string, now = Date.now()) {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}
