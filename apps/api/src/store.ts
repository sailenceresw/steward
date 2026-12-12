import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname } from "node:path";
import type { ExitRow, Mandate, Quote, Tranche } from "@steward-pocket/desk";
import type { StewardEvent } from "@steward/core";
import type { LiquidityHour, VolumeHour } from "./checks";
import type { LaunchStage } from "./coingecko";
import type { TaxOnSale } from "./tax";
import type { WatchState } from "./trigger";

export type TrancheState = Tranche & {
  status: "pending" | "signed" | "blocked";
  signature?: string;
  paper: boolean;
  paperFillUsd?: number;
  blockReason?: string;
  alertedDue?: boolean;
  alertedBlock?: string;
  /** What the sale would bring at the last check that passed. The fill is recorded at this. Missing until then. */
  checkedOutUsd?: number;
  /** The sale as it last passed the checks, handed to the wallet. A signature is recorded as this sale, whatever the market did since. */
  cleared?: { sizeTokens: number; expectedOutUsd: number; expectedImpactBps: number } | null;
};

/** The market as read for the checks before a sale. The plan's own figures stay on the run. */
export type RunMarket = {
  at: string;
  row: Pick<ExitRow, "priceUsd" | "volumeH1Usd" | "holder" | "impactSource">;
  quotes: Quote[];
  liquidity: LiquidityHour;
  volume: VolumeHour | null;
  tax: TaxOnSale | null;
};

export type RunRecord = {
  id: string;
  wallet: string;
  mode: "judge" | "live";
  rule: string;
  defaultsUsed: string[];
  mandate: Mandate;
  row: ExitRow;
  quotes: Quote[];
  hourlyUsd: number[];
  decimals: number;
  liquidity: LiquidityHour;
  /** Inputs to the volume concentration check when the run was planned. Missing on runs from before it. */
  volume?: VolumeHour | null;
  /** Set when the rule has a trigger. Tranches stay empty until it fires, then the exit is planned from that moment. */
  watch?: WatchState | null;
  tranches: TrancheState[];
  deadline: string;
  /** Tokens the plan could not fit before the deadline. Missing on older runs. */
  shortfallTokens?: number;
  /** Launch stage when planned, with the StonkFun graduation time the launch cooldown reads. Missing on older runs. */
  launch?: LaunchStage | null;
  /** "unavailable" when StonkFun did not answer at planning time. */
  launchCheck?: "stonkfun" | "none" | "unavailable";
  /** Token-2022 transfer tax each sale pays. Null for none; missing on older runs. */
  tax?: TaxOnSale | null;
  createdAt: string;
  acknowledgedHolder: boolean;
  killed: boolean;
  lastRefreshAt: string;
  /** Read again before each check. Missing until the first check after planning. */
  market?: RunMarket;
  volumeAssumed: boolean;
  /** What happened to the run, in core's StewardEvent shape, oldest first. The replay reads it. Missing on older runs. */
  events?: StewardEvent[];
};

export type AlertRecord = {
  id: string;
  wallet: string;
  runId: string;
  /** "fired": a trigger fired and the first sale is planned for later. It opens the run without the wallet prompt. */
  kind: "due" | "blocked" | "fired";
  title: string;
  body: string;
  createdAt: string;
};

export type DeviceRecord = { wallet: string; pushToken: string; updatedAt: string };

export type NonceRecord = { nonce: string; wallet: string; message: string; expires: number; used: boolean };

export type PerkRecord = { wallet: string; mints: string[]; until: number };

export type Db = {
  runs: RunRecord[];
  alerts: AlertRecord[];
  devices: DeviceRecord[];
  nonces: NonceRecord[];
  perks: PerkRecord[];
  budgetDay: string;
  budgetUsed: number;
};

export function emptyDb(): Db {
  return { runs: [], alerts: [], devices: [], nonces: [], perks: [], budgetDay: "", budgetUsed: 0 };
}

export type Store = {
  read(): Db;
  update(fn: (db: Db) => void): Db;
};

export function memoryStore(seed: Db = emptyDb()): Store {
  let db = structuredClone(seed);
  return {
    read: () => db,
    update: (fn) => {
      const next = structuredClone(db);
      fn(next);
      db = next;
      return db;
    },
  };
}

export function fileStore(file: string): Store {
  const load = (): Db => {
    if (!existsSync(file)) return emptyDb();
    try {
      return { ...emptyDb(), ...JSON.parse(readFileSync(file, "utf8")) };
    } catch {
      return emptyDb();
    }
  };
  let db = load();
  const save = () => {
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(db));
    } catch (err) {
      // A free Render disk disappears on restart. Keep serving from memory if the write fails.
      console.error(`Steward store was not written (${file}): ${err instanceof Error ? err.message : "write failed"}`);
    }
  };
  return {
    read: () => db,
    update: (fn) => {
      fn(db);
      save();
      return db;
    },
  };
}

export function utcDay(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}
