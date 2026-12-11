/** Mint authority, freeze authority and honeypot flag as CoinGecko's token info sends them. */
export type TokenSecurity = { mintAuthority: string | null; freezeAuthority: string | null; honeypot: string | null };

/** Red for a live risk, grey when nobody knows, green only when CoinGecko says it is cleared. */
export type ChipState = "risk" | "unknown" | "clear";

export type SecurityChip = { key: "mint" | "freeze" | "honeypot"; label: string; state: ChipState };

const NO = new Set(["no", "false", "none"]);
const YES = new Set(["yes", "true"]);

/**
 * An authority is cleared only on an explicit "no". A missing value is unknown, not cleared: CoinGecko
 * sends null for some mints that do have an authority. Anything else, "yes" or an address, is live.
 */
function authority(value: string | null | undefined): ChipState {
  if (value === null || value === undefined || value.trim() === "") return "unknown";
  return NO.has(value.trim().toLowerCase()) ? "clear" : "risk";
}

function honeypot(value: string | null | undefined): ChipState {
  const v = (value ?? "").trim().toLowerCase();
  if (YES.has(v)) return "risk";
  if (NO.has(v)) return "clear";
  return "unknown";
}

const WORD: Record<SecurityChip["key"], Record<ChipState, string>> = {
  mint: { risk: "Mint authority live", unknown: "Mint authority unknown", clear: "Mint authority off" },
  freeze: { risk: "Freeze authority live", unknown: "Freeze authority unknown", clear: "Freeze authority off" },
  honeypot: { risk: "Honeypot flagged", unknown: "Honeypot unknown", clear: "Not a honeypot" },
};

/** The three risk chips for a token, in a fixed order. All grey when the server sent nothing. */
export function securityChips(security: TokenSecurity | null | undefined): SecurityChip[] {
  const states: [SecurityChip["key"], ChipState][] = [
    ["mint", authority(security?.mintAuthority)],
    ["freeze", authority(security?.freezeAuthority)],
    ["honeypot", honeypot(security?.honeypot)],
  ];
  return states.map(([key, state]) => ({ key, state, label: WORD[key][state] }));
}
