import Link from "next/link";
import { listRuns, recentReports } from "@steward/engine";
import { loadConfig } from "@steward/adapters";
import { ConnectForm } from "@/components/connect-form";

export const dynamic = "force-dynamic";

export default async function Home() {
  const cfg = loadConfig();
  const [reports, runs] = cfg.coingeckoApiKey ? await Promise.all([recentReports(8), listRuns(8)]) : [[], []];
  return (
    <div className="space-y-6">
      <section className="max-w-3xl">
        <h1 className="text-2xl font-semibold tracking-tight">What would this bag really sell for?</h1>
        <p className="mt-2 text-muted">
          Steward reads a wallet's long-tail Solana tokens and shows the realisable value from live Jupiter quotes, how many days a
          clean exit takes from Coingecko pool volume, and whether top holders are already selling. Then it plans the exit in guarded
          tranches and scores every fill against the market.
        </p>
      </section>

      {!cfg.coingeckoApiKey ? (
        <div className="rounded-lg bg-bad-soft p-4 text-sm text-bad">COINGECKO_API_KEY is not set. Copy .env.example to .env at the repo root and add your key.</div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <ConnectForm />
        <div className="space-y-4">
          <div className="card p-4">
            <h3 className="text-sm font-semibold">Setup</h3>
            <ul className="mt-2 space-y-1 text-sm text-muted">
              <li>Coingecko key: {cfg.coingeckoApiKey ? <span className="text-good">set</span> : <span className="text-bad">missing</span>}</li>
              <li>
                Claude agents: {cfg.anthropicApiKey ? <span className="text-good">on ({cfg.model})</span> : <span className="text-warn">off, rules and templates in use</span>}
              </li>
              <li>Jupiter key: {cfg.jupiterApiKey ? <span className="text-good">set</span> : <span>keyless (slower)</span>}</li>
              <li>Event log: {cfg.supabaseUrl ? "Supabase" : "local file .data/events.jsonl"}</li>
              <li>Live mode: {cfg.enableLive ? <span className="text-warn">enabled</span> : "off"}</li>
            </ul>
          </div>
          <div className="card p-4">
            <h3 className="text-sm font-semibold">Recent exit reports</h3>
            {reports.length === 0 ? <p className="mt-2 text-sm text-muted">None yet.</p> : null}
            <ul className="mt-2 space-y-1 text-sm">
              {reports.map((r) => (
                <li key={r.scanId}>
                  <Link className="font-mono text-accent hover:underline" href={`/report/${r.scanId}`}>
                    {r.wallet.slice(0, 4)}…{r.wallet.slice(-4)}
                  </Link>{" "}
                  <span className="text-muted">
                    {r.holdings} holdings, {new Date(r.builtAt).toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className="card p-4">
            <h3 className="text-sm font-semibold">Recent runs</h3>
            {runs.length === 0 ? <p className="mt-2 text-sm text-muted">None yet.</p> : null}
            <ul className="mt-2 space-y-1 text-sm">
              {runs.map((r) => (
                <li key={r.runId}>
                  <Link className="text-accent hover:underline" href={`/run/${r.runId}`}>
                    {r.symbol} exit
                  </Link>{" "}
                  <span className="text-muted">
                    {r.tranches} tranches, {r.finished ? "finished" : "open"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
