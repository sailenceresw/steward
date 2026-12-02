import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "Steward · Exit desk",
  description: "What a long-tail Solana position really sells for, how long a clean exit takes, and a guarded plan to get out.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <Providers>
          <header className="border-b border-line bg-panel">
            <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3">
              <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
                <span className="grid h-7 w-7 place-items-center rounded-md bg-accent text-sm text-white">S</span>
                Steward
                <span className="hidden text-sm font-normal text-muted sm:inline">exit desk</span>
              </Link>
              <nav className="flex gap-4 text-sm text-muted">
                <Link href="/" className="hover:text-text">Wallet</Link>
                <Link href="/runs" className="hover:text-text">Runs</Link>
                <Link href="/backtest" className="hover:text-text">Backtest</Link>
                <Link href="/about" className="hover:text-text">Method</Link>
              </nav>
              <span className="ml-auto chip bg-accent-soft text-accent">Paper mode by default</span>
            </div>
          </header>
          <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
          <footer className="mx-auto max-w-6xl px-4 pb-10 pt-4 text-xs text-muted">
            Market, pool, holder and wallet data by{" "}
            <a className="underline" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
              CoinGecko
            </a>
            . Swap quotes and routing by{" "}
            <a className="underline" href="https://jup.ag" target="_blank" rel="noreferrer">
              Jupiter
            </a>
            . Hover any underlined figure to see its source and fetch time. Nothing here is financial advice.
          </footer>
        </Providers>
      </body>
    </html>
  );
}
