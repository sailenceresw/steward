import { notFound } from "next/navigation";
import { getReport, telegramLink } from "@steward/engine";
import { ReportView } from "@/components/report-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Exit report" };

export default async function ReportPage({ params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  const report = await getReport(scanId);
  if (!report) notFound();
  return <ReportView report={report} watchLink={telegramLink({ kind: "wallet", wallet: report.wallet })} />;
}
