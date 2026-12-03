"use client";

import dynamic from "next/dynamic";
import { useWallet } from "@solana/wallet-adapter-react";

// The adapter's button reads window state, so it renders on the client only.
const MultiButton = dynamic(async () => (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton, {
  ssr: false,
  loading: () => <span className="btn">Connect Phantom</span>,
});

/** Phantom connect button. Says what it does until a wallet is connected, then shows the address. */
export function WalletButton() {
  const { publicKey, connecting } = useWallet();
  if (publicKey) return <MultiButton />;
  return <MultiButton>{connecting ? "Connecting…" : "Connect Phantom"}</MultiButton>;
}
