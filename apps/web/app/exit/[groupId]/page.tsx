import { notFound } from "next/navigation";
import { loadWalletExit } from "@steward/engine";
import { WalletExitView } from "@/components/wallet-exit-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Whole-wallet exit" };

export default async function WalletExitPage({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  const g = await loadWalletExit(groupId).catch(() => null);
  if (!g) notFound();
  return <WalletExitView initial={g} />;
}
