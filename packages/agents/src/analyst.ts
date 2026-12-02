import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { checkGrounding, type HoldingReport, type Sourced } from "@steward/core";
import { describeError, getClaude, modelId } from "./llm";

export type RiskNote = { text: string; severity: "info" | "warn" | "risk"; citedValueIds: string[] };

/** Read-only data the analyst may pull. Each call returns sourced values it can cite. */
export type AnalystTools = {
  topHolderTrades: () => Promise<Sourced<unknown>[]>;
  liquidityEvents: () => Promise<Sourced<unknown>[]>;
  coinInsights: () => Promise<Sourced<unknown>[]>;
};

export type AnalystResult = {
  notes: RiskNote[];
  evidence: Sourced<unknown>[];
  by: "claude" | "rules";
  toolsUsed: string[];
  rejected: string[];
};

/** Deterministic notes built from the report's own flags. */
export function ruleNotes(h: HoldingReport): RiskNote[] {
  const v = h.values;
  const notes: RiskNote[] = [];
  if (v.haircut.value !== null)
    notes.push({
      text: `Selling everything at once would get {{v:${v.realisable.id}}} against a marked {{v:${v.marked.id}}}, a haircut of {{v:${v.haircut.id}}}.`,
      severity: (v.haircut.value as number) > 500 ? "risk" : (v.haircut.value as number) > 100 ? "warn" : "info",
      citedValueIds: [v.realisable.id, v.marked.id, v.haircut.id],
    });
  if (v.daysToExit.value !== null)
    notes.push({
      text: `At the chosen limits a clean exit takes {{v:${v.daysToExit.id}}}, selling up to {{v:${v.dailyCapacityUsd.id}}} a day.`,
      severity: (v.daysToExit.value as number) > 3 ? "warn" : "info",
      citedValueIds: [v.daysToExit.id, v.dailyCapacityUsd.id],
    });
  if (v.holderDelta && v.holderSellers)
    notes.push({
      text: `Top holders' combined share changed by {{v:${v.holderDelta.id}}} over the past week, with {{v:${v.holderSellers.id}}} of them net selling.`,
      severity: h.holderAlarm ? "risk" : "info",
      citedValueIds: [v.holderDelta.id, v.holderSellers.id],
    });
  for (const f of h.flags.filter((f) => ["mint_authority", "freeze_authority", "honeypot"].includes(f.code)))
    notes.push({ text: f.text + ".", severity: "risk", citedValueIds: f.valueId ? [f.valueId] : [] });
  return notes;
}

const NoteSchema = z.object({
  notes: z
    .array(
      z.object({
        text: z.string().describe("One sentence. No digits; use {{v:ID}} placeholders for every figure."),
        severity: z.enum(["info", "warn", "risk"]),
        citedValueIds: z.array(z.string()),
      }),
    )
    .describe("Two to five risk notes about exiting this position."),
});

const SYSTEM = `You are the analyst on an exit desk for long-tail Solana tokens. You read one holding's figures, decide whether you need more data, and write short risk notes about getting out of the position.

You may call the read-only tools to pull top holder trades, liquidity events, or Coingecko coin insights. Only call a tool when it could change a note.

Rules for notes:
- Never type a digit. Refer to every figure with a placeholder {{v:ID}} from the evidence list or from tool results.
- Every note lists in citedValueIds the ids it relied on. Notes that cite unknown ids are thrown away.
- Write plainly. No advice to buy, no hype.

When you are done, call submit_notes once.`;

export async function analyzeHolding(h: HoldingReport, tools: AnalystTools): Promise<AnalystResult> {
  const evidence = new Map<string, Sourced<unknown>>(h.evidence.map((v) => [v.id, v]));
  const toolsUsed: string[] = [];
  const rejected: string[] = [];
  const validate = (notes: RiskNote[]): RiskNote[] => {
    const ids = new Set(evidence.keys());
    return notes.filter((n) => {
      const unknown = n.citedValueIds.filter((id) => !ids.has(id));
      const g = checkGrounding(n.text, ids, [h.symbol]);
      if (unknown.length || !g.ok) {
        rejected.push(unknown.length ? `cited unknown ids ${unknown.join(", ")}` : (g as { errors: string[] }).errors.join("; "));
        return false;
      }
      return true;
    });
  };

  const client = getClaude();
  if (!client) return { notes: validate(ruleNotes(h)), evidence: [...evidence.values()], by: "rules", toolsUsed, rejected };

  const describe = (vals: Sourced<unknown>[]) =>
    vals.map((v) => `${v.id}: ${v.label ?? "value"} = ${JSON.stringify(v.value)}${v.unit ? ` ${v.unit}` : ""}`).join("\n") || "no data";
  const pull = (name: string, fn: () => Promise<Sourced<unknown>[]>) => async () => {
    toolsUsed.push(name);
    try {
      const vals = await fn();
      for (const v of vals) evidence.set(v.id, v);
      return describe(vals);
    } catch (err) {
      return `tool failed: ${describeError(err)}`;
    }
  };

  let submitted: RiskNote[] | null = null;
  const empty = z.object({});
  const runnerTools = [
    betaZodTool({
      name: "get_top_holder_trades",
      description: "Net change in each top holder's balance over the last seven days (token transfers in minus out, including swaps and moves to exchanges), from Coingecko wallet transfers.",
      inputSchema: empty,
      run: pull("get_top_holder_trades", tools.topHolderTrades),
    }),
    betaZodTool({
      name: "get_liquidity_events",
      description: "Liquidity added to and removed from the main pool recently, from Coingecko liquidity events.",
      inputSchema: empty,
      run: pull("get_liquidity_events", tools.liquidityEvents),
    }),
    betaZodTool({
      name: "get_coin_insights",
      description: "Recent plain-language Coingecko Coin Insights on why the token moved.",
      inputSchema: empty,
      run: pull("get_coin_insights", tools.coinInsights),
    }),
    betaZodTool({
      name: "submit_notes",
      description: "Submit the final risk notes. Call once, at the end.",
      inputSchema: NoteSchema,
      run: async (input) => {
        submitted = input.notes;
        return "received";
      },
    }),
  ];

  try {
    await client.beta.messages.toolRunner({
      model: modelId(),
      max_tokens: 16000,
      max_iterations: 8,
      system: SYSTEM,
      tools: runnerTools,
      output_config: { effort: "medium" },
      messages: [
        {
          role: "user",
          content: `Holding: ${h.name} (${h.symbol}), mint ${h.mint}.\nFlags: ${h.flags.map((f) => f.text).join("; ") || "none"}\n\nEvidence:\n${describe(h.evidence)}`,
        },
      ],
    });
  } catch (err) {
    rejected.push(describeError(err));
  }
  const notes = submitted ? validate(submitted) : [];
  if (notes.length === 0) {
    return { notes: validate(ruleNotes(h)), evidence: [...evidence.values()], by: "rules", toolsUsed, rejected: [...rejected, "no valid notes from the model"] };
  }
  return { notes, evidence: [...evidence.values()], by: "claude", toolsUsed, rejected };
}
