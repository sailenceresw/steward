import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("Coingecko credit", () => {
  it("reads exactly \"Data by Coingecko API\" wherever it is shown", () => {
    expect(read("components/cg-credit.tsx")).toContain('export const CG_CREDIT = "Data by Coingecko API";');
    for (const f of ["app/layout.tsx", "lib/og-card.tsx", "app/api/actions/run/[runId]/icon/route.tsx"]) expect(read(f)).toContain("Data by Coingecko API");
  });
});
