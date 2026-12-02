import { appendFile, mkdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { EventType, StewardEvent } from "@steward/core";
import type { StewardConfig } from "./env";

export type NewEvent = { run_id: string; type: EventType; payload: unknown };

/** Append-only event log. Nothing is ever updated or deleted. */
export interface EventStore {
  readonly kind: "file" | "supabase";
  append(e: NewEvent): Promise<StewardEvent>;
  listRun(runId: string): Promise<StewardEvent[]>;
  listByType(type: EventType, limit?: number): Promise<StewardEvent[]>;
}

let lastTs = 0;
/** Strictly increasing timestamps so events in one run always sort in write order. */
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

export class FileEventStore implements EventStore {
  readonly kind = "file" as const;
  readonly file: string;
  private writing: Promise<void> = Promise.resolve();

  constructor(dir?: string | null) {
    const base = dir ?? (process.env.VERCEL ? "/tmp/steward" : path.join(findRepoRoot(process.cwd()), ".data"));
    this.file = path.join(base, "events.jsonl");
  }

  async append(e: NewEvent): Promise<StewardEvent> {
    const ev: StewardEvent = { id: randomUUID(), run_id: e.run_id, type: e.type, payload: e.payload, created_at: nextTimestamp() };
    const line = JSON.stringify(ev) + "\n";
    this.writing = this.writing.then(async () => {
      await mkdir(path.dirname(this.file), { recursive: true });
      await appendFile(this.file, line, "utf8");
    });
    await this.writing;
    return ev;
  }

  private async all(): Promise<StewardEvent[]> {
    await this.writing;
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

export class SupabaseEventStore implements EventStore {
  readonly kind = "supabase" as const;
  private readonly db: SupabaseClient;

  constructor(url: string, anonKey: string) {
    this.db = createClient(url, anonKey, { auth: { persistSession: false } });
  }

  async append(e: NewEvent): Promise<StewardEvent> {
    const row: StewardEvent = { id: randomUUID(), run_id: e.run_id, type: e.type, payload: e.payload, created_at: nextTimestamp() };
    // Insert only; RLS forbids select-after-insert being required, so we return our own row.
    const { error } = await this.db.from("events").insert(row);
    if (error) throw new Error(`Supabase insert failed: ${error.message}`);
    return row;
  }

  async listRun(runId: string): Promise<StewardEvent[]> {
    const { data, error } = await this.db.from("events").select("*").eq("run_id", runId).order("created_at", { ascending: true });
    if (error) throw new Error(`Supabase select failed: ${error.message}`);
    return (data ?? []) as StewardEvent[];
  }

  async listByType(type: EventType, limit = 200): Promise<StewardEvent[]> {
    const { data, error } = await this.db
      .from("events")
      .select("*")
      .eq("type", type)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw new Error(`Supabase select failed: ${error.message}`);
    return (data ?? []) as StewardEvent[];
  }
}

export function createStore(cfg: StewardConfig): EventStore {
  if (cfg.supabaseUrl && cfg.supabaseAnonKey) return new SupabaseEventStore(cfg.supabaseUrl, cfg.supabaseAnonKey);
  return new FileEventStore(cfg.dataDir);
}
