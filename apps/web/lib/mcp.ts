import { formatValue, isArmed, publicRunState, watchEndsAt, type ExitReport, type HoldingReport, type RunState, type Sourced } from "@steward/core";
import { parseIntent } from "@steward/agents";
import { briefForWallet, buildExecutionReport, buildExitReport, getReport, listRuns, loadRun, previewPlan, previewWalletExit, recentReports } from "@steward/engine";
import results from "@/data/results.json";
import { SOLANA_ADDRESS } from "./api";

/** A figure as an agent sees it: the value, a readable form, and where it came from. */
function fig(v: Sourced<unknown> | null | undefined) {
  if (!v || v.value === null || v.value === undefined) return null;
  return {
    value: v.value,
    text: formatValue(v.value as number, v.unit),
    label: v.label ?? null,
    source: `${v.source.provider} ${v.source.endpoint}`,
    fetchedAt: v.source.fetchedAt,
    ...(v.estimate ? { estimate: true } : {}),
  };
}

function holding(h: HoldingReport) {
  const v = h.values;
  return {
    symbol: h.symbol,
    name: h.name,
    mint: h.mint,
    pool: h.poolAddress,
    markedUsd: fig(v.marked),
    sellsForAtOnceUsd: fig(v.realisable),
    haircutBps: fig(v.haircut),
    impactSellingAllNowBps: fig(v.impactAtFull),
    daysToCleanExit: fig(v.daysToExit),
    dailyCapacityUsd: fig(v.dailyCapacityUsd),
    topHolderShareChange7dPp: fig(v.holderDelta),
    topHoldersSelling: fig(v.holderSellers),
    holderAlarm: h.holderAlarm,
    flags: h.flags.map((f) => f.code),
  };
}

function report(r: ExitReport) {
  return {
    scanId: r.scanId,
    wallet: r.wallet,
    builtAt: r.builtAt,
    limits: { maxImpactBps: r.params.maxImpactBps, maxParticipationPct: r.params.maxParticipationPct },
    totals: { markedUsd: fig(r.totals.marked), sellsForAtOnceUsd: fig(r.totals.realisable) },
    holdings: r.holdings.map(holding),
    notChecked: r.skipped.map((s) => ({ symbol: s.symbol, mint: s.mint, reason: s.reason })),
    link: `/report/${r.scanId}`,
  };
}

function run(s: RunState) {
  return {
    runId: s.runId,
    symbol: s.context?.symbol ?? null,
    wallet: s.wallet,
    rule: s.ruleText,
    mandate: s.mandate,
    trigger: s.mandate?.trigger ? { armed: isArmed(s), watchEndsAt: watchEndsAt(s), firedAt: s.triggered?.at ?? null, firedBecause: s.triggered?.reason ?? null, lastCheck: s.lastWatch } : null,
    status: s.finished ? `finished: ${s.finished.reason}` : s.killSwitch ? "stopped by kill switch" : isArmed(s) ? "armed, waiting for the trigger" : s.pendingSignature ? "waiting for a signature" : s.paused ? "paused" : "running",
    targetTokens: s.plan?.targetTokens ?? null,
    soldTokens: s.soldTokens,
    proceedsUsd: s.proceedsUsd,
    tranches: s.tranches.map((t) => ({ index: t.index, at: t.at, plannedTokens: t.plannedTokens, sizeTokens: t.sizeTokens, status: t.status })),
    fills: s.fills.map((f) => ({ at: f.at, tranche: f.trancheIndex, mode: f.mode, tokensSold: f.tokensSold, usdReceived: f.usdReceived, vsMarketBps: f.benchmark?.bps ?? null, signature: f.signature ?? null })),
    heldBack: s.guardLog.filter((g) => !g.result.pass).map((g) => ({ at: g.at, tranche: g.trancheIndex, check: (g.result as { guard: string }).guard, reason: (g.result as { reason: string }).reason })),
    supervisor: s.proposals.map((p) => ({ at: p.at, tranche: p.trancheIndex, action: p.applied?.action ?? p.proposal.action, by: p.by })),
    link: `/run/${s.runId}`,
  };
}

type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** Tools that spend Jupiter or Coingecko quota count against a tighter limit. */
  heavy?: boolean;
  call: (args: Record<string, unknown>) => Promise<unknown>;
};

const str = (v: unknown, name: string) => {
  if (typeof v !== "string" || !v.trim()) throw new Error(`${name} is required`);
  return v.trim();
};

export const TOOLS: Tool[] = [
  {
    name: "build_exit_report",
    title: "Build an exit report",
    description:
      "Checks every long-tail token in a Solana wallet: what each position really sells for on Jupiter at full size, the haircut against the chart price, days to a clean exit at the impact and volume limits, and whether the top holders are selling. Slow: one to two minutes. Returns a scanId for the other tools.",
    inputSchema: {
      type: "object",
      properties: {
        wallet: { type: "string", description: "Solana wallet address" },
        maxImpactPct: { type: "number", description: "Largest price impact allowed per sale, percent. Default 2." },
        maxVolumeSharePct: { type: "number", description: "Largest share of an hour's volume per sale, percent. Default 10." },
      },
      required: ["wallet"],
    },
    heavy: true,
    call: async (a) => {
      const wallet = str(a.wallet, "wallet");
      if (!SOLANA_ADDRESS.test(wallet)) throw new Error("wallet is not a Solana address");
      const r = await buildExitReport(wallet, {
        params: { maxImpactBps: Math.round((Number(a.maxImpactPct) || 2) * 100), maxParticipationPct: Number(a.maxVolumeSharePct) || 10 },
        maxHoldings: 6,
      });
      return report(r);
    },
  },
  {
    name: "get_exit_report",
    title: "Get a stored exit report",
    description: "Returns a stored exit report by scanId. Every figure carries its source endpoint and fetch time.",
    inputSchema: { type: "object", properties: { scanId: { type: "string" } }, required: ["scanId"] },
    call: async (a) => {
      const r = await getReport(str(a.scanId, "scanId"));
      if (!r) throw new Error("No report with that scanId");
      return report(r);
    },
  },
  {
    name: "list_recent",
    title: "List recent reports and runs",
    description: "The latest exit reports and exit runs on this Steward desk.",
    inputSchema: { type: "object", properties: {} },
    call: async () => ({ reports: await recentReports(10), runs: await listRuns(10) }),
  },
  {
    name: "preview_exit_plan",
    title: "Preview an exit plan",
    description:
      "Turns a plain-English exit rule for one token in a stored report (for example 'get out within 3 days, never lose more than 2% to impact') into a mandate, then plans the tranches: each sale sized to the impact cap and a share of that hour's usual volume, in the pool's busiest hours. A rule can also wait for a trigger: a stop-loss ('sell within 6 hours if it drops below $0.002'), a take-profit ('sell half when it doubles', 'take profit at $2'), a trailing stop ('trailing stop 20%') or the top holders selling ('exit if the whales start selling'); then the plan shown is the one that would run if it fired now. Nothing is started.",
    inputSchema: {
      type: "object",
      properties: {
        scanId: { type: "string" },
        mint: { type: "string", description: "Token mint from the report" },
        rule: { type: "string", description: "The exit rule in plain English" },
      },
      required: ["scanId", "mint", "rule"],
    },
    call: async (a) => {
      const scanId = str(a.scanId, "scanId");
      const mint = str(a.mint, "mint");
      const rule = str(a.rule, "rule").slice(0, 500);
      const r = await getReport(scanId);
      if (!r) throw new Error("No report with that scanId");
      const intent = await parseIntent(rule, { holdings: r.holdings.map((h) => ({ symbol: h.symbol, mint: h.mint, priceUsd: h.values.price.value as number })), selectedMint: mint });
      if (intent.kind === "question") return { needsAnswer: intent.question, parsedBy: intent.by };
      const mandate = { ...intent.mandate, tokenMint: mint, mode: "paper" as const };
      const p = await previewPlan(scanId, mandate);
      return {
        mandate,
        defaultsUsed: intent.defaultsUsed,
        parsedBy: intent.by,
        targetTokens: p.plan.targetTokens,
        plannedTokens: p.plan.plannedTokens,
        shortfallTokens: p.plan.shortfallTokens,
        deadline: p.plan.deadline,
        tranches: p.plan.tranches.map((t) => ({ index: t.index, at: t.at, sizeTokens: t.sizeTokens, expectedImpactBps: t.expectedImpactBps })),
        startIt: `/plan/${scanId}/${mint}`,
      };
    },
  },
  {
    name: "preview_wallet_exit",
    title: "Preview a whole-wallet exit",
    description:
      "Plans an exit across every token in a stored report (or the mints given) with one deadline and one set of limits. Tokens whose top holders are selling, or with an active mint or freeze authority, go first with half the deadline; the rest follow, slowest exits first. Returns the order, the reason for each position, sales, coverage by the deadline and expected proceeds. Nothing is started.",
    inputSchema: {
      type: "object",
      properties: {
        scanId: { type: "string" },
        mints: { type: "array", items: { type: "string" }, description: "Optional subset of token mints" },
        deadlineHours: { type: "number", description: "Default 72" },
        maxImpactPct: { type: "number", description: "Default 2" },
        maxVolumeSharePct: { type: "number", description: "Default 10" },
        sellFraction: { type: "number", description: "Share of each position to sell, 0 to 1. Default 1" },
      },
      required: ["scanId"],
    },
    call: async (a) =>
      previewWalletExit({
        scanId: str(a.scanId, "scanId"),
        mints: Array.isArray(a.mints) ? (a.mints as unknown[]).filter((m): m is string => typeof m === "string").slice(0, 12) : undefined,
        deadlineHours: Math.min(720, Math.max(1, Math.round(Number(a.deadlineHours) || 72))),
        maxImpactBps: Math.min(1000, Math.max(10, Math.round((Number(a.maxImpactPct) || 2) * 100))),
        maxParticipationPct: Math.min(50, Math.max(1, Number(a.maxVolumeSharePct) || 10)),
        sellFraction: Math.min(1, Math.max(0.01, Number(a.sellFraction) || 1)),
      }),
  },
  {
    name: "run_status",
    title: "Get an exit run",
    description: "A run's progress: tranches, fills scored against the same-minute pool price, sales held back by the eight checks, and supervisor decisions.",
    inputSchema: { type: "object", properties: { runId: { type: "string" } }, required: ["runId"] },
    call: async (a) => {
      const s = await loadRun(str(a.runId, "runId"));
      if (!s.mandate) throw new Error("No run with that runId");
      // Upcoming sale times show as their planned hour, as on the public run page.
      return run(publicRunState(s, new Date().toISOString()));
    },
  },
  {
    name: "weekly_brief",
    title: "What changed in a wallet's exit picture",
    description:
      "Compares the two latest stored exit reports for a Solana wallet: paper value against what selling everything would bring, as a share, now and before, and for each token whether the top holders started or stopped selling, whether selling at once got much costlier, and whether a clean exit got slower or disappeared. Tokens new or no longer held are listed. Uses stored reports only, so it is instant and spends no API quota; build a fresh report first for an up-to-date comparison.",
    inputSchema: { type: "object", properties: { wallet: { type: "string", description: "Solana wallet address" } }, required: ["wallet"] },
    call: async (a) => {
      const wallet = str(a.wallet, "wallet");
      if (!SOLANA_ADDRESS.test(wallet)) throw new Error("wallet is not a Solana address");
      const r = await briefForWallet(wallet, "", false);
      if (!r) throw new Error("No stored exit report for this wallet. Call build_exit_report first.");
      return r.brief;
    },
  },
  {
    name: "execution_report",
    title: "What a wallet's swaps cost",
    description:
      "Scores the largest (up to 50) of a Solana wallet's swaps in long-tail tokens over the last 30 days against the market: each swap's price against the volume-weighted price of every other trade in the same pool from two minutes before to one minute after it (fifteen minutes when that is empty). Returns the cost per swap in bps and USD, totals, the median, the worst swap and the tokens that leaked the most. Swaps with no nearby trades are listed as unpriced. Reads Coingecko only; takes about ten seconds.",
    inputSchema: { type: "object", properties: { wallet: { type: "string", description: "Solana wallet address" } }, required: ["wallet"] },
    heavy: true,
    call: async (a) => {
      const wallet = str(a.wallet, "wallet");
      if (!SOLANA_ADDRESS.test(wallet)) throw new Error("wallet is not a Solana address");
      const r = await buildExecutionReport(wallet);
      return {
        wallet: r.wallet,
        window: { from: r.from, to: r.to, truncated: r.truncated, tradesRead: r.tradesRead },
        totals: r.totals,
        byToken: r.byToken,
        swaps: r.rows.map((x) => ({
          at: new Date(x.ts * 1000).toISOString(),
          tx: x.txHash,
          token: x.symbol,
          mint: x.mint,
          side: x.side,
          volumeUsd: x.volumeUsd,
          priceUsd: x.priceUsd,
          marketPriceUsd: x.marketPriceUsd,
          marketTrades: x.tradeCount,
          windowSeconds: x.windowSeconds,
          costBps: x.costBps,
          costUsd: x.costUsd,
        })),
        unpriced: r.unpriced.map((u) => ({ tx: u.txHash, token: u.symbol, side: u.side, reason: u.reason })),
        notChecked: r.notChecked,
        link: `/execution/${r.wallet}`,
      };
    },
  },
  {
    name: "backtest_results",
    title: "Backtest results",
    description:
      "Steward's backtest of a fixed sample of long-tail Solana tokens at a fixed position size: one swap vs the Steward plan vs holding. Estimates from Coingecko hourly candles and today's Jupiter curve.",
    inputSchema: { type: "object", properties: {} },
    call: async () => results,
  },
];

export const SERVER_INFO = { name: "steward", title: "Steward exit desk", version: "1.0.0" };

export const INSTRUCTIONS =
  "Steward is an exit desk for long-tail Solana tokens. Start with build_exit_report for a wallet (or list_recent for stored ones), read the haircut, days to a clean exit and holder signals, then preview_exit_plan for a token. Quote figures with their source. All tools are read-only or preview-only; starting a run happens in the Steward app.";
