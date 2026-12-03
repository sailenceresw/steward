import { notFound } from "next/navigation";
import { CleanupView } from "@/components/cleanup-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Wallet cleanup" };

const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export default async function CleanupPage({ params }: { params: Promise<{ wallet: string }> }) {
  const { wallet } = await params;
  if (!SOLANA_ADDRESS.test(wallet)) notFound();
  return <CleanupView wallet={wallet} />;
}
