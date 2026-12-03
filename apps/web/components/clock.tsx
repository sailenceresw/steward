"use client";

import { useEffect, useState } from "react";

/** Minutes until the next hourly tick at the given minute past the hour. Empty until mounted, so server and client markup match. */
export function NextTick({ minute }: { minute: number }) {
  const [label, setLabel] = useState("");
  useEffect(() => {
    const update = () => {
      const now = new Date();
      const next = new Date(now);
      next.setUTCMinutes(minute, 0, 0);
      if (next <= now) next.setUTCHours(next.getUTCHours() + 1);
      const mins = Math.ceil((next.getTime() - now.getTime()) / 60_000);
      setLabel(`${String(next.getUTCHours()).padStart(2, "0")}:${String(minute).padStart(2, "0")} UTC · ${mins}m`);
    };
    update();
    const t = setInterval(update, 30_000);
    return () => clearInterval(t);
  }, [minute]);
  return <span suppressHydrationWarning>{label || `:${String(minute).padStart(2, "0")} UTC`}</span>;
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
