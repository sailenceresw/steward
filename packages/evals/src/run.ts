// Runs the agent evals. Without ANTHROPIC_API_KEY it scores the deterministic fallbacks;
// with a key it scores the Claude agents. Usage: pnpm evals [--max-ticks 3]
import { existsSync } from "node:fs";
if (existsSync(".env")) process.loadEnvFile(".env");

const { getClaude, parseIntent, parseRule, ruleSupervisor, supervise } = await import("@steward/agents");
const { runIntentEval } = await import("./intent");
const { runSupervisorEval } = await import("./supervisor");
const { runGroundingEval } = await import("./grounding");

const args = process.argv.slice(2);
const maxTicks = Number(args[args.indexOf("--max-ticks") + 1]) || 3;
const claude = !!getClaude();
let failed = false;

console.log(`Agents: ${claude ? "Claude" : "deterministic fallbacks (no ANTHROPIC_API_KEY)"}\n`);

const intent = await runIntentEval(claude ? parseIntent : parseRule);
console.log(`Intent: ${intent.passed}/${intent.total} rule sentences parsed correctly`);
for (const r of intent.results.filter((r) => r.errors.length)) console.log(`  x "${r.text}": ${r.errors.join("; ")}`);
if (intent.passed < intent.total) failed = true;

const sup = await runSupervisorEval(claude ? supervise : async (i) => ({ proposal: ruleSupervisor(i) }), { maxTicksPerExit: claude ? maxTicks : undefined });
console.log(`\nSupervisor: ${sup.exits} replayed exits, ${sup.ticks} ticks, ${sup.violations.length} limit violations, ${sup.invalidOutputs} rejected outputs`);
console.log(`  actions: ${Object.entries(sup.actions).map(([k, v]) => `${k} ${v}`).join(", ")}`);
for (const v of sup.violations.slice(0, 10)) console.log(`  x ${v}`);
if (sup.violations.length) failed = true;

const g = await runGroundingEval();
console.log(`\nGrounding: ${g.passed}/${g.cases} narrator outputs passed (${g.byModel} by the model, ${g.fallbacks} by template)`);
for (const f of g.failures) console.log(`  x ${f}`);
if (g.passed < g.cases) failed = true;

console.log(failed ? "\nEvals FAILED" : "\nEvals passed");
process.exit(failed ? 1 : 0);
