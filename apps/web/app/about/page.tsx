import { Bot, Calculator, ChefHat, Clock, FlaskConical, Gauge, LineChart, ListOrdered, ShieldCheck, Target, Users } from "lucide-react";
import type { ReactNode } from "react";
import { KITCHEN_STATIONS } from "@steward/core";
import { KitchenView } from "@/components/kitchen/kitchen-view";
import { sampleRuns } from "@/lib/sample-runs";

export const metadata = { title: "Method" };

const ROWS: Array<{ Icon: typeof Gauge; title: string; text: ReactNode }> = [
  { Icon: LineChart, title: "Marked value", text: "Coingecko wallet balances: your balance times the Coingecko onchain price. This is what a portfolio tracker shows." },
  { Icon: Gauge, title: "Sells for today", text: "A live Jupiter quote for selling the whole position into USDC, right now. This is what you would actually get." },
  { Icon: Calculator, title: "Price impact", text: "Jupiter quotes at a small probe size, a quarter, half and all of the position. Impact at each size is how far the average fill falls below the probe price." },
  { Icon: Clock, title: "Days to a clean exit", text: "Each hour can take the smaller of the impact-limited size and your share of that hour's usual volume. Usual volume per hour comes from seven days of hourly pool candles on Coingecko." },
  { Icon: Users, title: "Holder race", text: "Coingecko top holders, minus pool accounts. For the top ten, their token transfers over seven days (swaps and moves to exchanges) rebuild their holding a week ago. The flag trips when their combined share fell by more than two percentage points." },
  { Icon: ListOrdered, title: "Exit plan", text: "The planner fills the busiest hours before the deadline first, keeps every sale under both limits, and tells you if anything would be left over." },
  { Icon: ShieldCheck, title: "Safety checks", text: "Before every sale: kill switch, deadline, a price check between Jupiter and Coingecko (holds back above 2%), your price floor, a fresh impact quote, share of last hour's volume, and the holder alarm, which pauses the run." },
  { Icon: Target, title: "Fill score", text: "Each fill price against the volume-weighted price of pool trades in the same minute, from Coingecko trades by time range." },
  { Icon: FlaskConical, title: "Backtest", text: "Today's Jupiter impact curve, scaled by pool depth rebuilt from Coingecko liquidity events, replayed against past hourly volume and trades, next to selling all at once, holding and a Naive DCA of equal hourly slices. Always labelled as an estimate." },
];

export default function About() {
  const runs = sampleRuns();
  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div className="space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Where every number comes from</h1>
        <p className="max-w-2xl text-base leading-relaxed text-muted">
          All the maths runs in a deterministic core with unit tests. Hover any dotted figure in the app to see the exact endpoint and the time it was fetched.
        </p>
      </div>

      <section id="kitchen" className="scroll-mt-24 space-y-4">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            <ChefHat size={20} className="text-accent" /> The exit kitchen
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
            A sale moves through Steward the way an order moves through a kitchen. Each step on screen is one event from the run&apos;s log, and every figure is read from that event.
            These are two real paper exits recorded on 5 December 2026 with live Coingecko and Jupiter data.
          </p>
        </div>
        <ol className="grid gap-2 sm:grid-cols-2">
          {KITCHEN_STATIONS.map((st, i) => (
            <li key={st.id} className="card flex gap-3 p-3 text-sm">
              <span className="font-mono text-xs text-faint">{i + 1}</span>
              <span>
                <b className="text-text">{st.name}.</b> <span className="text-muted">{st.does}</span>
              </span>
            </li>
          ))}
        </ol>
        {runs.map((r) => (
          <div key={r.key} className="card space-y-3 p-4 sm:p-5">
            <div>
              <h3 className="font-semibold">{r.title}</h3>
              <p className="mt-0.5 text-sm text-muted">{r.note}</p>
            </div>
            <KitchenView steps={r.steps} height={260} />
          </div>
        ))}
      </section>

      <div className="card flex gap-4 p-5">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
          <Bot size={20} />
        </span>
        <div>
          <h2 className="font-semibold">The AI never types a number</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            Four Claude agents translate your rule, choose extra data, suggest the next step and write text. Their text uses placeholders that are filled from the event log, and a
            check rejects any digit outside one. If a model's answer fails its check, Steward falls back to rules and templates.
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {ROWS.map(({ Icon, title, text }) => (
          <div key={title} className="card p-5">
            <div className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-panel-2 text-accent">
                <Icon size={16} />
              </span>
              <h3 className="font-semibold">{title}</h3>
            </div>
            <p className="mt-2.5 text-sm leading-relaxed text-muted">{text}</p>
          </div>
        ))}
      </div>

      <div className="card-quiet p-5 text-sm leading-relaxed text-muted">
        <b className="text-text">Paper mode</b> is the default: live Jupiter quotes, simulated fills, no keys and no funds. <b className="text-text">Live mode</b> asks Phantom to sign each
        sale. Jupiter lands the swap and Steward reads the fill back from the chain. Steward never holds a private key.
      </div>
    </div>
  );
}
