import { describe, expect, spyOn, test } from "bun:test";
import { withTimeout } from "../src/agent/bounded.ts";

describe("withTimeout", () => {
  const LIMIT_MS = 54_321; // only this test uses this value, so it identifies the timer
  const cases: [string, () => Promise<unknown>][] = [
    ["the work finishes", async () => 1],
    ["the work fails", async () => { throw new Error("x"); }],
    ["the work throws at once", () => { throw new Error("x"); }],
  ];
  for (const [name, work] of cases) {
    test(`clears its timer when ${name}`, async () => {
      const set = spyOn(globalThis, "setTimeout");
      const clear = spyOn(globalThis, "clearTimeout");
      try {
        await withTimeout(work, LIMIT_MS).catch(() => undefined);
        const mine = set.mock.calls.findIndex((c) => c[1] === LIMIT_MS);
        expect(mine).toBeGreaterThanOrEqual(0);
        const timer = set.mock.results[mine]!.value as ReturnType<typeof setTimeout>;
        const cleared = clear.mock.calls.some((c) => c[0] === timer);
        clearTimeout(timer); // so that a failing run does not stay open
        expect(cleared).toBe(true);
      } finally {
        set.mockRestore();
        clear.mockRestore();
      }
    });
  }
});
