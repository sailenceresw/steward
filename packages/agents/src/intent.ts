import { z } from "zod";
import { describeError, getClaude, structured } from "./llm";
import { finishIntent, findToken, parseRule, type IntentContext, type IntentResult } from "./rules";

const IntentSchema = z.object({
  kind: z.enum(["mandate", "question"]),
  question: z.string().nullable(),
  token: z.string().nullable(),
  sellFraction: z.number().nullable(),
  deadlineHours: z.number().nullable(),
  maxImpactBps: z.number().nullable(),
  maxParticipationPct: z.number().nullable(),
  minPriceUsd: z.number().nullable(),
  mode: z.enum(["paper", "live"]).nullable(),
  triggerPriceUsd: z.number().nullable(),
  triggerOnHolders: z.boolean().nullable(),
  watchHours: z.number().nullable(),
  takeProfitUsd: z.number().nullable(),
  takeProfitMultiple: z.number().nullable(),
  trailingPct: z.number().nullable(),
  triggerOnDev: z.boolean().nullable(),
});

const SYSTEM = `You translate a trader's plain-English exit rule for one Solana token into structured fields. You do not compute anything and you do not invent values.

Fields:
- token: the symbol or mint address exactly as the trader names it, or null if not named.
- sellFraction: share of the position to sell, between 0 and 1. "get out", "exit", "sell all" mean 1. "half" means 0.5. Null if not stated.
- deadlineHours: time allowed in hours. "3 days" is 72, "a week" is 168, "by tomorrow" is 24. Null if not stated.
- maxImpactBps: the most the trader accepts losing to price impact or slippage, in basis points. "2%" is 200, "50 bps" is 50. Null if not stated.
- maxParticipationPct: the largest share of hourly trading volume the trader allows, in percent. Null if not stated.
- minPriceUsd: a price floor in USD below which nothing should be sold. Null if not stated.
- mode: "live" only if the trader explicitly asks for live or real execution, "paper" if they ask for paper or simulation, otherwise null.
- triggerPriceUsd: a stop-loss level. Set it only when the trader wants to wait and start selling once the price falls under a level ("if it drops below $0.002", "stop loss at 1.5"). This is different from minPriceUsd, which forbids selling under a price. Null if not stated.
- triggerOnHolders: true only when the trader wants to start selling once the top holders, whales, insiders or the team start selling. Null otherwise.
- takeProfitUsd: a take-profit level in USD. Set it when the trader wants to wait and start selling once the price rises above a level ("take profit at $2", "sell when it hits $1.80"). Null if not stated.
- takeProfitMultiple: a take-profit written as a multiple of today's price, exactly as stated: "2x" or "when it doubles" is 2, "triples" is 3. Do not turn it into a price. Null if not stated.
- triggerOnDev: true only when the trader wants to start selling once the token's developer, creator or deployer wallet sells ("if the dev sells", "when the creator dumps"). Whales, top holders, insiders and the team are triggerOnHolders instead. Null otherwise.
- trailingPct: a trailing stop in percent: start selling once the price falls this far from its highest point ("trailing stop 20%", "if it falls 15% from its high"). Null if not stated.
- watchHours: how long to keep waiting for any of these triggers, in hours. Null if not stated.

When a trigger is set, deadlineHours is the time allowed to sell after it fires; leave it null if not stated.

Use kind "question" with one short question only when the token, or the deadline of an exit without a trigger, is missing and cannot be inferred. Otherwise use kind "mandate" and set question to null.`;

export async function parseIntent(text: string, ctx: IntentContext): Promise<IntentResult & { error?: string }> {
  if (!getClaude()) return parseRule(text, ctx);
  try {
    const held = ctx.holdings.map((h) => `${h.symbol} (${h.mint})`).join(", ") || "none listed";
    const out = await structured(IntentSchema, {
      system: SYSTEM,
      user: `Tokens in the wallet: ${held}.${ctx.selectedMint ? ` The trader is looking at ${ctx.selectedMint}.` : ""}\n\nRule: ${text}`,
      effort: "low",
      maxTokens: 2000,
    });
    const tokenMint = out.token ? findToken(out.token, { ...ctx, selectedMint: null }) ?? findToken(text, ctx) : findToken(text, ctx);
    const res = finishIntent(
      {
        tokenMint,
        sellFraction: out.sellFraction,
        deadlineHours: out.deadlineHours,
        maxImpactBps: out.maxImpactBps,
        maxParticipationPct: out.maxParticipationPct,
        minPriceUsd: out.minPriceUsd,
        mode: out.mode,
        triggerPriceUsd: out.triggerPriceUsd,
        triggerOnHolders: out.triggerOnHolders,
        watchHours: out.watchHours,
        takeProfitUsd: out.takeProfitUsd,
        takeProfitMultiple: out.takeProfitMultiple,
        trailingPct: out.trailingPct,
        triggerOnDev: out.triggerOnDev,
      },
      "claude",
      ctx,
    );
    if (res.kind === "mandate" && out.kind === "question" && out.question) {
      return { kind: "question", question: out.question, partial: { ...res.mandate, minPriceUsd: res.mandate.minPriceUsd ?? null }, by: "claude" };
    }
    return res;
  } catch (err) {
    return { ...parseRule(text, ctx), error: `intent agent failed, used rule parser: ${describeError(err)}` };
  }
}
