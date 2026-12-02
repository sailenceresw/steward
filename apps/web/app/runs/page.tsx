import Link from "next/link";
import { listRuns } from "@steward/engine";

export const dynamic = "force-dynamic";

export default async function RunsPage() {
  const runs = await listRuns(100);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Exit runs</h1>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line text-left text-xs text-muted">
            <tr>
              <th className="p-3 font-medium">Token</th>
              <th className="p-3 font-medium">Wallet</th>
              <th className="p-3 font-medium">Created</th>
              <th className="p-3 font-medium">Tranches</th>
              <th className="p-3 font-medium">State</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.runId} className="border-b border-line">
                <td className="p-3">
                  <Link className="text-accent hover:underline" href={`/run/${r.runId}`}>{r.symbol}</Link>
                </td>
                <td className="p-3 font-mono text-xs">{r.wallet?.slice(0, 4)}…{r.wallet?.slice(-4)}</td>
                <td className="p-3">{new Date(r.createdAt).toLocaleString()}</td>
                <td className="p-3">{r.tranches}</td>
                <td className="p-3">{r.finished ? "finished" : "open"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {runs.length === 0 ? <p className="p-4 text-sm text-muted">No runs yet. Build an exit report and plan an exit.</p> : null}
      </div>
    </div>
  );
}
