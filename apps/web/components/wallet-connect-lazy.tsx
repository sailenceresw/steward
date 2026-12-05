"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

const Live = dynamic(() => import("./wallet-connect-live"), { ssr: false, loading: () => <span className="btn">Connecting…</span> });

/**
 * "Connect Phantom" on a page that does not need the wallet to render. The wallet adapter and
 * web3 code load only when the button is pressed, then the wallet picker opens straight away.
 */
export function WalletConnectLazy({ onAddress }: { onAddress: (address: string) => void }) {
  const [on, setOn] = useState(false);
  if (on) return <Live onAddress={onAddress} openNow />;
  return (
    <button type="button" className="btn" onClick={() => setOn(true)}>
      Connect Phantom
    </button>
  );
}
