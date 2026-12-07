"use client";

import { useEffect, useState } from "react";

/** Time of the next scheduled tick, every `everyMinutes` on the clock. Empty until mounted, so server and client markup match. */
export function NextTick({ everyMinutes }: { everyMinutes: number }) {
  const [label, setLabel] = useState("");
  useEffect(() => {
    const update = () => {
      const step = everyMinutes * 60_000;
      const next = new Date(Math.floor(Date.now() / step) * step + step);
      const mins = Math.max(1, Math.ceil((next.getTime() - Date.now()) / 60_000));
      setLabel(`${String(next.getUTCHours()).padStart(2, "0")}:${String(next.getUTCMinutes()).padStart(2, "0")} UTC · ${mins}m`);
    };
    update();
    const t = setInterval(update, 15_000);
    return () => clearInterval(t);
  }, [everyMinutes]);
  return <span suppressHydrationWarning>{label || `every ${everyMinutes} min`}</span>;
}

/** Running UTC clock for the header. */
export function UtcClock() {
  const [now, setNow] = useState<string>("");
  useEffect(() => {
    const update = () => setNow(new Date().toISOString().slice(11, 19));
    update();
    const t = setInterval(update, 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="num text-xs text-muted" suppressHydrationWarning>
      {now || "--:--:--"} <span className="text-faint">UTC</span>
    </span>
  );
}
