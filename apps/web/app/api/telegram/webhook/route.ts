import { timingSafeEqual } from "node:crypto";
import { getAdapters } from "@steward/adapters";
import { briefsForChat, describeSubscriptions, parseStartCode, subscribe, unsubscribe } from "@steward/engine";
import { originOf } from "@/lib/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HELP =
  "Steward sends exit alerts here: fills, sales held back by a safety check, live sales that need your signature, and holder alarms on wallets you watch.\n\nOpen a run or an exit report in Steward and press the Telegram button to follow it. Watched wallets also get a weekly exit brief: what the wallet would sell for today and which tokens got harder to sell. /brief shows it now, /status shows what this chat follows, /stop unsubscribes from everything.";

function sameSecret(given: string | null, want: string) {
  const a = Buffer.from(given ?? "");
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Telegram calls this for every message to the bot. Only requests carrying the webhook secret are read. */
export async function POST(req: Request) {
  const { telegram, config } = getAdapters();
  if (!telegram || !config.telegramWebhookSecret) return new Response("Alerts are not configured", { status: 404 });
  if (!sameSecret(req.headers.get("x-telegram-bot-api-secret-token"), config.telegramWebhookSecret)) return new Response("Forbidden", { status: 403 });
  const update = await req.json().catch(() => null);
  const msg = update?.message;
  const chatId = Number(msg?.chat?.id);
  const text = String(msg?.text ?? "").trim();
  // Always answer 200 so Telegram does not retry a message we chose to ignore.
  if (!Number.isFinite(chatId) || !text.startsWith("/")) return new Response("ok");
  const [cmd, arg] = text.split(/\s+/, 2);
  const origin = originOf(req);
  let reply = HELP;
  try {
    if (cmd.startsWith("/start") && arg) {
      const target = parseStartCode(arg);
      if (!target) reply = "That link is not a Steward run or wallet. Open it again from Steward.";
      else {
        await subscribe(target, chatId);
        reply =
          target.kind === "run"
            ? `Following this exit run. You will hear about every fill, held-back sale, signature request and the finish.\n${origin}/run/${target.runId}`
            : `Watching wallet ${target.wallet.slice(0, 4)}…${target.wallet.slice(-4)}. Every hour Steward rechecks the top holders of its tokens and tells you when they start selling. Runs from this wallet report here too, and once a week you get a brief on which tokens got harder to sell. Send /brief to see it now.`;
      }
    } else if (cmd.startsWith("/stop")) {
      await unsubscribe(chatId);
      reply = "Unsubscribed from everything. Open a Steward link again to follow something.";
    } else if (cmd.startsWith("/status")) {
      reply = await describeSubscriptions(chatId);
    } else if (cmd.startsWith("/brief")) {
      const [first, ...rest] = await briefsForChat(chatId, origin);
      reply = first;
      for (const t of rest) await telegram.send(chatId, t).catch(() => null);
    }
  } catch (err) {
    reply = `Could not do that: ${(err as Error).message}`;
  }
  await telegram.send(chatId, reply).catch(() => null);
  return new Response("ok");
}
