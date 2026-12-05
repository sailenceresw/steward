import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import Link from "next/link";
import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { loadConfig } from "@steward/adapters";
import { UtcClock } from "@/components/clock";
import { StatusBar } from "@/components/desk";
import { Nav } from "@/components/nav";
import { ThemeToggle } from "@/components/theme-toggle";
import { siteUrl } from "@/lib/og-card";
import { THEME_SCRIPT } from "@/lib/theme";
import { Providers } from "@/components/providers";
import { Logo } from "@/components/ui";
import "./globals.css";

// Fonts ship with the app, so a build never depends on reaching Google Fonts.

export const metadata: Metadata = {
  title: { default: "Steward · Exit desk for Solana tokens", template: "%s · Steward" },
  description: "What a long-tail Solana position really sells for, how long a clean exit takes, and a guarded plan to get out.",
  // Link cards need absolute image URLs. X reads the Open Graph image once the card type is set.
  metadataBase: siteUrl(),
  openGraph: { siteName: "Steward", type: "website" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: "#06080c",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const cfg = loadConfig();
  const live = cfg.enableLive;
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">
        <Providers>
          <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-panel focus:px-3 focus:py-2">
            Skip to content
          </a>
          <header className="sticky top-0 z-40 border-b border-line bg-[color-mix(in_srgb,var(--bg)_85%,transparent)] backdrop-blur-xl">
            <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2.5 sm:gap-6">
              <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="Steward home">
                <Logo />
                <span className="leading-tight">
                  <span className="block font-mono text-[0.9rem] font-bold tracking-[0.14em]">STEWARD</span>
                  <span className="hidden font-mono text-[0.6rem] uppercase tracking-[0.12em] text-faint sm:block">Solana exit desk</span>
                </span>
              </Link>
              <div className="min-w-0 flex-1">
                <Nav />
              </div>
              <span className="hidden lg:inline">
                <UtcClock />
              </span>
              <ThemeToggle />
              <span
                className={`hidden shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[0.68rem] font-semibold uppercase tracking-wider md:inline-flex ${
                  live ? "border-[color-mix(in_srgb,var(--warn)_40%,var(--line))] text-warn" : "border-line text-muted"
                }`}
                title={live ? "Live mode is enabled on this server. Every live tranche still needs your Phantom signature." : "Paper mode: real quotes, simulated fills, no funds move."}
              >
                <ShieldCheck size={14} />
                {live ? "Live mode available" : "Paper mode"}
              </span>
            </div>
            <StatusBar cfg={cfg} />
          </header>
          <main id="main" className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:pt-8">
            {children}
          </main>
          <footer className="border-t border-line">
            <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
              <p>
                Market, pool, holder and wallet data:{" "}
                <a className="font-medium text-text underline decoration-line-strong underline-offset-2 hover:decoration-text" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
                  Data by CoinGecko API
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
