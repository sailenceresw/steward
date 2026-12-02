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

Use kind "question" with one short question only when the token or the deadline is missing and cannot be inferred. Otherwise use kind "mandate" and set question to null.`;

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
      },
      "claude",
    );
    if (res.kind === "mandate" && out.kind === "question" && out.question) {
      return { kind: "question", question: out.question, partial: { ...res.mandate, minPriceUsd: res.mandate.minPriceUsd ?? null }, by: "claude" };
    }
    return res;
  } catch (err) {
    return { ...parseRule(text, ctx), error: `intent agent failed, used rule parser: ${describeError(err)}` };
  }
}
