import {
  allowanceStatus,
  applyProposal,
  curveFromReport,
  derive,
  effectiveTaxBps,
  fillBenchmarkBps,
  formatValue,
  guardChain,
  isArmed,
  isRunComplete,
  launchCooldown,
  MAX_RETRIES,
  nextDueTranche,
  quoteNetFactor,
  realizedImpactBps,
  SLIPPAGE_CEILING_BPS,
  STOP_LOSS_KINDS,
  slippageFor,
  reduceRun,
  remainingTokens,
  trailPeak,
  devSales,
  triggerDecision,
  watchesPrice,
  watchEndsAt,
  type EventType,
  type FillRecord,
  type GuardContext,
  type PoolSnapshot,
  type RunState,
  type Sourced,
} from "@steward/core";
import { ConflictError, getAdapters, pickMainPool, requiredSigners, signatureOfSignedTransaction, USDC_MINT, type Adapters, type EventStore, type PoolInfo } from "@steward/adapters";
import { supervise } from "@steward/agents";
import { finishedRunIds, previewPlan } from "./plan";
import { flagRevokeNeeded, useAllowance } from "./allowance";
import { appendLatest, loadRun } from "./run-store";
import { holderAlarmNow } from "./report";

export { loadRun };

/**
 * Writes the events of one decision. Each event takes the next position after the state the
 * decision was based on, so if anything else wrote to the run meanwhile (another tick, the kill
 * switch) the store refuses the write and the decision is dropped instead of acting on old state.
 */
class RunWriter {
  private next: number;
  constructor(
    private readonly store: EventStore,
    private readonly runId: string,
    version: number,
  ) {
    this.next = version;
  }
  async append(type: EventType, payload: unknown) {
    const e = await this.store.append({ run_id: this.runId, type, payload, position: this.next });
    this.next++;
    return e;
  }
}


export type TickOutcome = { state: RunState; note: string };

const MIN_TRANCHE_USD = 1;
/** Held-back sales and armed triggers are checked again after this long, whatever the tick interval. */
const RECHECK_MS = 50 * 60_000;
/** A Jupiter transaction can land for about a minute after it is signed. Wait longer than that before building another. */
const SUBMISSION_SETTLE_MS = 120_000;

/** Market snapshot for one tick: pool price and volume from Coingecko, a probe quote from Jupiter. */
async function snapshot(a: Adapters, s: RunState) {
  const ctx = s.context!;
  const mint = s.mandate!.tokenMint;
  const pools = await a.coingecko.tokenPools(mint);
  const main: PoolInfo | undefined = pools.find((p) => p.address === ctx.poolAddress) ?? pickMainPool(pools);
  const at = new Date().toISOString();
  const h1 = derive("sumPools", pools.reduce((x, p) => x + p.volumeH1Usd.value, 0), pools.map((p) => p.volumeH1Usd), at, {
    unit: "usd",
    label: "Volume last hour, all pools",
  });
  const priceChangeH1 = main?.priceChangeH1Pct ?? null;
  const probeTokens = Math.min(Math.max(20 / Math.max(ctx.priceUsd, 1e-12), 0), ctx.positionTokens * 0.25);
  const probe = await a.jupiter.quoteSell(mint, probeTokens, ctx.decimals, "Jupiter probe quote");
  const probePrice = probe ? derive("probePrice", probe.value.outUsd / probe.value.inTokens, [probe], at, { unit: "price", label: "Jupiter price (probe)" }) : null;
  const pool = main ? poolSnapshotOf(main, at) : null;
  return { main, h1, priceChangeH1, probe, probePrice, market: main?.tokenPriceUsd ?? null, pool };
}

/** The main pool's reserve and token price, saved in tick events so the next tick can compare. */
function poolSnapshotOf(main: PoolInfo, at: string): PoolSnapshot | null {
  const reserveUsd = main.reserveUsd.value;
  const priceUsd = main.tokenPriceUsd.value;
  return reserveUsd > 0 && priceUsd > 0 ? { at, reserveUsd, priceUsd, pool: main.address } : null;
}

/** Pool snapshots closer together than this are not saved again on idle ticks. */
const IDLE_SNAPSHOT_MS = 45 * 60_000;

async function benchmark(a: Adapters, pool: string, mint: string, fill: { tokensSold: number; usdReceived: number }, atMs: number, taxBps = 0) {
  for (const windowSeconds of [120, 900]) {
    try {
      // The range end cannot be in the future, and Coingecko indexes trades a minute or two late.
      const trades = await a.coingecko.poolTradesRange(pool, mint, atMs - windowSeconds * 1000, Math.min(atMs + 60_000, Date.now()));
      const b = fillBenchmarkBps(fill, trades.value, taxBps);
      if (b) return { benchmark: { ...b, windowSeconds }, trades };
    } catch {
      // try the wider window
    }
  }
  return { benchmark: null, trades: null };
}

function fillValues(f: Omit<FillRecord, "values">, inputs: Array<Sourced<unknown> | null>, at: string): Sourced<unknown>[] {
  const k = `${f.trancheIndex}:${at}`;
  const out: Sourced<unknown>[] = [
    derive("fill.tokensSold", f.tokensSold, inputs, at, { unit: "tokens", label: "Tokens sold", key: k }),
    derive("fill.usdReceived", f.usdReceived, inputs, at, { unit: "usd", label: "USD received", key: k }),
    derive("fill.price", f.fillPriceUsd, inputs, at, { unit: "price", label: "Fill price", key: k }),
    derive("fill.expectedImpact", f.expectedImpactBps, inputs, at, { unit: "bps", label: "Planned impact", key: k }),
  ];
  if (f.realizedImpactBps !== null) out.push(derive("fill.realizedImpact", f.realizedImpactBps, inputs, at, { unit: "bps", label: "Realised impact", key: k }));
  if (f.benchmark?.taxBps)
    out.push(
      derive("fill.transferTax", f.benchmark.taxBps, inputs, at, { unit: "bps", label: "Transfer tax paid on this sale", key: k }),
      derive("fillBenchmarkExTaxBps", f.benchmark.exTaxBps ?? f.benchmark.bps, inputs, at, { unit: "bps", label: "Fill vs market VWAP, tax added back", key: k }),
    );
  if (f.benchmark)
    out.push(
      derive("fillBenchmarkBps", f.benchmark.bps, inputs, at, {
        unit: "bps",
        label: `Fill vs market VWAP, ${f.benchmark.windowSeconds <= 120 ? "same minute" : `last ${Math.round(f.benchmark.windowSeconds / 60)} minutes`}`,
        key: k,
      }),
    );
  return out;
}

/**
 * One step of the saga for a run. Picks the due tranche, asks the supervisor, applies the
 * tighten-only rule, runs the guard chain, then fills in paper mode or prepares a transaction
 * for the user to sign in live mode. Every decision is written to the event log.
 */
/**
 * One hourly check of an armed run. Writes what it saw. When the trigger fires, plans the exit from
 * the start of this hour at the current pool price, records the new plan with the reason, and goes
 * straight on to the first due sale, which still passes every guard.
 */
async function watchTrigger(runId: string, s: RunState, w: RunWriter, now: string, opts: { force?: boolean }): Promise<TickOutcome> {
  const a = getAdapters();
  const t = s.mandate!.trigger!;
  const done = async (note: string) => ({ state: await loadRun(runId), note });
  const ends = watchEndsAt(s);
  if (ends && Date.parse(now) > Date.parse(ends)) {
    await w.append("run_finished", { at: now, reason: "watch ended without the trigger firing", soldTokens: 0, proceedsUsd: 0 });
    return done("watch ended without the trigger firing");
  }
  const snap = watchesPrice(t) ? await snapshot(a, s) : null;
  const race = t.onHolderAlarm ? await holderAlarmNow(a, s.mandate!.tokenMint).catch(() => null) : null;
  const marketPriceUsd = snap?.market?.value ?? null;
  const peak = t.trailingPct ? await trailingHigh(a, s, marketPriceUsd) : null;
  const dev = t.onDevSell ? await creatorSales(a, s).catch(() => null) : null;
  const obs = {
    marketPriceUsd,
    probePriceUsd: snap?.probePrice?.value ?? null,
    holderFlagged: t.onHolderAlarm ? (race ? race.flagged : null) : null,
    holderDeltaPp: race?.deltaPp ?? null,
    peakUsd: peak?.value ?? null,
    devSale: dev?.sale ?? null,
  };
  const d = triggerDecision(t, obs);
  const values = [snap?.market, snap?.probePrice, peak, dev?.value].filter(Boolean);
  await w.append("tick", { at: now, watch: { ...obs, note: d.reason, values } });
  if (!d.fire) return done(`armed: ${d.reason}`);

  const hourStart = new Date(Math.floor(Date.parse(now) / 3_600_000) * 3_600_000).toISOString();
  const fresh = await previewPlan(s.context!.scanId, s.mandate!, hourStart, { priceUsd: obs.marketPriceUsd ?? undefined, runId }).catch((err: Error) => err);
  if (fresh instanceof Error || fresh.plan.tranches.length === 0) {
    const why = fresh instanceof Error ? fresh.message : "volume is too thin for these limits";
    await w.append("run_finished", { at: now, reason: `trigger fired (${d.reason}) but no exit could be planned: ${why}`, soldTokens: 0, proceedsUsd: 0 });
    return done(`trigger fired but no exit could be planned: ${why}`);
  }
  await w.append("plan_created", { plan: fresh.plan, context: fresh.context, triggered: { at: now, reason: d.reason, ...(d.kind ? { kind: d.kind } : {}), values } });
  // Selling when holders leave is what this trigger asked for, so the holder alarm guard does not pause it again.
  if (t.onHolderAlarm && obs.holderFlagged) {
    await w.append("run_control", { at: now, action: "ack_alarm", by: "trigger" });
  }
  const next = await tickOnce(runId, opts);
  return { state: next.state, note: `trigger fired: ${d.reason}. ${next.note}` };
}

/**
 * The high a trailing stop measures from. Hourly Coingecko closes since arming fill the gaps between
 * checks, so a missed tick does not lose the peak. The candle fetch failing leaves the earlier high,
 * the arming price and the current price.
 */
async function trailingHigh(a: Adapters, s: RunState, nowUsd: number | null): Promise<Sourced<number> | null> {
  const armedMs = Date.parse(s.createdAt ?? "");
  const pool = s.context?.poolAddress;
  let closes: number[] = [];
  let candles: Sourced<unknown> | null = null;
  if (pool && Number.isFinite(armedMs)) {
    const hours = Math.min(1000, Math.max(2, Math.ceil((Date.now() - armedMs) / 3_600_000) + 1));
    const c = await a.coingecko.poolOhlcvHourly(pool, s.mandate!.tokenMint, hours).catch(() => null);
    if (c) {
      candles = c;
      closes = c.value.filter((k) => k[0] * 1000 >= armedMs - 3_600_000).map((k) => k[4]);
    }
  }
  const v = trailPeak(s.lastWatch?.peakUsd ?? null, s.context?.priceUsd ?? null, closes, nowUsd);
  if (v === null) return null;
  return derive("trailPeak", v, candles ? [candles] : [], new Date().toISOString(), { unit: "price", label: "Highest price since armed" });
}

/**
 * What the token's creator wallet sold since the run was armed. Coingecko names the wallet in its
 * token info; its DEX trades since arming come from Coingecko wallet trades. Null when no creator
 * wallet is known, so the trigger cannot fire on a guess.
 */
async function creatorSales(a: Adapters, s: RunState) {
  const mint = s.mandate!.tokenMint;
  const info = await a.coingecko.tokenInfo(mint);
  const wallet = info.developerAddress.value;
  const armedMs = Date.parse(s.createdAt ?? "");
  if (!wallet || !Number.isFinite(armedMs)) return null;
  const trades = await a.coingecko.walletTrades(wallet, armedMs, Date.now(), 2);
  const sale = devSales(trades.value, mint, wallet);
  const at = new Date().toISOString();
  const value = derive("devSales", sale.usd, [info.developerAddress, trades], at, { unit: "usd", label: "Sold by the creator wallet since armed" });
  return { sale, value };
}

export async function tick(runId: string, opts: { force?: boolean } = {}): Promise<TickOutcome> {
  let out: TickOutcome;
  try {
    out = await tickOnce(runId, opts);
  } catch (err) {
    if (!(err instanceof ConflictError)) throw err;
    out = { state: await loadRun(runId), note: "the run changed while this tick was running (another tick or a control), so this tick stopped without acting" };
  }
  // A run that stopped (finished, aborted, deadline) with an allowance in place asks the owner to revoke.
  if (out.state.allowance && !out.state.allowance.revoked && !out.state.allowance.revokeNeeded) out = { ...out, state: await flagRevokeNeeded(runId) };
  return out;
}

async function tickOnce(runId: string, opts: { force?: boolean }): Promise<TickOutcome> {
  const a = getAdapters();
  let s = await loadRun(runId);
  const w = new RunWriter(a.store, runId, s.version);
  const now = new Date().toISOString();
  const done = async (note: string) => ({ state: await loadRun(runId), note });
  if (!s.plan || !s.mandate || !s.context) return { state: s, note: "run has no plan" };
  if (s.finished) return { state: s, note: `run finished: ${s.finished.reason}` };
  if (s.pendingSignature) return { state: s, note: "waiting for the wallet to sign the current tranche" };
  if (s.killSwitch) return { state: s, note: "kill switch is on" };
  if (isArmed(s)) {
    // The scheduler ticks every few minutes; an armed run is still checked about once an hour.
    if (!opts.force && s.lastWatch && Date.parse(now) - Date.parse(s.lastWatch.at) < RECHECK_MS) return { state: s, note: "armed: checked less than an hour ago" };
    return watchTrigger(runId, s, w, now, opts);
  }
  if (s.paused && !opts.force) return { state: s, note: "run is paused" };

  if (Date.parse(now) > Date.parse(s.plan.deadline)) {
    await w.append("run_finished", { at: now, reason: "deadline reached", soldTokens: s.soldTokens, proceedsUsd: s.proceedsUsd });
    return done("deadline reached");
  }
  const t = nextDueTranche(s, now, opts.force);
  // A held-back sale is checked again about an hour later, not on every tick, so its retries still
  // span hours. Waits that do not count as a retry (the launch cooldown) are checked every tick.
  if (t && !opts.force && t.status === "blocked") {
    const last = [...s.guardLog].reverse().find((g) => g.trancheIndex === t.index && !g.result.pass && (g as { countsAsRetry?: boolean }).countsAsRetry !== false);
    if (last && Date.parse(now) - Date.parse(last.at) < RECHECK_MS) return { state: s, note: `sale ${t.index + 1} was held back less than an hour ago; it is checked again about an hour later` };
  }
  if (!t) {
    if (isRunComplete(s)) {
      await w.append("run_finished", { at: now, reason: "all tranches done", soldTokens: s.soldTokens, proceedsUsd: s.proceedsUsd });
      return done("all tranches done");
    }
    // Save a pool snapshot about once an hour, so the LP pull alarm has something to compare with
    // when the next sale comes up.
    if (!s.lastPool || Date.parse(now) - Date.parse(s.lastPool.at) >= IDLE_SNAPSHOT_MS) {
      const pools = await a.coingecko.tokenPools(s.mandate.tokenMint).catch(() => []);
      const main = pools.find((p) => p.address === s.context?.poolAddress) ?? pickMainPool(pools);
      const pool = main ? poolSnapshotOf(main, now) : null;
      if (pool) await w.append("tick", { at: now, idle: true, pool });
    }
    return { state: s, note: "nothing due yet" };
  }
  const early = Date.parse(t.at) > Date.parse(now);
  const snap = await snapshot(a, s);
  // The first write claims this state. A second tick that read the same state fails here.
  await w.append("tick", { at: now, trancheIndex: t.index, early, ...(snap.pool ? { pool: snap.pool } : {}) });

  const m = s.mandate;
  const ctx = s.context;
  const curve = curveFromReport(ctx.curve);
  const remaining = remainingTokens(s);
  const openPlanned = s.tranches.filter((x) => x.status === "pending" || x.status === "blocked").reduce((x, y) => x + y.sizeTokens, 0);
  const holderDelta = ctx.evidence.find((v) => v.source.endpoint === "core/holderRace.delta");
  // Usual volume for the current UTC hour, from the report's volume profile (built from pool candles).
  const candlesValue = ctx.evidence.find((v) => v.label === "Hourly pool candles");
  const typicalUsd = ctx.profileHourlyUsd?.[new Date(now).getUTCHours()] ?? null;
  const typical = derive("volumeProfile.hour", typicalUsd, [candlesValue], now, { unit: "usd", label: "Usual volume for this hour", key: runId });
  const remainingV = derive("remainingTokens", remaining, [], now, { unit: "tokens", label: "Tokens left to sell", key: runId });

  // 1. Supervisor proposes; the tighten-only rule decides what it may change.
  const sup = await supervise({
    symbol: ctx.symbol,
    values: [snap.h1, typical, snap.priceChangeH1, snap.market, snap.probePrice, remainingV, holderDelta].filter((v): v is Sourced<any> => !!v),
    signals: {
      lastHourVolumeUsd: snap.h1.value,
      typicalHourVolumeUsd: typical.value,
      priceChangeH1Pct: snap.priceChangeH1?.value ?? null,
      holderAlarm: ctx.holderAlarm,
      alarmAcknowledged: s.alarmAcknowledged,
      remainingTokens: remaining,
      openPlannedTokens: openPlanned,
      hoursToDeadline: (Date.parse(s.plan.deadline) - Date.parse(now)) / 3_600_000,
    },
    ids: { lastHourVolume: snap.h1.id, typicalHourVolume: typicalUsd ? typical.id : undefined, priceChangeH1: snap.priceChangeH1?.id, holderDelta: holderDelta?.id, remaining: remainingV.id },
  });
  const applied = applyProposal(sup.proposal, {
    mandate: m,
    plannedTokens: t.sizeTokens,
    remainingTokens: remaining,
    maxTokensForImpact: (cap) => curve.maxTokensForImpact(cap),
  });
  const supValues = [snap.h1, typical, snap.priceChangeH1, snap.market, snap.probePrice, remainingV, holderDelta].filter(Boolean);
  await w.append("proposal", { at: now, trancheIndex: t.index, proposal: sup.proposal, applied, by: sup.by, rejected: sup.rejected ?? null, values: supValues });
  if (applied.action === "abort") {
    await w.append("run_finished", { at: now, reason: "aborted by supervisor", soldTokens: s.soldTokens, proceedsUsd: s.proceedsUsd });
    return done("supervisor aborted the run");
  }
  if (applied.action === "pause") return done("supervisor paused this tick");

  // 2. Fresh quote at the size we would actually sell.
  const size = applied.sizeTokens;
  const hasLater = s.tranches.some((x) => x.index > t.index && (x.status === "pending" || x.status === "blocked"));
  // A sale under the minimum is never quoted, so retrying it would only repeat the block until the
  // deadline. Skip it and carry its size forward; when it is the last one, the run can finish.
  if (size * ctx.priceUsd < MIN_TRANCHE_USD) {
    const reason = `sale worth ${formatValue(size * ctx.priceUsd, "usd")} is under the ${formatValue(MIN_TRANCHE_USD, "usd")} minimum`;
    await w.append("guard_blocked", {
      at: now,
      trancheIndex: t.index,
      result: { pass: false, guard: "minSize", reason, action: "block" },
      trail: [{ guard: "minSize", pass: false, detail: reason }],
      skipped: true,
      retries: t.retries + 1,
      sizeTokens: size,
      values: [],
    });
    s = await loadRun(runId);
    if (isRunComplete(s)) await w.append("run_finished", { at: now, reason: "all tranches done", soldTokens: s.soldTokens, proceedsUsd: s.proceedsUsd });
    return done(`${reason}; skipped${hasLater ? " and carried forward" : ""}`);
  }
  // A pool that graduated from the StonkFun bonding curve minutes ago is still settling. Hold the
  // sale until it has traded for 20 minutes, unless a stop-loss fired. Not counted as a retry.
  const cool = launchCooldown({ graduatedAt: ctx.graduatedAt, now, stopLossFired: STOP_LOSS_KINDS.has(s.triggered?.kind ?? "") });
  if (cool.block) {
    await w.append("guard_blocked", {
      at: now,
      trancheIndex: t.index,
      result: { pass: false, guard: "launchCooldown", reason: cool.detail, action: "block" },
      trail: [{ guard: "launchCooldown", pass: false, detail: cool.detail }],
      skipped: false,
      retries: t.retries,
      countsAsRetry: false,
      sizeTokens: size,
      values: [],
    });
    return done("blocked by launchCooldown; will retry next tick");
  }
  const quote = await a.jupiter.quoteSell(m.tokenMint, size, ctx.decimals, "Jupiter quote, this tranche");
  const freshPrice = quote ? quote.value.outUsd / quote.value.inTokens : null;
  const freshImpact = quote && snap.probePrice ? (1 - freshPrice! / snap.probePrice.value) * 10_000 : null;

  // 3. Guard chain. The LP pull alarm compares with the pool snapshot saved before this tick.
  const liq = snap.main ? await a.coingecko.liquidityHour(snap.main, Date.parse(now), s.lastPool) : { hour: { kind: "unavailable" as const, reason: "no Coingecko pool found for this token" }, values: [] };
  // The volume share guard caps last hour volume at the median hour when the volume looks concentrated in few wallets.
  const vol = snap.main
    ? await a.coingecko.volumeHour(snap.main, m.tokenMint, Date.parse(now))
    : { hour: { volumeH1Usd: null, medianHourlyVolumeUsd: null, traders: null, tradersMissing: "no Coingecko pool found for this token" }, values: [] };
  const gctx: GuardContext = {
    mandate: m,
    trancheIndex: t.index,
    sizeTokens: size,
    trancheUsd: quote ? quote.value.outUsd : size * ctx.priceUsd,
    now,
    deadline: s.plan.deadline,
    probePriceUsd: snap.probePrice?.value ?? null,
    marketPriceUsd: snap.market?.value ?? null,
    freshImpactBps: freshImpact,
    lastHourVolumeUsd: snap.h1.value,
    liquidity: liq.hour,
    volume: vol.hour,
    holderAlarm: ctx.holderAlarm,
    alarmAcknowledged: s.alarmAcknowledged,
    killSwitch: s.killSwitch,
    effectiveMaxImpactBps: applied.effectiveMaxImpactBps,
    effectiveMaxParticipationPct: applied.effectiveMaxParticipationPct,
  };
  const { result, trail } = guardChain()(gctx);
  if (!result.pass) {
    // After a few blocks the size moves to the next open tranche. The last tranche has nowhere to
    // carry to, so it keeps retrying each hour until the deadline.
    const skipped = result.action !== "pause" && t.retries + 1 >= MAX_RETRIES && hasLater;
    await w.append("guard_blocked", {
      at: now,
      trancheIndex: t.index,
      result,
      trail,
      skipped,
      retries: t.retries + 1,
      sizeTokens: size,
      values: [snap.market, snap.probePrice, quote, snap.h1, ...liq.values, ...vol.values].filter(Boolean),
    });
    s = await loadRun(runId);
    if (isRunComplete(s)) await w.append("run_finished", { at: now, reason: "all tranches done", soldTokens: s.soldTokens, proceedsUsd: s.proceedsUsd });
    return done(`blocked by ${result.guard}${skipped ? "; tranche skipped and carried forward" : "; will retry next tick"}`);
  }

  // Slippage comes from the fresh quote's own estimate and is refused above the ceiling. Paper mode
  // checks it too, so a paper run holds back the same sales a live one would.
  const slip = slippageFor(quote?.value.slippageBps);
  if (!slip.ok) {
    const skipped = t.retries + 1 >= MAX_RETRIES && hasLater;
    await w.append("guard_blocked", {
      at: now,
      trancheIndex: t.index,
      result: { pass: false, guard: "slippageCeiling", reason: slip.detail, action: "block" },
      trail: [...trail, { guard: "slippageCeiling", pass: false, detail: slip.detail }],
      skipped,
      retries: t.retries + 1,
      sizeTokens: size,
      values: [snap.market, snap.probePrice, quote].filter(Boolean),
    });
    return done(`blocked by slippageCeiling${skipped ? "; tranche skipped and carried forward" : "; will retry next tick"}`);
  }

  // Allowance preview: the executor checks the sale against the onchain allowance and simulates its
  // delegated transfer. A refusal holds the sale like a guard block. The fill below stays a paper fill.
  // Once the executor has stopped (revoke needed or revoked) the run goes on as a plain paper run
  // without it, so a resumed run is not blocked until the owner revokes.
  if (m.mode === "paper" && allowanceStatus(s, now) === "active") {
    const use = await useAllowance(a, s, t.index, size, now);
    if (!use.ok) {
      const skipped = t.retries + 1 >= MAX_RETRIES && hasLater;
      await w.append("guard_blocked", {
        at: now,
        trancheIndex: t.index,
        result: { pass: false, guard: "allowance", reason: use.reason, action: "block" },
        trail: [...trail, { guard: "allowance", pass: false, detail: use.reason }],
        skipped,
        retries: t.retries + 1,
        sizeTokens: size,
        values: [snap.market, snap.probePrice, quote].filter(Boolean),
      });
      return done(`blocked by allowance: ${use.reason}`);
    }
    await w.append("delegation_used", use.payload);
  }

  // 4a. Live mode: build the transaction for the user's wallet to sign. The app never holds a key.
  if (m.mode === "live") {
    if (!a.config.enableLive) return done("live mode is turned off on this server");
    const raw = BigInt(Math.floor(size * 10 ** ctx.decimals)).toString();
    const { order } = await a.jupiter.order({ inputMint: m.tokenMint, outputMint: USDC_MINT, amount: raw, taker: s.wallet, slippageBps: slip.bps });
    // Jupiter echoes the slippage it built the transaction with. Never hand over one above the ceiling.
    if (order.transaction && typeof order.slippageBps === "number" && order.slippageBps > SLIPPAGE_CEILING_BPS) {
      order.errorMessage = `the transaction was built with ${order.slippageBps} bps slippage, over the ${SLIPPAGE_CEILING_BPS} bps ceiling`;
      order.transaction = null;
    }
    if (!order.transaction) {
      // Logged like a guard block so it shows in the run and moves on after the usual retries.
      const reason = `Jupiter could not build the transaction: ${order.errorMessage ?? order.error ?? "unknown error"}`;
      const skipped = t.retries + 1 >= MAX_RETRIES && hasLater;
      await w.append("guard_blocked", {
        at: now,
        trancheIndex: t.index,
        result: { pass: false, guard: "jupiterOrder", reason, action: "block" },
        trail: [...trail, { guard: "jupiterOrder", pass: false, detail: reason }],
        skipped,
        retries: t.retries + 1,
        sizeTokens: size,
        values: [snap.market, snap.probePrice, quote].filter(Boolean),
      });
      return done(`${reason}${skipped ? "; tranche skipped and carried forward" : "; will retry next tick"}`);
    }
    await w.append("tranche_sent", {
      at: now,
      trancheIndex: t.index,
      mode: "live",
      status: "awaiting_signature",
      sizeTokens: size,
      requestId: order.requestId,
      transaction: order.transaction,
      expectedImpactBps: curve.impactAt(size),
      probePriceUsd: snap.probePrice?.value ?? null,
      slippageBps: slip.bps,
      early,
      guardTrail: trail,
    });
    return done("transaction ready for your wallet to sign");
  }

  // 4b. Paper mode: the live quote is the simulated fill.
  const q = quote!;
  await w.append("tranche_sent", { at: now, trancheIndex: t.index, mode: "paper", status: "filled", sizeTokens: size, slippageBps: slip.bps, early, guardTrail: trail, quote: q });
  // A quote that leaves out the transfer tax would make the simulated fill look better than a real one.
  const fillBase = { tokensSold: q.value.inTokens, usdReceived: q.value.outUsd * quoteNetFactor(q.value.inTokens, ctx.tax) };
  const { benchmark: bm, trades } = await benchmark(a, ctx.poolAddress, m.tokenMint, fillBase, Date.parse(now), effectiveTaxBps(fillBase.tokensSold, ctx.tax));
  const fillPriceUsd = fillBase.usdReceived / fillBase.tokensSold;
  const rec: Omit<FillRecord, "values"> = {
    at: now,
    trancheIndex: t.index,
    mode: "paper",
    ...fillBase,
    fillPriceUsd,
    expectedImpactBps: curve.impactAt(size),
    realizedImpactBps: realizedImpactBps(fillPriceUsd, snap.probePrice?.value ?? null),
    benchmark: bm,
  };
  await w.append("fill_recorded", { ...rec, values: fillValues(rec, [q, snap.probePrice, trades], now) });
  s = await loadRun(runId);
  if (isRunComplete(s)) await w.append("run_finished", { at: now, reason: "all tranches done", soldTokens: s.soldTokens, proceedsUsd: s.proceedsUsd });
  return done(`paper fill recorded for tranche ${t.index + 1}`);
}

/** Records a confirmed live fill. Retries on conflict, because a swap that landed must never go unrecorded. */
async function recordLiveFill(runId: string, trancheIndex: number, signature: string, amounts: { tokensSold: number; usdReceived: number; source: string; values: Sourced<unknown>[] }) {
  const a = getAdapters();
  const s0 = await loadRun(runId);
  const p = s0.pendingSignature;
  const now = new Date().toISOString();
  const fillPriceUsd = amounts.tokensSold > 0 ? amounts.usdReceived / amounts.tokensSold : 0;
  const tax = s0.context?.tax ?? null;
  const taxBps = effectiveTaxBps(amounts.tokensSold, tax);
  const { benchmark: bm, trades } = await benchmark(a, s0.context!.poolAddress, s0.mandate!.tokenMint, amounts, Date.parse(now), taxBps);
  const rec: Omit<FillRecord, "values"> = {
    at: now,
    trancheIndex,
    mode: "live",
    tokensSold: amounts.tokensSold,
    usdReceived: amounts.usdReceived,
    fillPriceUsd,
    expectedImpactBps: p?.expectedImpactBps ?? 0,
    // A probe quote that left the tax out would count the tax the swap paid as impact.
    realizedImpactBps: ((r) => (r === null || !tax || tax.inQuote ? r : r - taxBps))(realizedImpactBps(fillPriceUsd, p?.probePriceUsd ?? null)),
    benchmark: bm,
    signature,
  };
  const payload = { ...rec, source: amounts.source, values: [...fillValues(rec, [trades, ...amounts.values], now), ...amounts.values] };
  await appendLatest(runId, "fill_recorded", (s) => (s.fills.some((f) => f.signature === signature) ? null : payload));
  await appendLatest(runId, "run_finished", (s) =>
    !s.finished && isRunComplete(s) ? { at: now, reason: "all tranches done", soldTokens: s.soldTokens, proceedsUsd: s.proceedsUsd } : null,
  );
  return loadRun(runId);
}

async function readFillFromChain(a: Adapters, signature: string, owner: string, mint: string, attempts: number) {
  for (let i = 0; i < attempts; i++) {
    const chain = await a.solana.readFill(signature, owner, mint).catch(() => null);
    if (chain) return chain;
    if (i < attempts - 1) await new Promise((r) => setTimeout(r, 2000));
  }
  return null;
}

/**
 * Live mode, step 1: rebuilds the waiting tranche right before the user signs. Jupiter
 * transactions expire within a minute or two, and the guards should judge the market as it is
 * now, not when the cron prepared the tranche.
 */
/**
 * Looks on chain for the swap behind the last submission. With a known signature that is one
 * lookup. A Blink hands the transaction to the wallet, so its signature is unknown until the wallet
 * reports it; then the wallet's own transactions since the handout are checked for a sale of the mint.
 */
async function findSubmittedFill(a: Adapters, s: RunState, sub: NonNullable<RunState["lastSubmission"]>, attempts: number) {
  const mint = s.mandate!.tokenMint;
  if (sub.signature) {
    const chain = await readFillFromChain(a, sub.signature, s.wallet, mint, attempts);
    return chain ? { signature: sub.signature, chain } : null;
  }
  const sigs = await a.solana.recentSignatures(s.wallet, Date.parse(sub.at) - 5_000).catch(() => []);
  for (const sig of sigs) {
    const chain = await a.solana.readFill(sig, s.wallet, mint).catch(() => null);
    if (chain?.ok && chain.tokensSold > 0) return { signature: sig, chain };
  }
  return null;
}

export async function prepareLive(runId: string): Promise<TickOutcome> {
  const a = getAdapters();
  if (!a.config.enableLive) throw new Error("Live mode is turned off on this server");
  const s = await loadRun(runId);
  if (s.mandate?.mode !== "live") throw new Error("This is a paper run");
  if (s.finished) throw new Error("This run has finished");
  if (s.killSwitch) throw new Error("The kill switch is on. Resume the run first.");
  const sub = s.lastSubmission;
  if (s.pendingSignature && sub && sub.trancheIndex === s.pendingSignature.trancheIndex) {
    // The last signed transaction for this tranche was never confirmed. Check the chain first.
    const found = await findSubmittedFill(a, s, sub, 1);
    if (found?.chain.ok && found.chain.tokensSold > 0) {
      const { chain, signature } = found;
      const state = await recordLiveFill(runId, sub.trancheIndex, signature, { tokensSold: chain.tokensSold, usdReceived: chain.usdcReceived, source: "solana getTransaction", values: chain.values });
      return { state, note: `the earlier swap did land (${signature}); it is now recorded` };
    }
    const wait = SUBMISSION_SETTLE_MS - (Date.now() - Date.parse(sub.at));
    if (wait > 0) throw new Error(`The last swap was sent ${Math.round((Date.now() - Date.parse(sub.at)) / 1000)} seconds ago and could still land. Try again in ${Math.ceil(wait / 1000)} seconds.`);
  }
  if (s.pendingSignature) await appendLatest(runId, "run_control", (x) => (x.pendingSignature ? { at: new Date().toISOString(), action: "cancel_signature", reason: "rebuilt before signing" } : null));
  return tick(runId, { force: true });
}

/** Live mode, step 2: takes the transaction signed in the user's wallet, lands it through Jupiter, reads the fill from chain. */
export async function confirmLive(runId: string, signedTransaction: string): Promise<TickOutcome> {
  const a = getAdapters();
  const s = await loadRun(runId);
  const p = s.pendingSignature;
  if (!p || !s.mandate || !s.context) throw new Error("No tranche is waiting for a signature");
  const signature = signatureOfSignedTransaction(signedTransaction);
  const now = new Date().toISOString();
  // Record the submission before sending it. A second submit of the same state fails here, and
  // if the request below times out the signature is known and can be checked on chain later.
  try {
    await a.store.append({ run_id: runId, type: "tick", payload: { at: now, trancheIndex: p.trancheIndex, submitting: true, signature, requestId: p.requestId }, position: s.version });
  } catch (err) {
    if (err instanceof ConflictError) throw new Error("This tranche is already being sent. Refresh the page to see the result.");
    throw err;
  }

  let ex: Awaited<ReturnType<typeof a.jupiter.execute>> | null = null;
  let sendError: string | null = null;
  try {
    ex = await a.jupiter.execute(signedTransaction, p.requestId);
  } catch (err) {
    sendError = (err as Error).message;
  }

  const landedSig = ex?.signature ?? signature;
  const chain = ex?.status === "Failed" ? null : await readFillFromChain(a, landedSig, s.wallet, s.mandate.tokenMint, 6);
  if (chain?.ok && chain.tokensSold > 0) {
    const state = await recordLiveFill(runId, p.trancheIndex, landedSig, { tokensSold: chain.tokensSold, usdReceived: chain.usdcReceived, source: "solana getTransaction", values: chain.values });
    return { state, note: `live fill confirmed: ${landedSig}` };
  }
  if (ex?.status === "Success") {
    const tokensSold = Number(ex.inputAmountResult ?? 0) / 10 ** s.context.decimals;
    const usdReceived = Number(ex.outputAmountResult ?? 0) / 1e6;
    const state = await recordLiveFill(runId, p.trancheIndex, landedSig, { tokensSold, usdReceived, source: "jupiter execute", values: [] });
    return { state, note: `live fill confirmed by Jupiter: ${landedSig}` };
  }
  if (ex?.status === "Failed" || chain?.ok === false) {
    const reason = `swap failed: ${ex?.error ?? ex?.code ?? "transaction error on chain"}`;
    const state = await appendLatest(runId, "run_control", (x) => (x.pendingSignature ? { at: new Date().toISOString(), action: "cancel_signature", reason } : null));
    return { state, note: reason };
  }
  // Unknown: the request failed and the chain does not show the swap yet. Keep the tranche
  // waiting; the next attempt checks the chain again before building a new transaction.
  return { state: await loadRun(runId), note: `could not confirm the swap yet (${sendError ?? "no answer from Jupiter"}). Steward will check the chain again before preparing another transaction.` };
}

/**
 * Builds the next live tranche for a Blink. Only the run's own wallet may ask, and only when that
 * wallet alone can sign the order (no Jupiter co-signature), because the wallet sends it itself.
 * The handout is recorded first, so the app will not build the same tranche again while it can land.
 */
export async function issueBlink(runId: string, account: string): Promise<{ transaction: string; trancheIndex: number; sizeTokens: number; symbol: string } | { note: string }> {
  const a = getAdapters();
  const s0 = await loadRun(runId);
  if (!s0.mandate) throw new Error("Run not found");
  if (account !== s0.wallet) throw new Error("Only the wallet this run sells from can sign its tranches.");
  const prepared = await prepareLive(runId);
  const p = prepared.state.pendingSignature;
  if (!p) return { note: prepared.note ?? "No tranche is ready to sign." };
  if (requiredSigners(p.transaction) !== 1) throw new Error("This order needs a second signature from Jupiter, so it can only be signed in the Steward app.");
  const s = await loadRun(runId);
  try {
    await a.store.append({ run_id: runId, type: "tick", payload: { at: new Date().toISOString(), trancheIndex: p.trancheIndex, submitting: true, blink: true, requestId: p.requestId }, position: s.version });
  } catch (err) {
    if (err instanceof ConflictError) throw new Error("This tranche changed while it was being prepared. Try again.");
    throw err;
  }
  return { transaction: p.transaction, trancheIndex: p.trancheIndex, sizeTokens: p.sizeTokens, symbol: s.context?.symbol ?? "" };
}

/** Called by the Blink client after the wallet sent the transaction. Records the fill once the chain shows it. */
export async function confirmBlink(runId: string, account: string, signature: string): Promise<TickOutcome> {
  const a = getAdapters();
  const s = await loadRun(runId);
  if (!s.mandate) throw new Error("Run not found");
  if (account !== s.wallet) throw new Error("Only the wallet this run sells from can confirm its tranches.");
  const index = s.lastSubmission?.trancheIndex ?? s.pendingSignature?.trancheIndex;
  if (index === undefined) return { state: s, note: "Nothing was waiting for this signature." };
  const chain = await readFillFromChain(a, signature, s.wallet, s.mandate.tokenMint, 6);
  if (chain?.ok && chain.tokensSold > 0) {
    const state = await recordLiveFill(runId, index, signature, { tokensSold: chain.tokensSold, usdReceived: chain.usdcReceived, source: "solana getTransaction", values: chain.values });
    return { state, note: `live fill confirmed: ${signature}` };
  }
  if (chain && !chain.ok) return { state: s, note: "The swap failed on chain. Nothing was sold; the tranche can be signed again in two minutes." };
  return { state: s, note: "The swap is not on chain yet. Steward checks the wallet again before building another transaction." };
}

export async function control(runId: string, action: "kill" | "resume" | "ack_alarm" | "cancel_signature" | "finish"): Promise<RunState> {
  const now = new Date().toISOString();
  if (action === "finish") {
    const s = await appendLatest(runId, "run_finished", (x) => (x.finished ? null : { at: now, reason: "stopped by user", soldTokens: x.soldTokens, proceedsUsd: x.proceedsUsd }));
    return s.allowance && !s.allowance.revoked && !s.allowance.revokeNeeded ? flagRevokeNeeded(runId) : s;
  }
  if (action === "cancel_signature") {
    const s = await loadRun(runId);
    const sub = s.lastSubmission;
    if (s.pendingSignature && sub && sub.trancheIndex === s.pendingSignature.trancheIndex && Date.now() - Date.parse(sub.at) < SUBMISSION_SETTLE_MS)
      throw new Error("A signed swap for this tranche was sent less than two minutes ago and could still land. Wait before skipping it.");
  }
  const s = await appendLatest(runId, "run_control", () => ({ at: now, action }));
  // The kill switch stops the executor at once; the owner is asked to revoke.
  return s.allowance && !s.allowance.revoked && !s.allowance.revokeNeeded ? flagRevokeNeeded(runId) : s;
}

/** Scheduled job (every 5 minutes): ticks every run that is not finished, however old. */
export async function tickAll(
  wrap: (runId: string, fn: () => Promise<TickOutcome>) => Promise<TickOutcome> = (_id, fn) => fn(),
): Promise<Array<{ runId: string; note: string }>> {
  const store = getAdapters().store;
  const [created, finished] = await Promise.all([store.listSummaries("plan_created", 20_000, {}), finishedRunIds()]);
  const out: Array<{ runId: string; note: string }> = [];
  for (const e of created) {
    if (finished.has(e.run_id)) continue;
    try {
      out.push({ runId: e.run_id, note: (await wrap(e.run_id, () => tick(e.run_id))).note });
    } catch (err) {
      out.push({ runId: e.run_id, note: `error: ${(err as Error).message}` });
    }
  }
  return out;
}
