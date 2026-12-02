import {
  applyProposal,
  curveFromReport,
  derive,
  fillBenchmarkBps,
  guardChain,
  isRunComplete,
  MAX_RETRIES,
  nextDueTranche,
  realizedImpactBps,
  reduceRun,
  remainingTokens,
  sourced,
  type FillRecord,
  type GuardContext,
  type RunState,
  type Sourced,
} from "@steward/core";
import { getAdapters, pickMainPool, type Adapters, type PoolInfo } from "@steward/adapters";
import { supervise } from "@steward/agents";

export async function loadRun(runId: string): Promise<RunState> {
  const events = await getAdapters().store.listRun(runId);
  if (events.length === 0) throw new Error("Run not found");
  return reduceRun(runId, events);
}

export type TickOutcome = { state: RunState; note: string };

const MIN_TRANCHE_USD = 1;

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
  return { main, h1, priceChangeH1, probe, probePrice, market: main?.tokenPriceUsd ?? null };
}

async function benchmark(a: Adapters, pool: string, mint: string, fill: { tokensSold: number; usdReceived: number }, atMs: number) {
  for (const windowSeconds of [120, 900]) {
    try {
      // The range end cannot be in the future, and Coingecko indexes trades a minute or two late.
      const trades = await a.coingecko.poolTradesRange(pool, mint, atMs - windowSeconds * 1000, Math.min(atMs + 60_000, Date.now()));
      const b = fillBenchmarkBps(fill, trades.value);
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
export async function tick(runId: string, opts: { force?: boolean } = {}): Promise<TickOutcome> {
  const a = getAdapters();
  let s = await loadRun(runId);
  const now = new Date().toISOString();
  const done = async (note: string) => ({ state: await loadRun(runId), note });
  if (!s.plan || !s.mandate || !s.context) return { state: s, note: "run has no plan" };
  if (s.finished) return { state: s, note: `run finished: ${s.finished.reason}` };
  if (s.pendingSignature) return { state: s, note: "waiting for the wallet to sign the current tranche" };
  if (s.killSwitch) return { state: s, note: "kill switch is on" };
  if (s.paused && !opts.force) return { state: s, note: "run is paused" };

  if (Date.parse(now) > Date.parse(s.plan.deadline)) {
    await a.store.append({ run_id: runId, type: "run_finished", payload: { at: now, reason: "deadline reached", soldTokens: s.soldTokens, proceedsUsd: s.proceedsUsd } });
    return done("deadline reached");
  }
  const t = nextDueTranche(s, now, opts.force);
  if (!t) {
    if (isRunComplete(s)) {
      await a.store.append({ run_id: runId, type: "run_finished", payload: { at: now, reason: "all tranches done", soldTokens: s.soldTokens, proceedsUsd: s.proceedsUsd } });
      return done("all tranches done");
    }
    await a.store.append({ run_id: runId, type: "tick", payload: { at: now, note: "nothing due" } });
    return done("nothing due yet");
  }
  const early = Date.parse(t.at) > Date.parse(now);
  await a.store.append({ run_id: runId, type: "tick", payload: { at: now, trancheIndex: t.index, early } });

  const m = s.mandate;
  const ctx = s.context;
  const curve = curveFromReport(ctx.curve);
  const snap = await snapshot(a, s);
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
  await a.store.append({
    run_id: runId,
    type: "proposal",
    payload: { at: now, trancheIndex: t.index, proposal: sup.proposal, applied, by: sup.by, rejected: sup.rejected ?? null, values: supValues },
  });
  if (applied.action === "abort") {
    await a.store.append({ run_id: runId, type: "run_finished", payload: { at: now, reason: "aborted by supervisor", soldTokens: s.soldTokens, proceedsUsd: s.proceedsUsd } });
    return done("supervisor aborted the run");
  }
  if (applied.action === "pause") return done("supervisor paused this tick");

  // 2. Fresh quote at the size we would actually sell.
  const size = applied.sizeTokens;
  const quote = size * ctx.priceUsd >= MIN_TRANCHE_USD ? await a.jupiter.quoteSell(m.tokenMint, size, ctx.decimals, "Jupiter quote, this tranche") : null;
  const freshPrice = quote ? quote.value.outUsd / quote.value.inTokens : null;
  const freshImpact = quote && snap.probePrice ? (1 - freshPrice! / snap.probePrice.value) * 10_000 : null;

  // 3. Guard chain.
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
    const hasLater = s.tranches.some((x) => x.index > t.index && (x.status === "pending" || x.status === "blocked"));
    const skipped = result.action !== "pause" && t.retries + 1 >= MAX_RETRIES && hasLater;
    await a.store.append({
      run_id: runId,
      type: "guard_blocked",
      payload: { at: now, trancheIndex: t.index, result, trail, skipped, retries: t.retries + 1, sizeTokens: size, values: [snap.market, snap.probePrice, quote, snap.h1].filter(Boolean) },
    });
    s = await loadRun(runId);
    if (isRunComplete(s))
      await a.store.append({ run_id: runId, type: "run_finished", payload: { at: now, reason: "all tranches done", soldTokens: s.soldTokens, proceedsUsd: s.proceedsUsd } });
    return done(`blocked by ${result.guard}${skipped ? "; tranche skipped and carried forward" : "; will retry next tick"}`);
  }

  // 4a. Live mode: build the transaction for the user's wallet to sign. The app never holds a key.
  if (m.mode === "live") {
    if (!a.config.enableLive) return done("live mode is turned off on this server");
    const raw = BigInt(Math.floor(size * 10 ** ctx.decimals)).toString();
    const { order } = await a.jupiter.order({ inputMint: m.tokenMint, outputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", amount: raw, taker: s.wallet });
    if (!order.transaction) return done(`Jupiter could not build the transaction: ${order.errorMessage ?? order.error ?? "unknown error"}`);
    await a.store.append({
      run_id: runId,
      type: "tranche_sent",
      payload: {
        at: now,
        trancheIndex: t.index,
        mode: "live",
        status: "awaiting_signature",
        sizeTokens: size,
        requestId: order.requestId,
        transaction: order.transaction,
        expectedImpactBps: curve.impactAt(size),
        probePriceUsd: snap.probePrice?.value ?? null,
        early,
        guardTrail: trail,
      },
    });
    return done("transaction ready for your wallet to sign");
  }

  // 4b. Paper mode: the live quote is the simulated fill.
  const q = quote!;
  await a.store.append({ run_id: runId, type: "tranche_sent", payload: { at: now, trancheIndex: t.index, mode: "paper", status: "filled", sizeTokens: size, early, guardTrail: trail, quote: q } });
  const fillBase = { tokensSold: q.value.inTokens, usdReceived: q.value.outUsd };
  const { benchmark: bm, trades } = await benchmark(a, ctx.poolAddress, m.tokenMint, fillBase, Date.parse(now));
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
  await a.store.append({ run_id: runId, type: "fill_recorded", payload: { ...rec, values: fillValues(rec, [q, snap.probePrice, trades], now) } });
  s = await loadRun(runId);
  if (isRunComplete(s))
    await a.store.append({ run_id: runId, type: "run_finished", payload: { at: now, reason: "all tranches done", soldTokens: s.soldTokens, proceedsUsd: s.proceedsUsd } });
  return done(`paper fill recorded for tranche ${t.index + 1}`);
}

/** Live mode: takes the transaction signed in the user's wallet, lands it through Jupiter, reads the fill from chain. */
export async function confirmLive(runId: string, signedTransaction: string): Promise<TickOutcome> {
  const a = getAdapters();
  const s = await loadRun(runId);
  const p = s.pendingSignature;
  if (!p || !s.mandate || !s.context) throw new Error("No tranche is waiting for a signature");
  const now = new Date().toISOString();
  const ex = await a.jupiter.execute(signedTransaction, p.requestId);
  if (ex.status !== "Success" || !ex.signature) {
    await a.store.append({ run_id: runId, type: "run_control", payload: { at: now, action: "cancel_signature", reason: `Jupiter execute failed: ${ex.error ?? ex.code}` } });
    return { state: await loadRun(runId), note: `swap failed: ${ex.error ?? ex.code}` };
  }
  let chain = null;
  for (let i = 0; i < 6 && !chain; i++) {
    chain = await a.solana.readFill(ex.signature, s.wallet, s.mandate.tokenMint).catch(() => null);
    if (!chain) await new Promise((r) => setTimeout(r, 2000));
  }
  const tokensSold = chain?.tokensSold ?? Number(ex.inputAmountResult ?? 0) / 10 ** s.context.decimals;
  const usdReceived = chain?.usdcReceived ?? Number(ex.outputAmountResult ?? 0) / 1e6;
  const fillPriceUsd = tokensSold > 0 ? usdReceived / tokensSold : 0;
  const { benchmark: bm, trades } = await benchmark(a, s.context.poolAddress, s.mandate.tokenMint, { tokensSold, usdReceived }, Date.parse(now));
  const rec: Omit<FillRecord, "values"> = {
    at: now,
    trancheIndex: p.trancheIndex,
    mode: "live",
    tokensSold,
    usdReceived,
    fillPriceUsd,
    expectedImpactBps: p.expectedImpactBps,
    realizedImpactBps: realizedImpactBps(fillPriceUsd, p.probePriceUsd),
    benchmark: bm,
    signature: ex.signature,
  };
  await a.store.append({
    run_id: runId,
    type: "fill_recorded",
    payload: { ...rec, source: chain ? "solana getTransaction" : "jupiter execute", values: [...fillValues(rec, [trades, ...(chain?.values ?? [])], now), ...(chain?.values ?? [])] },
  });
  const after = await loadRun(runId);
  if (isRunComplete(after))
    await a.store.append({ run_id: runId, type: "run_finished", payload: { at: now, reason: "all tranches done", soldTokens: after.soldTokens, proceedsUsd: after.proceedsUsd } });
  return { state: await loadRun(runId), note: `live fill confirmed: ${ex.signature}` };
}

export async function control(runId: string, action: "kill" | "resume" | "ack_alarm" | "cancel_signature" | "finish"): Promise<RunState> {
  const a = getAdapters();
  const s = await loadRun(runId);
  const now = new Date().toISOString();
  if (action === "finish") {
    if (!s.finished) await a.store.append({ run_id: runId, type: "run_finished", payload: { at: now, reason: "stopped by user", soldTokens: s.soldTokens, proceedsUsd: s.proceedsUsd } });
  } else {
    await a.store.append({ run_id: runId, type: "run_control", payload: { at: now, action } });
  }
  return loadRun(runId);
}

/** Hourly job: ticks every run that is not finished. */
export async function tickAll(): Promise<Array<{ runId: string; note: string }>> {
  const store = getAdapters().store;
  const created = await store.listByType("plan_created", 500);
  const finished = new Set((await store.listByType("run_finished", 5000)).map((e) => e.run_id));
  const out: Array<{ runId: string; note: string }> = [];
  for (const e of created) {
    if (finished.has(e.run_id)) continue;
    try {
      out.push({ runId: e.run_id, note: (await tick(e.run_id)).note });
    } catch (err) {
      out.push({ runId: e.run_id, note: `error: ${(err as Error).message}` });
    }
  }
  return out;
}
