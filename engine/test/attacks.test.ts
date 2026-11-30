import { expect, test } from "bun:test";
import {
  applyOrderCalldata, decodeApplyInput, isRecorded, junkEcdsaSignature, KIND, lastApplied, OFFLINE_EVIDENCE, outcome, pickInReview,
  policyOrder, revertedText,
} from "../src/setup/attacks.ts";
import { recordRefusal, recordStep, type Run } from "../src/setup/smoke-run.ts";

const run = (): Run => ({ vault: "0x00000000000000000000000000000000000000aa", startBlock: 1, txs: {}, refusals: {} });

test("the junk signature is 65 bytes, ECDSA-shaped", () => {
  const sig = junkEcdsaSignature();
  expect((sig.length - 2) / 2).toBe(65);
  expect(sig.endsWith("1b")).toBe(true);
});

test("a junk-signature order round-trips through the calldata", () => {
  const order = policyOrder(KIND.Close, 4n, 1_000n);
  expect(order).toEqual({ kind: 8, target: "0x0000000000000000000000000000000000000000", value: 0n, nonce: 4n, expiry: 1_600n });
  const data = applyOrderCalldata(order, junkEcdsaSignature());
  expect(data.slice(0, 10)).toMatch(/^0x[0-9a-f]{8}$/);
  expect(decodeApplyInput(data)).toEqual({ order, sig: junkEcdsaSignature() });
  const cap = policyOrder(KIND.LowerDailyCap, 0n, 10n, 60n, 5n);
  expect([cap.kind, cap.value, cap.expiry]).toEqual([2, 5n, 70n]);
});

test("input of another call does not decode as an applyOrder", () => {
  expect(decodeApplyInput("0xdeadbeef")).toBeNull();
  expect(decodeApplyInput("0x")).toBeNull();
});

test("the in-review pick needs status InReview and a review that has not ended", () => {
  const rows = [
    { id: 1n, status: 3, reviewEnds: 50n }, { id: 2n, status: 2, reviewEnds: 90n }, { id: 3n, status: 2, reviewEnds: 500n },
  ];
  expect(pickInReview(rows, 100n)).toBe(3n);
  expect(pickInReview(rows, 600n)).toBeNull();
  expect(pickInReview([], 1n)).toBeNull();
});

test("the last applied order is the newest by block then log index", () => {
  const a = { blockNumber: 5n, logIndex: 9, transactionHash: "0xa" as const };
  const b = { blockNumber: 7n, logIndex: 1, transactionHash: "0xb" as const };
  const c = { blockNumber: 7n, logIndex: 3, transactionHash: "0xc" as const };
  expect(lastApplied([b, a, c])?.transactionHash).toBe("0xc");
  expect(lastApplied([])).toBeNull();
});

test("only a recorded hash or a real refusal ends a step; skips and surprises run again", () => {
  const r = run();
  expect(isRecorded(r, "x")).toBe(false);
  r.refusals.x = outcome.skipped("no order in review");
  expect(isRecorded(r, "x")).toBe(false);
  r.refusals.x = outcome.unexpected("simulation succeeded");
  expect(isRecorded(r, "x")).toBe(false);
  r.refusals.x = outcome.refused("BadNonce");
  expect(isRecorded(r, "x")).toBe(true);
  r.txs.y = "0x1";
  expect(isRecorded(r, "y")).toBe(true);
});

test("a reverted receipt is written with its status and block", () => {
  expect(revertedText("NotSpender", "reverted", 12n)).toBe("REFUSED NotSpender; tx mined with status 0 (reverted) in block 12");
});

test("the shared record helpers keep a hash and its refusal once", async () => {
  const r = run();
  await recordStep(r.txs, "a", async () => "0x1", () => {});
  await recordRefusal(r, "a", async () => "REFUSED NotSpender", () => {});
  expect(r.txs.a).toBe("0x1");
  expect(r.refusals.a).toBe("REFUSED NotSpender");
});

test("the offline evidence points at test files that exist and name the test", async () => {
  const root = `${import.meta.dir}/../..`;
  for (const e of OFFLINE_EVIDENCE) {
    for (const t of e.tests) {
      const [file, title] = t.split(": ") as [string, string];
      const text = await Bun.file(`${root}/${file}`).text();
      expect(text).toContain(title);
    }
  }
});
