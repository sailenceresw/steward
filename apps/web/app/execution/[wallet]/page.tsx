import { notFound } from "next/navigation";
import { ExecutionView } from "@/components/execution-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Execution report" };

const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export default async function ExecutionPage({ params }: { params: Promise<{ wallet: string }> }) {
  const { wallet } = await params;
  if (!SOLANA_ADDRESS.test(wallet)) notFound();
  return <ExecutionView wallet={wallet} />;
}
