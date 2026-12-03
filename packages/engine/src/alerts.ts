import { randomUUID } from "node:crypto";
import { briefMessage, describeTrigger, formatValue, weeklyBrief, type ExitReport, type RunState, type WeeklyBrief } from "@steward/core";
import { getAdapters } from "@steward/adapters";
import { loadRun } from "./runner";
import { buildExitReport, getReport, holderAlarmNow } from "./report";

/** What a Telegram chat follows: one run, or every run and holder alarm for one wallet. */
export type AlertTarget = { kind: "run"; runId: string } | { kind: "wallet"; wallet: string };
export type Subscription = AlertTarget & { chatId: number; at: string };

const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const WALLET = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** Telegram start codes allow 64 characters of [A-Za-z0-9_-]: "r" plus a run id without dashes, or "w" plus a wallet. */
export function startCode(t: AlertTarget): string {
  return t.kind === "run" ? `r${t.runId.replace(/-/g, "")}` : `w${t.wallet}`;
}

export function parseStartCode(code: string): AlertTarget | null {
  const c = code.trim();
  if (c.startsWith("r") && UUID.test(c.slice(1))) {
    const h = c.slice(1).replace(/-/g, "").toLowerCase();
    return { kind: "run", runId: `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` };
  }
  if (c.startsWith("w") && WALLET.test(c.slice(1))) return { kind: "wallet", wallet: c.slice(1) };
  return null;
}

export function telegramLink(t: AlertTarget): string | null {
  const bot = getAdapters().config.telegramBotUsername;
  return bot && getAdapters().telegram ? `https://t.me/${bot}?start=${startCode(t)}` : null;
}

/** Each subscription is its own event, so alerts never touch a run's numbered event sequence. */
export async function subscribe(t: AlertTarget, chatId: number): Promise<void> {
  if (t.kind === "run") {
    const s = await loadRun(t.runId).catch(() => null);
    if (!s?.mandate) throw new Error("That run does not exist.");
  }
  await getAdapters().store.append({ run_id: randomUUID(), type: "alert_subscribed", payload: { ...t, chatId, at: new Date().toISOString() } });
}

export async function unsubscribe(chatId: number): Promise<void> {
  await getAdapters().store.append({ run_id: randomUUID(), type: "alert_unsubscribed", payload: { chatId, at: new Date().toISOString() } });
}

/** Subscriptions still in force: anything a chat subscribed to after its latest /stop. */
export async function activeSubscriptions(): Promise<Subscription[]> {
  const store = getAdapters().store;
  const [subs, stops] = await Promise.all([
    store.listSummaries("alert_subscribed", 5000, { kind: ["kind"], runId: ["runId"], wallet: ["wallet"], chatId: ["chatId"] }),
    store.listSummaries("alert_unsubscribed", 5000, { chatId: ["chatId"] }),
  ]);
  const stoppedAt = new Map<number, string>();
  for (const s of stops) {
    const id = Number(s.chatId);
    if (!stoppedAt.has(id) || s.created_at > stoppedAt.get(id)!) stoppedAt.set(id, s.created_at);
  }
  const seen = new Set<string>();
  const out: Subscription[] = [];
  for (const s of subs) {
    const chatId = Number(s.chatId);
    if (!Number.isFinite(chatId) || (stoppedAt.get(chatId) ?? "") >= s.created_at) continue;
    const target: AlertTarget | null =
      s.kind === "run" && typeof s.runId === "string" ? { kind: "run", runId: s.runId } : s.kind === "wallet" && typeof s.wallet === "string" ? { kind: "wallet", wallet: s.wallet } : null;
    if (!target) continue;
    const key = `${chatId}:${startCode(target)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...target, chatId, at: s.created_at });
  }
  return out;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Messages for what changed in a run between two states: new fills, new held-back sales, a live
 * sale waiting for a signature, the finish. Pure, so it can be tested without Telegram.
 */
export function runAlertMessages(before: RunState, after: RunState, origin: string): string[] {
  const sym = esc(after.context?.symbol ?? "Run");
  const link = `${origin}/run/${after.runId}`;
  const out: string[] = [];
  if (after.triggered && !before.triggered) {
    out.push(`<b>${sym}</b> trigger fired: ${esc(after.triggered.reason)}. The exit is planned from now and sales start in the busiest hours before the deadline.\n${link}`);
  }
  if (after.finished && !before.finished && after.mandate?.trigger && !after.triggered) {
    out.push(`<b>${sym}</b> armed exit ended before any sale (${esc(after.finished.reason)}). It was set to start ${esc(describeTrigger(after.mandate.trigger))}.\n${link}`);
    return out;
  }
  for (const f of after.fills.slice(before.fills.length)) {
    const bench = f.benchmark ? ` · ${f.benchmark.bps >= 0 ? "+" : ""}${formatValue(f.benchmark.bps, "bps")} vs the market that minute` : "";
    out.push(`<b>${sym}</b> sale #${f.trancheIndex + 1} filled (${f.mode}): sold ${formatValue(f.tokensSold, "tokens")} for ${formatValue(f.usdReceived, "usd")}${bench}.\n${link}`);
  }
  for (const g of after.guardLog.slice(before.guardLog.length)) {
    if (g.result.pass) continue;
    const r = g.result;
    out.push(`<b>${sym}</b> sale #${g.trancheIndex + 1} ${g.skipped ? "skipped" : r.action === "pause" ? "paused" : "held back"}: ${esc(r.reason)}\n${link}`);
  }
  const p = after.pendingSignature;
  if (p && (!before.pendingSignature || before.pendingSignature.trancheIndex !== p.trancheIndex)) {
    const blink = `https://dial.to/?action=${encodeURIComponent(`solana-action:${origin}/api/actions/run/${after.runId}`)}`;
    out.push(`<b>${sym}</b> sale #${p.trancheIndex + 1} passed every check and needs your signature to sell ${formatValue(p.sizeTokens, "tokens")}.\nSign in the app: ${link}\nOr as a Blink: ${blink}`);
  }
  if (after.finished && !before.finished) {
    const pct = after.plan && after.plan.targetTokens > 0 ? (100 * after.soldTokens) / after.plan.targetTokens : 0;
    out.push(`<b>${sym}</b> exit finished (${esc(after.finished.reason)}): sold ${formatValue(pct, "pct")} of the target for ${formatValue(after.proceedsUsd, "usd")}.\n${link}`);
  }
  return out;
}

/** Sends a run's changes to every chat following that run or its wallet. Alert failures never break a run. */
export async function notifyRun(before: RunState, after: RunState, origin: string): Promise<number> {
  const tg = getAdapters().telegram;
  if (!tg) return 0;
  const msgs = runAlertMessages(before, after, origin);
  if (msgs.length === 0) return 0;
  const subs = await activeSubscriptions().catch(() => []);
  const chats = new Set(subs.filter((s) => (s.kind === "run" ? s.runId === after.runId : s.wallet === after.wallet)).map((s) => s.chatId));
  let sent = 0;
  for (const chat of chats) for (const m of msgs) if (await tg.send(chat, m).then(() => true).catch(() => false)) sent++;
  return sent;
}

/** Runs something that changes a run, then sends alerts for whatever changed. */
export async function withRunAlerts<T>(runId: string, origin: string, fn: () => Promise<T>): Promise<T> {
  const before = await loadRun(runId).catch(() => null);
  const out = await fn();
  if (before && getAdapters().telegram) {
    const after = await loadRun(runId).catch(() => null);
    if (after) await notifyRun(before, after, origin).catch(() => 0);
  }
  return out;
}

/**
 * Hourly wallet watch. For each watched wallet, re-checks the top holders of every token in its
 * latest report and alerts once per token per day when they cut their share past the alarm line.
 */
export async function checkWatches(origin: string, thresholdPp = 2): Promise<Array<{ wallet: string; symbol: string; deltaPp: number }>> {
  const a = getAdapters();
  if (!a.telegram) return [];
  const subs = (await activeSubscriptions()).filter((s): s is Subscription & { kind: "wallet"; wallet: string } => s.kind === "wallet");
  if (subs.length === 0) return [];
  const [reports, sent] = await Promise.all([
    a.store.listSummaries("report_built", 500, { wallet: ["wallet"] }),
    a.store.listSummaries("watch_alert", 2000, { wallet: ["wallet"], mint: ["mint"], chatId: ["chatId"] }),
  ]);
  const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
  const recent = new Set(sent.filter((s) => s.created_at >= dayAgo).map((s) => `${s.chatId}:${s.wallet}:${s.mint}`));
  const fired: Array<{ wallet: string; symbol: string; deltaPp: number }> = [];
  for (const wallet of new Set(subs.map((s) => s.wallet))) {
    const latest = reports.find((r) => r.wallet === wallet);
    if (!latest) continue;
    const report = await getReport(latest.run_id);
    for (const h of report?.holdings ?? []) {
      const now = new Date().toISOString();
      const race = await holderAlarmNow(a, h.mint, thresholdPp);
      if (!race?.flagged) continue;
      for (const s of subs.filter((x) => x.wallet === wallet)) {
        if (recent.has(`${s.chatId}:${wallet}:${h.mint}`)) continue;
        const msg = `Holder alarm on <b>${esc(h.symbol)}</b> in ${wallet.slice(0, 4)}…${wallet.slice(-4)}: the top holders cut their share by ${formatValue(-race.deltaPp, "pp")} in seven days, and ${race.sellers} of them sold. Plan an exit: ${origin}/plan/${latest.run_id}/${h.mint}`;
        if (await a.telegram.send(s.chatId, msg).then(() => true).catch(() => false)) {
          await a.store.append({ run_id: randomUUID(), type: "watch_alert", payload: { wallet, mint: h.mint, chatId: s.chatId, deltaPp: race.deltaPp, sellers: race.sellers, at: now } });
          recent.add(`${s.chatId}:${wallet}:${h.mint}`);
          fired.push({ wallet, symbol: h.symbol, deltaPp: race.deltaPp });
        }
      }
    }
  }
  return fired;
}

const DAY_MS = 86_400_000;
/** A brief is due once a week. Half a day of slack keeps an hourly cron from drifting a day late. */
export const BRIEF_EVERY_MS = 6.5 * DAY_MS;

/**
 * Which chats are due a weekly brief, grouped by wallet. A chat's clock starts when it began
 * watching the wallet and restarts at each brief it was sent. Pure, so it can be tested.
 */
export function dueBriefs(
  subs: Array<{ wallet: string; chatId: number; at: string }>,
  sent: Array<{ created_at: string } & Record<string, unknown>>,
  nowMs: number,
): Map<string, number[]> {
  const last = new Map<string, string>();
  for (const s of sent) {
    const k = `${Number(s.chatId)}:${s.wallet}`;
    if (!last.has(k) || s.created_at > last.get(k)!) last.set(k, s.created_at);
  }
  const due = new Map<string, number[]>();
  for (const s of subs) {
    const since = [s.at, last.get(`${s.chatId}:${s.wallet}`) ?? ""].sort().at(-1)!;
    if (nowMs - Date.parse(since) < BRIEF_EVERY_MS) continue;
    const chats = due.get(s.wallet) ?? [];
    if (!chats.includes(s.chatId)) chats.push(s.chatId);
    due.set(s.wallet, chats);
  }
  return due;
}

/** The wallet's stored exit reports, newest first. */
async function walletReports(wallet: string, limit: number): Promise<ExitReport[]> {
  const rows = await getAdapters().store.listSummaries("report_built", 500, { wallet: ["wallet"] });
  const ids = rows.filter((r) => r.wallet === wallet).slice(0, limit).map((r) => r.run_id);
  const out = await Promise.all(ids.map((id) => getReport(id)));
  return out.filter((r): r is ExitReport => !!r);
}

/**
 * The brief for one wallet. With `fresh`, builds a new exit report with the same limits and
 * size as the last one and compares the two; otherwise compares the two latest stored reports,
 * which is instant and spends no API quota.
 */
export async function briefForWallet(wallet: string, origin: string, fresh: boolean): Promise<{ brief: WeeklyBrief; text: string } | null> {
  const stored = await walletReports(wallet, 2);
  let now: ExitReport | undefined;
  let before: ExitReport | null;
  if (fresh) {
    before = stored[0] ?? null;
    now = await buildExitReport(wallet, { params: before?.params, maxHoldings: Math.max(before?.holdings.length ?? 6, 1) });
  } else {
    [now, before = null] = stored;
  }
  if (!now) return null;
  const brief = weeklyBrief(before, now);
  return { brief, text: briefMessage(brief, `${origin}/report/${now.scanId}`) };
}

/**
 * Weekly exit brief for watched wallets, called from the hourly tick. Builds at most
 * `maxWallets` fresh reports per call, because each takes a minute or two of API calls.
 */
export async function sendWeeklyBriefs(origin: string, maxWallets = 1, nowMs = Date.now()): Promise<Array<{ wallet: string; chats: number; toScanId: string }>> {
  const a = getAdapters();
  if (!a.telegram) return [];
  const subs = (await activeSubscriptions()).filter((s): s is Subscription & { kind: "wallet"; wallet: string } => s.kind === "wallet");
  if (subs.length === 0) return [];
  const sent = await a.store.listSummaries("weekly_brief", 5000, { wallet: ["wallet"], chatId: ["chatId"] });
  const due = [...dueBriefs(subs, sent, nowMs)].slice(0, maxWallets);
  const out: Array<{ wallet: string; chats: number; toScanId: string }> = [];
  for (const [wallet, chats] of due) {
    const r = await briefForWallet(wallet, origin, true);
    if (!r) continue;
    let delivered = 0;
    for (const chatId of chats) {
      if (!(await a.telegram.send(chatId, r.text).then(() => true).catch(() => false))) continue;
      delivered++;
      await a.store.append({
        run_id: randomUUID(),
        type: "weekly_brief",
        payload: { wallet, chatId, fromScanId: r.brief.fromScanId, toScanId: r.brief.toScanId, keepPctNow: r.brief.keepPctNow, flagged: r.brief.lines.filter((l) => l.reasons.length).length, at: new Date(nowMs).toISOString() },
      });
    }
    out.push({ wallet, chats: delivered, toScanId: r.brief.toScanId });
  }
  return out;
}

/** Text for /brief: the brief for every wallet this chat watches, from stored reports. */
export async function briefsForChat(chatId: number, origin: string): Promise<string[]> {
  const wallets = [...new Set((await activeSubscriptions()).filter((s) => s.chatId === chatId && s.kind === "wallet").map((s) => (s as { wallet: string }).wallet))];
  if (wallets.length === 0) return ["This chat watches no wallet yet. Open an exit report in Steward and press Watch on Telegram."];
  const texts = await Promise.all(wallets.map(async (w) => (await briefForWallet(w, origin, false))?.text ?? `No stored report yet for ${w.slice(0, 4)}…${w.slice(-4)}.`));
  return texts;
}

/** Text for /status: what this chat follows. */
export async function describeSubscriptions(chatId: number): Promise<string> {
  const mine = (await activeSubscriptions()).filter((s) => s.chatId === chatId);
  if (mine.length === 0) return "This chat follows nothing yet. Open a run or a report in Steward and press the Telegram button.";
  const lines = await Promise.all(
    mine.map(async (s) => {
      if (s.kind === "wallet") return `Wallet ${s.wallet.slice(0, 4)}…${s.wallet.slice(-4)}: its runs and holder alarms`;
      const r = await loadRun(s.runId).catch(() => null);
      return `${esc(r?.context?.symbol ?? "Run")} exit ${s.runId.slice(0, 8)}${r?.finished ? " (finished)" : ""}`;
    }),
  );
  return `This chat follows:\n${lines.map((l) => `• ${l}`).join("\n")}\n\nSend /stop to unsubscribe from everything.`;
}
