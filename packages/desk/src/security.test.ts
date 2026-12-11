import { describe, expect, it } from "vitest";
import { securityChips } from "./security";

const states = (s: Parameters<typeof securityChips>[0]) => securityChips(s).map((c) => c.state);

describe("securityChips", () => {
  it("is green only on an explicit no", () => {
    expect(states({ mintAuthority: "no", freezeAuthority: "no", honeypot: "no" })).toEqual(["clear", "clear", "clear"]);
  });

  it("treats a missing authority as unknown, not cleared", () => {
    expect(states({ mintAuthority: null, freezeAuthority: null, honeypot: "unknown" })).toEqual(["unknown", "unknown", "unknown"]);
    expect(states(undefined)).toEqual(["unknown", "unknown", "unknown"]);
  });

  it("is red for a live authority, an address or a honeypot flag", () => {
    expect(states({ mintAuthority: "yes", freezeAuthority: "2wmVCSfPxGPjrnMMn7rchp4uaeoTqN39mXFC2zhPdri9", honeypot: "yes" })).toEqual(["risk", "risk", "risk"]);
  });

  it("names each chip by its state", () => {
    expect(securityChips({ mintAuthority: "no", freezeAuthority: "yes", honeypot: "unknown" }).map((c) => c.label)).toEqual([
      "Mint authority off",
      "Freeze authority live",
      "Honeypot unknown",
    ]);
  });
});
