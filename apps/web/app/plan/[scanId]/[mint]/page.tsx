import { notFound } from "next/navigation";
import { getReport } from "@steward/engine";
import { loadConfig } from "@steward/adapters";
import { PlanView } from "@/components/plan-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Plan exit" };

export default async function PlanPage({ params }: { params: Promise<{ scanId: string; mint: string }> }) {
  const { scanId, mint } = await params;
  const report = await getReport(scanId);
  const holding = report?.holdings.find((h) => h.mint === mint);
  if (!report || !holding) notFound();
  return <PlanView scanId={scanId} holding={holding} liveEnabled={loadConfig().enableLive} />;
}
