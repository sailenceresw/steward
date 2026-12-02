import { notFound } from "next/navigation";
import { getReport } from "@steward/engine";
import { ReportView } from "@/components/report-view";

export const dynamic = "force-dynamic";

export default async function ReportPage({ params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  const report = await getReport(scanId);
  if (!report) notFound();
  return <ReportView report={report} />;
}
