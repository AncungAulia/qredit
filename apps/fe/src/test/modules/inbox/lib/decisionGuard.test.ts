import { expect, test, vi } from "vitest";
import { createDecisionGuard } from "@/modules/inbox/lib/decisionGuard";
import { TxFailed, TxReverted } from "@/modules/wallet/signer";

const TX = `0x${"ab".repeat(32)}` as const;
const UNKNOWN = new TxFailed(TX, "Sent, not confirmed.");
const on = () => true;
const gone = () => false;

/** A send that ends when the test says so. */
function slow() {
  let end!: (hash: `0x${string}`) => void;
  let fail!: (e: Error) => void;
  const send = vi.fn(() => new Promise<`0x${string}`>((ok, no) => ((end = ok), (fail = no))));
  return { send, end: () => end(TX), fail: (e: Error) => fail(e) };
}
const sends = () => vi.fn(async () => TX);

test("the same decision on the same order joins the one that is running", async () => {
  const decide = createDecisionGuard();
  const first = slow();
  const again = sends();
  const a = decide("v:5", "accept", gone, first.send);
  const b = decide("v:5", "accept", on, again);
  first.end();
  expect(await a).toBe(TX);
  expect(await b).toBe(TX);
  expect(first.send).toHaveBeenCalledTimes(1);
  expect(again).not.toHaveBeenCalled();
});

test("other orders do not wait", async () => {
  const decide = createDecisionGuard();
  void decide("v:5", "accept", on, slow().send);
  const other = sends();
  expect(await decide("v:6", "accept", on, other)).toBe(TX);
  expect(other).toHaveBeenCalledTimes(1);
});

test("the other decision waits, and is not sent when the first may have moved funds", async () => {
  const decide = createDecisionGuard();
  const first = slow();
  const reject = sends();
  const a = decide("v:5", "accept", on, first.send);
  const b = decide("v:5", "reject", on, reject);
  first.fail(UNKNOWN);
  await expect(a).rejects.toBe(UNKNOWN);
  await expect(b).rejects.toBe(UNKNOWN);
  expect(reject).not.toHaveBeenCalled();
});

test.each([
  ["was confirmed", (f: ReturnType<typeof slow>) => f.end()],
  ["sent nothing", (f: ReturnType<typeof slow>) => f.fail(new TxFailed(null, "no"))],
  ["was reverted", (f: ReturnType<typeof slow>) => f.fail(new TxReverted(TX, "no"))],
])("the other decision runs after one that %s, because its outcome is known (the chain refuses what is already decided)", async (_name, settle) => {
  const decide = createDecisionGuard();
  const first = slow();
  const reject = sends();
  const a = decide("v:5", "accept", on, first.send).catch(() => "failed");
  const b = decide("v:5", "reject", on, reject);
  expect(reject).not.toHaveBeenCalled();
  settle(first);
  await a;
  expect(await b).toBe(TX);
  expect(reject).toHaveBeenCalledTimes(1);
});

test.each([
  ["was confirmed", (f: ReturnType<typeof slow>) => f.end()],
  ["sent nothing", (f: ReturnType<typeof slow>) => f.fail(new TxFailed(null, "no"))],
])("a decision whose page left while it waited is not sent after one that %s, and the order is not blocked", async (_name, settle) => {
  const decide = createDecisionGuard();
  const first = slow();
  let shown = true;
  const waiting = sends();
  const a = decide("v:5", "reject", on, first.send).catch(() => "failed");
  const b = decide("v:5", "accept", () => shown, waiting);
  shown = false;
  settle(first);
  await a;
  // No hash: nothing was sent, so it is not a failure that may have moved funds.
  await expect(b).rejects.toMatchObject({ name: "TxFailed", hash: null });
  expect(waiting).not.toHaveBeenCalled();
  expect(await decide("v:5", "reject", on, sends())).toBe(TX);
});

test.each(["accept", "reject"] as const)("an unknown outcome that nobody saw is shown by the next %s before anything else is sent, also when its page has gone", async (next) => {
  const decide = createDecisionGuard();
  const first = slow();
  const a = decide("v:5", "accept", gone, first.send);
  first.fail(UNKNOWN);
  await expect(a).rejects.toBe(UNKNOWN);

  const again = sends();
  // This page leaves at once, so it did not show the failure either.
  await expect(decide("v:5", next, gone, again)).rejects.toBe(UNKNOWN);
  await expect(decide("v:5", next, on, again)).rejects.toBe(UNKNOWN);
  expect(again).not.toHaveBeenCalled();
  // It was shown without a retry, so the usual rule applies from here.
  expect(await decide("v:5", next, on, again)).toBe(TX);
  expect(again).toHaveBeenCalledTimes(1);
});

test("an unknown outcome that was seen, by the first page or by one that joined, is not kept", async () => {
  for (const [starter, joiner] of [[on, gone], [gone, on]]) {
    const decide = createDecisionGuard();
    const first = slow();
    const a = decide("v:5", "accept", starter!, first.send);
    const b = decide("v:5", "accept", joiner!, sends());
    first.fail(UNKNOWN);
    await expect(a).rejects.toBe(UNKNOWN);
    await expect(b).rejects.toBe(UNKNOWN);
    expect(await decide("v:5", "accept", on, sends())).toBe(TX);
  }
});

test("a send that fails before its first await does not block the order", async () => {
  const decide = createDecisionGuard();
  const broken = () => {
    throw new Error("at once");
  };
  await expect(decide("v:5", "accept", on, broken)).rejects.toThrow("at once");
  expect(await decide("v:5", "accept", on, sends())).toBe(TX);
});
