import { describe, expect, it } from "vitest";
import { friendlyError } from "../lib/errors";

describe("upstream errors shown to people", () => {
  it("names the provider and says what to do, without the URL or body", () => {
    const cg = friendlyError('HTTP 404 from https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/X/pools?page=1: {"status":{"error_code":404}}');
    expect(cg).toEqual({ message: "Coingecko has no data for this token or address.", status: 404 });
    expect(friendlyError("HTTP 429 from https://api.jup.ag/swap/v2/order?x=1: slow down")).toEqual({ message: "Jupiter is rate limiting requests right now. Try again in a minute.", status: 503 });
    expect(friendlyError("HTTP 502 from https://pro-api.coingecko.com/api/v3/x: bad gateway").message).toBe("Coingecko had an error (502). Try again in a minute.");
    expect(friendlyError("HTTP 401 from https://pro-api.coingecko.com/api/v3/x: no key").message).toMatch(/API key/);
  });

  it("leaves messages already written for people alone", () => {
    expect(friendlyError("That is not a Solana address")).toEqual({ message: "That is not a Solana address", status: null });
  });
});

describe("missing stored records", () => {
  it("answers 404 for a run, report or group that does not exist", () => {
    expect(friendlyError("Run not found")).toEqual({ message: "Run not found", status: 404 });
    expect(friendlyError("Report not found")).toEqual({ message: "Report not found", status: 404 });
    expect(friendlyError("Wallet exit not found")).toEqual({ message: "Wallet exit not found", status: 404 });
    expect(friendlyError("Run not found in the cache, retry").status).toBeNull();
  });
});
