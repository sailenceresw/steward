import { kitchenSteps, type KitchenStep, type StewardEvent } from "@steward/core";
import aave from "@/data/sample-runs/aave-paper-2026-12-05.json";
import zec from "@/data/sample-runs/zec-paper-2026-12-05.json";

/**
 * Two real paper exits recorded on 5 December 2026 against live Coingecko and Jupiter data, kept
 * as their unchanged event logs so the kitchen can play them on any deployment. Imported only by
 * server components: the browser gets the steps, not the logs.
 */
export type SampleRun = { key: "zec" | "aave"; title: string; note: string; runId: string; steps: KitchenStep[] };

const make = (key: SampleRun["key"], data: { runId: string; events: unknown[] }, title: string, note: string): SampleRun => ({
  key,
  title,
  note,
  runId: data.runId,
  steps: kitchenSteps(data.events as StewardEvent[]),
});

export function sampleRuns(): SampleRun[] {
  return [
    make("zec", zec, "A full exit: ZEC, one portion", "Every check passed, the portion filled at the live Jupiter quote and was scored against the same-minute pool price."),
    make("aave", aave, "A guard at work: AAVE, two portions", "The first portion filled. The second was larger than 10% of the last hour's volume, so the volume-share station held it each time it was checked."),
  ];
}
