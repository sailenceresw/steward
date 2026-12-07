import type { ReactNode } from "react";
import { BrainCircuit, FileSearch, MessageSquareText, ScrollText } from "lucide-react";
import type { StewardConfig } from "@steward/adapters";
import { NextTick } from "./clock";

type Led = "good" | "warn" | "bad" | "accent" | "off";

export function LedDot({ tone = "off", pulse = false }: { tone?: Led; pulse?: boolean }) {
  return <span aria-hidden="true" className={`led ${tone === "off" ? "" : `led-${tone}`} ${pulse ? "pulse" : ""}`} />;
}

/** A desk panel: mono title bar, optional right-hand slot, body. */
export function Panel({ title, icon, right, children, className = "", bodyClass = "" }: { title: ReactNode; icon?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={`card ${className}`}>
      <div className="panel-head">
        <h2 className="panel-title">
          {icon}
          {title}
        </h2>
        {right}
      </div>
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

function Seg({ label, value, tone, title }: { label: string; value: ReactNode; tone: Led; title: string }) {
  return (
    <span className="flex shrink-0 items-center gap-2 border-r border-line px-4 py-1.5 last:border-r-0" title={title}>
      <LedDot tone={tone} />
      <span className="text-faint">{label}</span>
      <span className="text-text">{value}</span>
    </span>
  );
}

/** One line under the header saying what this server is running on. Reads config only, never secrets. */
export function StatusBar({ cfg }: { cfg: StewardConfig }) {
  const supabase = !!(cfg.supabaseUrl && cfg.supabaseKey);
  return (
    <div className="border-b border-line bg-[color-mix(in_srgb,var(--panel)_85%,transparent)]">
      <div className="mx-auto flex max-w-7xl items-center overflow-x-auto font-mono text-[0.68rem] uppercase tracking-wider [scrollbar-width:none]">
        <Seg
          label="Mode"
          value={cfg.enableLive ? "Live allowed" : "Paper"}
          tone={cfg.enableLive ? "warn" : "accent"}
          title={cfg.enableLive ? "Live mode is enabled. Every live tranche still needs a Phantom signature." : "Real quotes, simulated fills. No funds move."}
        />
        <Seg
          label="Agents"
          value={cfg.ai ? `${cfg.ai.model}${cfg.ai.route === "anthropic" ? "" : " via AI Gateway"}` : "Rule fallback"}
          tone={cfg.ai ? "good" : "warn"}
          title={
            cfg.ai
              ? `The four agents run on Claude${cfg.ai.route === "anthropic" ? "" : " through Vercel AI Gateway"}. A fixed check follows each one.`
              : "No model is configured on this server, so each agent uses its rule-based fallback."
          }
        />
        <Seg label="Quotes" value={cfg.jupiterApiKey ? "Jupiter v2" : "Jupiter v2 keyless"} tone={cfg.jupiterApiKey ? "good" : "accent"} title="Swap quotes and routing come from the Jupiter Swap API." />
        <Seg label="Data" value="Coingecko Pro" tone={cfg.coingeckoApiKey ? "good" : "bad"} title="Market, pool, holder and wallet data from the Coingecko API." />
        <Seg label="Alerts" value={cfg.telegramBotToken && cfg.telegramBotUsername ? "Telegram" : "off"} tone={cfg.telegramBotToken && cfg.telegramBotUsername ? "good" : "off"} title="Telegram alerts for fills, held-back sales, signature requests and holder alarms." />
        <Seg label="Ledger" value={supabase ? "Supabase events" : "Local file"} tone={supabase ? "good" : "accent"} title="Every run is an append-only list of events." />
        <Seg label="Next tick" value={supabase ? <NextTick everyMinutes={5} /> : "manual"} tone={supabase ? "good" : "off"} title={supabase ? "A scheduled job ticks open runs every 5 minutes. A sale runs on the first tick after its time; held-back sales and triggers are checked about once an hour." : "Runs tick when you press Run now or keep the page open."} />
      </div>
    </div>
  );
}

const AGENTS = [
  {
    Icon: MessageSquareText,
    name: "Intent",
    job: "Turns your sentence into a mandate: how much, by when, which limits. Asks one question if the rule is unclear.",
    check: "Schema and spec checks on every limit, then you confirm the rule on screen.",
  },
  {
    Icon: FileSearch,
    name: "Analyst",
    job: "Digs through holder trades, liquidity events and coin insights with tools.",
    check: "Notes that cite an unknown figure, or type their own number, are thrown away.",
  },
  {
    Icon: BrainCircuit,
    name: "Supervisor",
    job: "Reads each tick and proposes continue, slow down, speed up, pause or abort.",
    check: "Tighten only: it can never loosen your limits. Then all eight guards run.",
  },
  {
    Icon: ScrollText,
    name: "Narrator",
    job: "Writes the plain-English summaries of reports and runs.",
    check: "No digits allowed. Figures are slotted in from sourced values after it writes.",
  },
];

/** The four agents and the fixed check that follows each one. */
export function AgentPipeline({ claude, model, compact = false }: { claude: boolean; model: string; compact?: boolean }) {
  return (
    <Panel
      title="Agent desk"
      icon={<BrainCircuit size={13} />}
      right={
        <span className="flex items-center gap-2 font-mono text-[0.68rem] text-muted">
          <LedDot tone={claude ? "good" : "warn"} pulse={claude} />
          {claude ? model : "rule fallback"}
        </span>
      }
    >
      <ol className={`grid gap-px bg-line ${compact ? "sm:grid-cols-2" : "sm:grid-cols-2 xl:grid-cols-4"}`}>
        {AGENTS.map(({ Icon, name, job, check }, i) => (
          <li key={name} className="relative bg-panel p-4">
            <div className="flex items-center gap-2">
              <span className="grid h-7 w-7 place-items-center rounded-md border border-line bg-panel-2 text-accent">
                <Icon size={14} />
              </span>
              <span className="font-mono text-[0.65rem] text-faint">0{i + 1}</span>
              <span className="text-sm font-semibold">{name}</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted">{job}</p>
            <div className="mt-3 flex items-start gap-2 rounded-md border border-dashed border-line-strong px-2.5 py-2 text-[0.7rem] leading-snug">
              <span className="mt-[3px]">
                <LedDot tone="good" />
              </span>
              <span>
                <span className="font-mono text-[0.62rem] uppercase tracking-wider text-good">Check </span>
                <span className="text-muted">{check}</span>
              </span>
            </div>
          </li>
        ))}
      </ol>
      <p className="border-t border-line px-4 py-2.5 text-[0.7rem] text-faint">
        No agent ever computes or types a figure you see. Every number comes from code, with its source one hover away.
      </p>
    </Panel>
  );
}
