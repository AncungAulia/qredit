import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { ATTACKS } from "@/config/attacks";

test("the list holds the design's eleven attacks and the four of vault v2, once each", () => {
  const ids = ATTACKS.map((a) => a.id);
  expect(ids.length).toBe(15);
  expect(new Set(ids).size).toBe(15);
  expect(ids).toEqual(expect.arrayContaining(["supplier-over-price", "buy-from-owner", "non-owner-close-rotate", "settle-before-review", "trapped-owner-claim"]));
});

test("the owner-claim attack names the v2 refusal", () => {
  expect(ATTACKS.find((a) => a.id === "trapped-owner-claim")!.stoppedBy).toContain("OwnerClaimNotAhead");
});

test("every recorded hash has the right shape and nothing is guessed", () => {
  for (const a of ATTACKS) {
    if (a.txHash === null) continue;
    expect(a.txHash.kind === "evm" ? /^0x[0-9a-f]{64}$/.test(a.txHash.hash) : /^(0x)?[0-9A-F]{64}$/.test(a.txHash.hash)).toBe(true);
  }
  // Only unit-tested, never run on testnet.
  for (const id of ["supplier-over-price", "widening"]) expect(ATTACKS.find((a) => a.id === id)!.txHash).toBeNull();
});

test("every attack tied to a listed business cites a hash the attack recording wrote down", () => {
  const recorded = readFileSync(join(__dirname, "../../../../../engine/attacks-v2.json"), "utf8");
  const tied = ATTACKS.filter((a) => a.slug !== undefined);
  expect(tied.length).toBeGreaterThan(0);
  for (const a of tied) expect(recorded).toContain(a.txHash!.hash);
});
