import bs58 from "bs58";
import nacl from "tweetnacl";

/** Detached ed25519 check of a Mobile Wallet Adapter signMessages payload. */
export function verifyWalletMessage(wallet: string, message: string, signatureBase64: string): boolean {
  try {
    const pub = bs58.decode(wallet);
    const sig = Buffer.from(signatureBase64, "base64");
    const msg = new TextEncoder().encode(message);
    if (pub.length !== 32) return false;
    if (sig.length === 64) return nacl.sign.detached.verify(msg, sig, pub);
    if (sig.length > 64) return nacl.sign.detached.verify(msg, sig.subarray(sig.length - 64), pub);
    return false;
  } catch {
    return false;
  }
}
