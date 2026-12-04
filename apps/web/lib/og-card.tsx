import type { ReactNode } from "react";

/** Preview image size for X, Telegram and Discord link cards. */
export const OG_SIZE = { width: 1200, height: 630 };

export const C = {
  bg: "#06080c",
  panel: "#0d121a",
  line: "#263142",
  text: "#e6ebf2",
  muted: "#8b96a8",
  faint: "#5b6678",
  good: "#34d399",
  warn: "#fbbf24",
  bad: "#fb7185",
  accent: "#7dd3fc",
};

/** The frame every share card uses: brand and label on top, the body, then the data credit. */
export function CardFrame({ label, right, children }: { label: string; right?: ReactNode; children: ReactNode }) {
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "52px 60px", background: C.bg, color: C.text, fontFamily: "sans-serif" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ width: 44, height: 44, borderRadius: 12, background: "linear-gradient(135deg, #38bdf8, #a78bfa)", display: "flex" }} />
          <div style={{ display: "flex", fontSize: 26, fontWeight: 700, letterSpacing: 6 }}>STEWARD</div>
          <div style={{ display: "flex", fontSize: 22, color: C.muted, letterSpacing: 3, marginLeft: 12 }}>{label}</div>
        </div>
        {right ?? null}
      </div>
      {children}
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 20, color: C.faint }}>
        <div style={{ display: "flex" }}>Market and pool data by CoinGecko · quotes and routing by Jupiter</div>
        <div style={{ display: "flex" }}>Solana exit desk</div>
      </div>
    </div>
  );
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", fontSize: 22, color: C.muted }}>{label}</div>
      <div style={{ display: "flex", fontSize: 56, fontWeight: 800, color: tone ?? C.text }}>{value}</div>
    </div>
  );
}

/** Absolute base URL for metadata: the production domain on Vercel, localhost otherwise. */
export function siteUrl(): URL {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL;
  return new URL(host ? `https://${host}` : `http://localhost:${process.env.PORT ?? 3000}`);
}
