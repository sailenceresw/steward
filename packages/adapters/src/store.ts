import { appendFile, mkdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { EventType, StewardEvent } from "@steward/core";
import type { StewardConfig } from "./env";

/**
 * `position` is the event's place in its run. When it is set, the store refuses a second event
 * at the same position, so two writers that read the same state cannot both act on it.
 */
export type NewEvent = { run_id: string; type: EventType; payload: unknown; position?: number };

/** Another writer added an event to this run first. Reload the run and decide again. */
export class ConflictError extends Error {
  constructor(runId: string, position: number) {
    super(`run ${runId} changed while this update was being made (position ${position} is taken)`);
    this.name = "ConflictError";
  }
}

/** Append-only event log. Nothing is ever updated or deleted. */
export interface EventStore {
  readonly kind: "file" | "supabase";
  append(e: NewEvent): Promise<StewardEvent>;
  listRun(runId: string): Promise<StewardEvent[]>;
  listByType(type: EventType, limit?: number): Promise<StewardEvent[]>;
}

let lastTs = 0;
/** Strictly increasing timestamps within one process. */
function nextTimestamp(): string {
  const now = Math.max(Date.now(), lastTs + 1);
  lastTs = now;
  return new Date(now).toISOString();
}

function findRepoRoot(start: string): string {
  let dir = start;
  for (let i = 0; i < 6; i++) {
    if (existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return start;
}

/** Local store for development and the scripts. One process writes it, so a promise chain is the lock. */
export class FileEventStore implements EventStore {
  readonly kind = "file" as const;
  readonly file: string;
  private writing: Promise<unknown> = Promise.resolve();

  constructor(dir?: string | null) {
    const base = dir ?? (process.env.VERCEL ? "/tmp/steward" : path.join(findRepoRoot(process.cwd()), ".data"));
    this.file = path.join(base, "events.jsonl");
  }

  async append(e: NewEvent): Promise<StewardEvent> {
    const step = this.writing.then(async () => {
      if (e.position !== undefined) {
        const taken = (await this.read()).some((x) => x.run_id === e.run_id && x.position === e.position);
        if (taken) throw new ConflictError(e.run_id, e.position);
      }
      const ev: StewardEvent = { id: randomUUID(), run_id: e.run_id, type: e.type, payload: e.payload, created_at: nextTimestamp(), position: e.position ?? null };
      await mkdir(path.dirname(this.file), { recursive: true });
      await appendFile(this.file, JSON.stringify(ev) + "\n", "utf8");
      return ev;
    });
    // A refused write must not block the writes queued behind it.
    this.writing = step.catch(() => undefined);
    return step;
  }

  private async read(): Promise<StewardEvent[]> {
    if (!existsSync(this.file)) return [];
    const text = await readFile(this.file, "utf8");
    const out: StewardEvent[] = [];
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        out.push(JSON.parse(line));
      } catch {
        // A torn last line from a crash is skipped, never rewritten.
      }
    }
    return out;
  }

  private async all(): Promise<StewardEvent[]> {
    await this.writing;
    return this.read();
  }

  async listRun(runId: string): Promise<StewardEvent[]> {
    return (await this.all()).filter((e) => e.run_id === runId);
  }

  async listByType(type: EventType, limit = 200): Promise<StewardEvent[]> {
    return (await this.all())
      .filter((e) => e.type === type)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit);
  }
}

/** Supabase returns at most this many rows per request, so longer reads are paged. */
const PAGE = 1000;

export class SupabaseEventStore implements EventStore {
  readonly kind = "supabase" as const;
  private readonly db: SupabaseClient;

  /** Use the service role key. It stays on the server; the table grants nothing to anon. */
  constructor(url: string, key: string) {
    this.db = createClient(url, key, { auth: { persistSession: false } });
  }

  async append(e: NewEvent): Promise<StewardEvent> {
    // The database sets created_at, so order does not depend on any one server's clock.
    const row = { id: randomUUID(), run_id: e.run_id, type: e.type, payload: e.payload, position: e.position ?? null };
    const { data, error } = await this.db.from("events").insert(row).select("created_at").single();
    if (error) {
      if (error.code === "23505" && e.position !== undefined) throw new ConflictError(e.run_id, e.position);
      throw new Error(`Supabase insert failed: ${error.message}`);
    }
    return { ...row, created_at: (data as { created_at: string }).created_at };
  }

  async listRun(runId: string): Promise<StewardEvent[]> {
    const out: StewardEvent[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.db
        .from("events")
        .select("*")
        .eq("run_id", runId)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw new Error(`Supabase select failed: ${error.message}`);
      out.push(...((data ?? []) as StewardEvent[]));
      if (!data || data.length < PAGE) return out;
    }
  }

  async listByType(type: EventType, limit = 200): Promise<StewardEvent[]> {
    const out: StewardEvent[] = [];
    for (let from = 0; from < limit; from += PAGE) {
      const to = Math.min(from + PAGE, limit) - 1;
      const { data, error } = await this.db.from("events").select("*").eq("type", type).order("created_at", { ascending: false }).range(from, to);
      if (error) throw new Error(`Supabase select failed: ${error.message}`);
      out.push(...((data ?? []) as StewardEvent[]));
      if (!data || data.length < to - from + 1) break;
    }
    return out;
  }
}

export function createStore(cfg: StewardConfig): EventStore {
  if (cfg.supabaseUrl && cfg.supabaseKey) return new SupabaseEventStore(cfg.supabaseUrl, cfg.supabaseKey);
  return new FileEventStore(cfg.dataDir);
}
