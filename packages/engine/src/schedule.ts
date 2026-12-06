import { createHmac } from "node:crypto";

/**
 * One seed per tranche for schedule obfuscation: HMAC-SHA256 keyed with STEWARD_SCHEDULE_SECRET over
 * `${runId}:${trancheIndex}`. Without the secret the seeds, and so the moved times, cannot be worked
 * out from the run id. The secret never leaves the server and is never logged.
 */
export function scheduleSeeds(secret: string, runId: string, count: number): Uint8Array[] {
  if (!secret) throw new Error("schedule seeds need a secret");
  return Array.from({ length: count }, (_, i) => new Uint8Array(createHmac("sha256", secret).update(`${runId}:${i}`).digest()));
}
