import Link from "next/link";
import { ArrowRight, Clock, FileSearch, Gauge, ListChecks, ShieldCheck, Users } from "lucide-react";
import { listRuns, recentReports } from "@steward/engine";
import { loadConfig } from "@steward/adapters";
import { ConnectForm } from "@/components/connect-form";
import { Badge, Banner, plural, shortAddr } from "@/components/ui";

export const dynamic = "force-dynamic";

function ago(iso: string) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

const FEATURES = [
  { Icon: Gauge, title: "Real exit value", text: "Live Jupiter quotes at your full size, not the price on the chart." },
  { Icon: Clock, title: "Days to a clean exit", text: "How long selling takes without moving the price, from hourly pool volume." },
  { Icon: Users, title: "Holder race", text: "Whether the biggest holders are already heading for the door." },
  { Icon: ShieldCheck, title: "Guarded tranches", text: "Every sale checked against seven guards. Paper mode by default." },
];

export default async function Home() {
  const cfg = loadConfig();
  const [reports, runs] = cfg.coingeckoApiKey ? await Promise.all([recentReports(6).catch(() => []), listRuns(6).catch(() => [])]) : [[], []];
  return (
    <div className="space-y-12">
      <section className="grid items-start gap-8 lg:grid-cols-[1.1fr_1fr] lg:gap-12">
        <div className="rise space-y-5 pt-2">
          <Badge tone="accent">
            <ShieldCheck size={12} /> Exit desk for long-tail Solana tokens
          </Badge>
          <h1 className="text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl">
            What would your bag <span className="text-gradient">really</span> sell for?
          </h1>
          <p className="max-w-xl text-base leading-relaxed text-muted sm:text-lg">
            Steward checks every token in a wallet, shows what you would actually get, how long a clean exit takes and who is selling first. Then it plans the exit in safe
            steps and runs it for you.
          </p>
          <div className="grid max-w-xl gap-3 pt-2 sm:grid-cols-2">
            {FEATURES.map(({ Icon, title, text }) => (
              <div key={title} className="flex gap-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
                  <Icon size={16} />
                </span>
                <div>
                  <div className="text-sm font-semibold">{title}</div>
                  <div className="text-xs leading-relaxed text-muted">{text}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="rise space-y-3" style={{ animationDelay: "60ms" }}>
          {!cfg.coingeckoApiKey ? (
            <Banner tone="bad" title="Coingecko key missing">
              Copy .env.example to .env at the repo root and set COINGECKO_API_KEY.
            </Banner>
          ) : null}
          <ConnectForm />
          <div className="flex flex-wrap gap-2 px-1 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className={`h-1.5 w-1.5 rounded-full ${cfg.anthropicApiKey ? "bg-good" : "bg-warn"}`} />
              {cfg.anthropicApiKey ? "Claude agents on" : "Rule-based agents (no Claude key)"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className={`h-1.5 w-1.5 rounded-full ${cfg.jupiterApiKey ? "bg-good" : "bg-faint"}`} />
              {cfg.jupiterApiKey ? "Jupiter key set" : "Keyless Jupiter (slower)"}
            </span>
          </div>
        </div>
      </section>

      <section className="grid gap-5 md:grid-cols-2">
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <FileSearch size={16} className="text-muted" /> Recent exit reports
            </h2>
          </div>
          {reports.length === 0 ? (
            <p className="px-5 py-6 text-sm text-muted">No reports yet. Check a wallet above to make the first one.</p>
          ) : (
            <ul className="divide-y divide-line">
              {reports.map((r) => (
                <li key={r.scanId}>
                  <Link href={`/report/${r.scanId}`} className="group flex items-center justify-between gap-3 px-5 py-3 hover:bg-panel-2">
                    <span>
                      <span className="font-mono text-sm">{shortAddr(r.wallet)}</span>
                      {r.holdings !== null ? <span className="ml-2 text-xs text-muted">{plural(r.holdings, "holding")}</span> : null}
                    </span>
                    <span className="flex items-center gap-2 text-xs text-faint">
                      {ago(r.builtAt)}
                      <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <ListChecks size={16} className="text-muted" /> Recent exit runs
            </h2>
            <Link href="/runs" className="text-xs font-medium text-accent-text hover:underline">
              All runs
            </Link>
          </div>
          {runs.length === 0 ? (
            <p className="px-5 py-6 text-sm text-muted">No runs yet. Plan an exit from a report to start one.</p>
          ) : (
            <ul className="divide-y divide-line">
              {runs.map((r) => (
                <li key={r.runId}>
                  <Link href={`/run/${r.runId}`} className="group flex items-center justify-between gap-3 px-5 py-3 hover:bg-panel-2">
                    <span className="flex items-center gap-2">
                      <span className="text-sm font-semibold">{r.symbol}</span>
                      <Badge tone={r.finished ? "neutral" : "good"}>{r.finished ? "Finished" : "Open"}</Badge>
                      <span className="text-xs text-muted">{plural(r.tranches, "sale")}</span>
                    </span>
                    <span className="flex items-center gap-2 text-xs text-faint">
                      {ago(r.createdAt)}
                      <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
