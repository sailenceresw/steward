"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, BookOpen, FlaskConical, ListChecks, Wallet } from "lucide-react";

const LINKS = [
  { href: "/", label: "Wallet", Icon: Wallet, match: (p: string) => p === "/" || p.startsWith("/report") || p.startsWith("/plan") },
  { href: "/runs", label: "Runs", Icon: ListChecks, match: (p: string) => p.startsWith("/run") },
  { href: "/results", label: "Results", Icon: BarChart3, match: (p: string) => p.startsWith("/results") },
  { href: "/backtest", label: "Backtest", Icon: FlaskConical, match: (p: string) => p.startsWith("/backtest") },
  { href: "/about", label: "Method", Icon: BookOpen, match: (p: string) => p.startsWith("/about") },
];

export function Nav() {
  const path = usePathname() ?? "/";
  return (
    <nav className="-mx-1 flex items-center gap-1 overflow-x-auto" aria-label="Main">
      {LINKS.map(({ href, label, Icon, match }) => {
        const active = match(path);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors ${
              active ? "bg-panel-2 text-text" : "text-muted hover:bg-panel-2 hover:text-text"
            }`}
          >
            <Icon size={15} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
