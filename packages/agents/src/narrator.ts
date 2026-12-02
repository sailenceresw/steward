import { z } from "zod";
import { checkGrounding, renderSegments, type Segment, type Sourced } from "@steward/core";
import { describeError, getClaude, structured } from "./llm";

export type NarrationInput = {
  kind: "exit_report" | "fill_report";
  /** Values the text may reference. Only these ids are allowed. */
  values: Sourced<unknown>[];
  /** Plain facts without numbers, such as token names and flags. */
  facts: string[];
  /** Words with digits that may appear as typed, such as token symbols. */
  allowWords: string[];
  /** Template text used when no model is available or the model fails the check. */
  fallback: string;
};

export type Narration = {
  text: string;
  segments: Segment[];
  by: "claude" | "template";
  attempts: number;
  rejected: string[];
};

const NarrSchema = z.object({ text: z.string() });

const SYSTEM = `You write short, plain summaries for a crypto trader about exiting token positions.

Hard rule: never type a digit. Every number must be a placeholder of the form {{v:ID}} using an ID from the value list. Do not spell numbers out in words either. If you want to mention a figure that is not in the list, leave it out.

Write three to six sentences of plain prose. No headings, no bullet points, no hype, no advice to buy. Say what the figures mean for getting out.`;

function valueLine(v: Sourced<unknown>): string {
  return `- {{v:${v.id}}} = ${v.label ?? "value"} (${v.unit ?? "text"}${v.estimate ? ", estimate" : ""})`;
}

function render(text: string, values: Sourced<unknown>[]) {
  return renderSegments(text, new Map(values.map((v) => [v.id, v])));
}

/** Writes report text with numbers by reference. Falls back to the template if the check fails twice. */
export async function narrate(input: NarrationInput): Promise<Narration> {
  const ids = new Set(input.values.map((v) => v.id));
  const rejected: string[] = [];
  const pre = checkGrounding(input.fallback, ids, input.allowWords);
  if (!pre.ok) throw new Error(`fallback template failed grounding: ${pre.errors.join("; ")}`);

  if (getClaude()) {
    let feedback = "";
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const out = await structured(NarrSchema, {
          system: SYSTEM,
          user:
            `Write the ${input.kind === "exit_report" ? "exit report summary" : "fill report summary"}.\n\nValues you may reference:\n${input.values
              .map(valueLine)
              .join("\n")}\n\nFacts:\n${input.facts.map((f) => `- ${f}`).join("\n")}` + feedback,
          effort: "low",
          maxTokens: 3000,
        });
        const check = checkGrounding(out.text, ids, input.allowWords);
        if (check.ok) return { text: out.text, segments: render(out.text, input.values), by: "claude", attempts: attempt, rejected };
        rejected.push(check.errors.join("; "));
        feedback = `\n\nYour last draft was rejected: ${check.errors.join("; ")}. Use placeholders for every figure and type no digits.`;
      } catch (err) {
        rejected.push(describeError(err));
        break;
      }
    }
  }
  return { text: input.fallback, segments: render(input.fallback, input.values), by: "template", attempts: rejected.length, rejected };
}
