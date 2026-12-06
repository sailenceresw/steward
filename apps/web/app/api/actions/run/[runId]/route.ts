import { formatValue, publicRunState, saleWindow } from "@steward/core";
import { getAdapters } from "@steward/adapters";
import { issueBlink, loadRun } from "@steward/engine";
import { ApiError, rateLimit, SOLANA_ADDRESS } from "@/lib/api";
import { actionJson, actionOptions, handleAction, originOf } from "@/lib/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Ctx = { params: Promise<{ runId: string }> };

export const OPTIONS = actionOptions;

/** The Blink card for a run: progress, and a sign button when a live tranche can be sent. */
export const GET = handleAction(async (req: Request, ctx: Ctx) => {
  const { runId } = await ctx.params;
  const now = new Date().toISOString();
  const s = publicRunState(await loadRun(runId), now);
  if (!s.mandate || !s.context || !s.plan) throw new ApiError(404, "Run not found");
  const origin = originOf(req);
  const pct = s.plan.targetTokens > 0 ? (100 * s.soldTokens) / s.plan.targetTokens : 0;
  const next = s.tranches.filter((t) => t.status === "pending" || t.status === "blocked").sort((a, b) => a.at.localeCompare(b.at))[0];
  const description = [
    `Sold ${formatValue(pct, "pct")} of the target over ${s.fills.length} ${s.fills.length === 1 ? "sale" : "sales"} for ${formatValue(s.proceedsUsd, "usd")}.`,
    s.finished ? `Finished: ${s.finished.reason}.` : next ? `Next sale #${next.index + 1} ${saleWindow(next.at, now)}.` : "",
    "Every sale passes eight safety checks first. Steward never holds your key.",
  ]
    .filter(Boolean)
    .join(" ");
  const live = s.mandate.mode === "live";
  const blocked = s.finished
    ? "Run finished"
    : !live
      ? "Paper run: follow it in Steward"
      : !getAdapters().config.enableLive
        ? "Live mode is off on this server"
        : s.killSwitch
          ? "Kill switch is on"
          : null;
  const sale = s.pendingSignature ? s.pendingSignature.trancheIndex + 1 : next ? next.index + 1 : null;
  return actionJson({
    type: "action",
    icon: `${origin}/api/actions/run/${runId}/icon`,
    title: `${s.context.symbol} exit · Steward`,
    description,
    label: blocked ?? (sale ? `Sign sale #${sale}` : "Nothing to sign"),
    disabled: !!blocked || !sale,
  });
});

/** Builds the next live tranche for the run's own wallet to sign and send. */
export const POST = handleAction(async (req: Request, ctx: Ctx) => {
  await rateLimit(req, "blink", 10, 60_000);
  const { runId } = await ctx.params;
  const { account } = await req.json().catch(() => ({}));
  if (typeof account !== "string" || !SOLANA_ADDRESS.test(account)) throw new ApiError(400, "Missing wallet account");
  if (!getAdapters().config.enableLive) throw new ApiError(403, "Live mode is turned off on this server");
  const r = await issueBlink(runId, account);
  if ("note" in r) throw new ApiError(422, r.note);
  return actionJson({
    type: "transaction",
    transaction: r.transaction,
    message: `Sell ${formatValue(r.sizeTokens, "tokens")} ${r.symbol} as sale #${r.trancheIndex + 1}. Steward records the fill once the chain shows it.`,
    links: { next: { type: "post", href: `/api/actions/run/${runId}/confirm` } },
  });
});
