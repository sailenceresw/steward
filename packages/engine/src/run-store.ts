import { reduceRun, type EventType, type RunState } from "@steward/core";
import { ConflictError, getAdapters } from "@steward/adapters";

export async function loadRun(runId: string): Promise<RunState> {
  const events = await getAdapters().store.listRun(runId);
  if (events.length === 0) throw new Error("Run not found");
  return reduceRun(runId, events);
}

/** For writes that must not be lost (a user action, a confirmed fill): reload and retry on conflict. */
export async function appendLatest(runId: string, type: EventType, payload: (s: RunState) => unknown | null, tries = 5): Promise<RunState> {
  const a = getAdapters();
  for (let i = 0; ; i++) {
    const s = await loadRun(runId);
    const p = payload(s);
    if (p === null) return s;
    try {
      await a.store.append({ run_id: runId, type, payload: p, position: s.version });
      return loadRun(runId);
    } catch (err) {
      if (!(err instanceof ConflictError) || i >= tries - 1) throw err;
    }
  }
}
