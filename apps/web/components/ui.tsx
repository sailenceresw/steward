import { AlertTriangle, CheckCircle2, Info, Loader2, XCircle } from "lucide-react";
import type { ReactNode } from "react";

export type Tone = "good" | "warn" | "bad" | "info" | "neutral" | "accent";

const TONE_CHIP: Record<Tone, string> = {
  good: "bg-good-soft text-good",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
  info: "bg-accent-soft text-accent-text",
  accent: "bg-accent-soft text-accent-text",
  neutral: "bg-panel-2 text-muted",
};

export function Badge({ tone = "neutral", children, className = "", title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={`chip ${TONE_CHIP[tone]} ${className}`}>
      {children}
    </span>
  );
}

/** Steward mark: a door with an arrow leaving it. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="stw-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--accent-2)" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="30" height="30" rx="9" fill="url(#stw-g)" />
      <path d="M11 8.5h7.5a1.5 1.5 0 0 1 1.5 1.5v3" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      <path d="M20 19v3a1.5 1.5 0 0 1-1.5 1.5H11a1.5 1.5 0 0 1-1.5-1.5V10" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      <path d="M14.5 16h10m0 0-3.2-3.2M24.5 16l-3.2 3.2" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const BANNER: Record<Exclude<Tone, "accent" | "neutral">, { cls: string; Icon: typeof Info }> = {
  info: { cls: "border-[color-mix(in_srgb,var(--accent)_25%,var(--line))] bg-accent-soft text-text", Icon: Info },
  good: { cls: "border-[color-mix(in_srgb,var(--good)_30%,var(--line))] bg-good-soft text-text", Icon: CheckCircle2 },
  warn: { cls: "border-[color-mix(in_srgb,var(--warn)_30%,var(--line))] bg-warn-soft text-text", Icon: AlertTriangle },
  bad: { cls: "border-[color-mix(in_srgb,var(--bad)_30%,var(--line))] bg-bad-soft text-text", Icon: XCircle },
};
const BANNER_ICON: Record<keyof typeof BANNER, string> = { info: "text-accent", good: "text-good", warn: "text-warn", bad: "text-bad" };

export function Banner({ tone = "info", title, children, action }: { tone?: keyof typeof BANNER; title?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  const { cls, Icon } = BANNER[tone];
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={`rise flex items-start gap-3 rounded-xl border p-3.5 text-sm ${cls}`}>
      <Icon size={18} className={`mt-0.5 shrink-0 ${BANNER_ICON[tone]}`} />
      <div className="min-w-0 flex-1">
        {title ? <div className="font-semibold">{title}</div> : null}
        {children ? <div className={title ? "mt-0.5 text-muted" : ""}>{children}</div> : null}
      </div>
      {action}
    </div>
  );
}

export function Spinner({ size = 16, className = "" }: { size?: number; className?: string }) {
  return <Loader2 size={size} className={`animate-spin ${className}`} />;
}

const STEPS = ["Check wallet", "Plan exit", "Run and track"];

/** Where the user is in the three-step flow. */
export function Stepper({ step }: { step: 1 | 2 | 3 }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" aria-label="Progress">
      {STEPS.map((label, i) => {
        const n = i + 1;
        const state = n < step ? "done" : n === step ? "now" : "next";
        return (
          <li key={label} className="flex items-center gap-2" aria-current={state === "now" ? "step" : undefined}>
            <span
              className={`grid h-5 w-5 place-items-center rounded-full text-[0.65rem] font-bold ${
                state === "done" ? "bg-good text-white" : state === "now" ? "bg-accent text-white" : "bg-panel-3 text-faint"
              }`}
            >
              {state === "done" ? "✓" : n}
            </span>
            <span className={state === "now" ? "font-semibold text-text" : state === "done" ? "text-muted" : "text-faint"}>{label}</span>
            {n < STEPS.length ? <span className="mx-1 h-px w-6 bg-line-strong" aria-hidden="true" /> : null}
          </li>
        );
      })}
    </ol>
  );
}

/** Headline figure with a label and an optional hint underneath. */
export function Kpi({ label, children, hint, tone, icon }: { label: ReactNode; children: ReactNode; hint?: ReactNode; tone?: "good" | "warn" | "bad"; icon?: ReactNode }) {
  const color = tone === "good" ? "text-good" : tone === "warn" ? "text-warn" : tone === "bad" ? "text-bad" : "";
  return (
    <div className="card p-4 sm:p-5">
      <div className="flex items-center gap-2 text-xs font-medium text-muted">
        {icon}
        {label}
      </div>
      <div className={`mt-2 text-2xl font-semibold tracking-tight num sm:text-[1.7rem] ${color}`}>{children}</div>
      {hint ? <div className="mt-1 text-xs text-muted">{hint}</div> : null}
    </div>
  );
}

const AVATAR_HUES = [252, 192, 158, 28, 340, 210, 280, 48];

/** Coloured initials for a token. Stable per mint. */
export function TokenAvatar({ symbol, mint, size = 40 }: { symbol: string; mint: string; size?: number }) {
  let h = 0;
  for (const c of mint) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hue = AVATAR_HUES[h % AVATAR_HUES.length];
  return (
    <span
      aria-hidden="true"
      className="grid shrink-0 place-items-center rounded-xl font-bold text-white"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.34,
        background: `linear-gradient(135deg, hsl(${hue} 75% 58%), hsl(${(hue + 40) % 360} 70% 45%))`,
      }}
    >
      {(symbol || "?").replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "?"}
    </span>
  );
}

export function ProgressBar({ value, tone = "accent", className = "" }: { value: number; tone?: "accent" | "good"; className?: string }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className={`h-2 overflow-hidden rounded-full bg-panel-3 ${className}`} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div
        className={`h-full rounded-full transition-[width] duration-500 ${tone === "good" ? "bg-good" : ""}`}
        style={{ width: `${pct}%`, background: tone === "accent" ? "linear-gradient(90deg, var(--accent), var(--accent-2))" : undefined }}
      />
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
      <div className="grid h-11 w-11 place-items-center rounded-full bg-panel-2 text-muted">{icon}</div>
      <div className="font-semibold">{title}</div>
      {children ? <p className="max-w-sm text-sm text-muted">{children}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

/** Plain-language read of how hard a position is to exit. */
export function exitVerdict(days: number | null | undefined, haircutBps: number | null | undefined): { tone: "good" | "warn" | "bad"; label: string } {
  if (days === null || days === undefined || !Number.isFinite(days)) return { tone: "bad", label: "No clean exit" };
  if (days <= 1 && (haircutBps ?? 0) <= 300) return { tone: "good", label: "Easy exit" };
  if (days <= 7) return { tone: "warn", label: "Takes time" };
  return { tone: "bad", label: "Hard to exit" };
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function shortAddr(a: string | null | undefined) {
  return a ? `${a.slice(0, 4)}…${a.slice(-4)}` : "";
}

export function utc(iso: string) {
  return `${iso.slice(0, 16).replace("T", " ")} UTC`;
}
