import { describe, expect, it } from "vitest";
import { fixtureRows, guardHolds, securityOf } from "./market";

const now = Date.parse("2026-12-11T12:00:00Z");
const race = { shareNowPct: 40, shareThenPct: 50, deltaPp: -10, sellers: 4, considered: 10, flagged: true };
const graduated = (minutesAgo: number) => ({
  stage: "graduated" as const,
  launchpad: "StonkFun",
  venue: "Meteora",
  note: "",
  graduatedAt: new Date(now - minutesAgo * 60_000).toISOString(),
});

describe("guardHolds", () => {
  it("holds nothing on a calm token", () => {
    expect(guardHolds({ holder: { ...race, flagged: false }, lpRemovedPct: 3 }, null, now)).toEqual([]);
  });

  it("names LP pull past the limit and a flagged holder race", () => {
    expect(guardHolds({ holder: race, lpRemovedPct: 40 }, null, now)).toEqual(["LP pull", "Holder race"]);
    expect(guardHolds({ holder: null, lpRemovedPct: 15 }, null, now)).toEqual([]);
  });

  it("holds a StonkFun coin that graduated under 20 minutes ago, and only that", () => {
    expect(guardHolds({ holder: null, lpRemovedPct: null }, graduated(5), now)).toEqual(["Cooldown"]);
    expect(guardHolds({ holder: null, lpRemovedPct: null }, graduated(25), now)).toEqual([]);
    expect(guardHolds({ holder: null, lpRemovedPct: null }, { ...graduated(5), launchpad: "pump.fun" }, now)).toEqual([]);
  });

  it("is sent on every row", () => {
    for (const row of fixtureRows()) expect(Array.isArray(row.heldBy)).toBe(true);
  });
});

describe("row security", () => {
  it("copies the token info values as they are, so the phone decides what null means", () => {
    expect(securityOf({ mintAuthority: "no", freezeAuthority: null, honeypot: "unknown" })).toEqual({ mintAuthority: "no", freezeAuthority: null, honeypot: "unknown" });
  });

  it("is sent on every row", () => {
    for (const row of fixtureRows()) expect(row.security).toBeDefined();
  });
});
