import Link from "next/link";
import { ArrowRight, ListChecks, Plus } from "lucide-react";
import { listRuns } from "@steward/engine";
import { Badge, EmptyState, plural, shortAddr, TokenAvatar } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Exit runs" };

export default async function RunsPage() {
  const runs = await listRuns(100);
  const open = runs.filter((r) => !r.finished).length;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Exit runs</h1>
          <p className="mt-1 text-sm text-muted">
            {runs.length === 0 ? "Nothing running yet." : `${open} open, ${runs.length - open} finished.`} Runs started in this browser can be controlled from here; others are view only.
          </p>
        </div>
        <Link href="/" className="btn btn-primary">
          <Plus size={15} /> New exit
        </Link>
      </div>
      {runs.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<ListChecks size={18} />}
            title="No runs yet"
            action={
              <Link href="/" className="btn btn-primary">
                Check a wallet <ArrowRight size={15} />
              </Link>
            }
          >
            Build an exit report, pick a token and press Plan exit. Your run shows up here.
          </EmptyState>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {runs.map((r) => (
            <Link key={r.runId} href={`/run/${r.runId}`} className="card card-hover group flex items-center gap-3 p-4">
              <TokenAvatar symbol={r.symbol ?? "?"} mint={r.symbol ?? r.runId} size={42} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{r.symbol} exit</span>
                  <Badge tone={r.finished ? "neutral" : "good"}>{r.finished ? "Finished" : "Open"}</Badge>
                </div>
                <div className="mt-0.5 truncate text-xs text-muted">
                  {plural(r.tranches, "sale")} · <span className="font-mono">{shortAddr(r.wallet)}</span> · {new Date(r.createdAt).toLocaleDateString()}
                </div>
              </div>
              <ArrowRight size={16} className="text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-text" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
