import { BacktestView } from "@/components/backtest-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Backtest" };

export default async function BacktestPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  return <BacktestView initialMint={q.mint ?? ""} initialUsd={Number(q.positionUsd) || 5000} />;
}
