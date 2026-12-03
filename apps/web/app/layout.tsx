import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { loadConfig } from "@steward/adapters";
import { Nav } from "@/components/nav";
import { Providers } from "@/components/providers";
import { Logo } from "@/components/ui";
import "./globals.css";

const sans = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Steward · Exit desk for Solana tokens", template: "%s · Steward" },
  description: "What a long-tail Solana position really sells for, how long a clean exit takes, and a guarded plan to get out.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f6f9" },
    { media: "(prefers-color-scheme: dark)", color: "#090c14" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const live = loadConfig().enableLive;
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body className="min-h-screen antialiased">
        <Providers>
          <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-panel focus:px-3 focus:py-2">
            Skip to content
          </a>
          <header className="sticky top-0 z-40 border-b border-line bg-[color-mix(in_srgb,var(--bg)_80%,transparent)] backdrop-blur-xl">
            <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5 sm:gap-6">
              <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="Steward home">
                <Logo />
                <span className="leading-tight">
                  <span className="block text-[0.95rem] font-semibold tracking-tight">Steward</span>
                  <span className="hidden text-[0.68rem] text-faint sm:block">Exit desk for Solana tokens</span>
                </span>
              </Link>
              <div className="min-w-0 flex-1">
                <Nav />
              </div>
              <span
                className={`hidden shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium md:inline-flex ${
                  live ? "border-[color-mix(in_srgb,var(--warn)_40%,var(--line))] text-warn" : "border-line text-muted"
                }`}
                title={live ? "Live mode is enabled on this server. Every live tranche still needs your Phantom signature." : "Paper mode: real quotes, simulated fills, no funds move."}
              >
                <ShieldCheck size={14} />
                {live ? "Live mode available" : "Paper mode"}
              </span>
            </div>
          </header>
          <main id="main" className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:pt-8">
            {children}
          </main>
          <footer className="border-t border-line">
            <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
              <p>
                Market, pool, holder and wallet data by{" "}
                <a className="font-medium text-text underline decoration-line-strong underline-offset-2 hover:decoration-text" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
                  CoinGecko
                </a>
                . Swap quotes and routing by{" "}
                <a className="font-medium text-text underline decoration-line-strong underline-offset-2 hover:decoration-text" href="https://jup.ag" target="_blank" rel="noreferrer">
                  Jupiter
                </a>
                .
              </p>
              <p>Hover any dotted figure to see its source. Not financial advice.</p>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
