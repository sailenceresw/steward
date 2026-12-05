"use client";

import { useEffect } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { Providers } from "./providers";
import { WalletButton } from "./wallet-button";

function Inner({ onAddress, openNow }: { onAddress: (a: string) => void; openNow: boolean }) {
  const { publicKey, connected } = useWallet();
  const { setVisible } = useWalletModal();
  useEffect(() => {
    if (openNow && !connected) setVisible(true);
    // Only on first mount: the visitor pressed the button that loaded this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (publicKey) onAddress(publicKey.toBase58());
  }, [publicKey, onAddress]);
  return <WalletButton />;
}

/** The wallet adapter with its own provider, loaded only when the visitor asks to connect. */
export default function WalletConnectLive({ onAddress, openNow }: { onAddress: (a: string) => void; openNow: boolean }) {
  return (
    <Providers>
      <Inner onAddress={onAddress} openNow={openNow} />
    </Providers>
  );
}
