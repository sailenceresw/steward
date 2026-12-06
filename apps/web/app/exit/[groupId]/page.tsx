import { notFound } from "next/navigation";
import { publicRunState } from "@steward/core";
import { loadWalletExit } from "@steward/engine";
import { WalletExitView } from "@/components/wallet-exit-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Grouped exit" };

export default async function WalletExitPage({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  const g = await loadWalletExit(groupId).catch(() => null);
  if (!g) notFound();
  const now = new Date().toISOString();
  return <WalletExitView initial={{ ...g, runs: g.runs.map((r) => publicRunState(r, now)) }} />;
}
