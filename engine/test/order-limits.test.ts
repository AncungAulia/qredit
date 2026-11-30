import { describe, expect, test } from "bun:test";
import { handleOrder } from "../src/agent/pipeline.ts";
import type { SupplierRole } from "../src/setup/businesses.ts";
import { BUYER, keysOnChain, NOW, prices, setup, signRequest, vault, type Opts } from "./helpers/pipeline.ts";

const DEADLINE = NOW + 3600;
const DD = { service: "due-diligence", price: "300000" } as const;
type T = ReturnType<typeof setup>;

describe("the deadline is checked again before the first payment", () => {
  /** A signed order that starts with `start` seconds left and has `after` left once the buyer's key is read. */
  const slowCheck = (start: number, after: number, o: Opts = {}) => {
    let now = DEADLINE - start;
    return setup({
      ...DD, auth: signRequest(), ...o, now: () => now,
      readKey: async (a) => {
        if (a === BUYER) now = DEADLINE - after;
        return keysOnChain[a] ?? null;
      },
    });
  };
  async function expectExpired(t: T) {
    expect(await handleOrder(t.order, t.biz, t.deps)).toEqual({ status: "failed", reason: "expired" });
    expect(t.calls.relay).toEqual([]);
    expect([t.calls.planCalls, t.calls.writeCalls]).toEqual([0, 0]);
    expect(t.calls.decline).toEqual([]);
    expect(t.calls.deliver).toEqual([]);
    expect(t.calls.decisions).toHaveLength(1);
    expect(t.calls.decisions[0]).toMatchObject({ decision: "failed", reason: "expired", cost: 0n });
  }

  test("61 s left and 13 s of key reads: expired, with no payment, model call or decline", () => expectExpired(slowCheck(61, 48)));
  test("exactly the 60 s margin left: expired", () => expectExpired(slowCheck(600, 60)));
  test("one second less than the margin: expired", () => expectExpired(slowCheck(600, 59)));
  test("one second more than the margin: served", async () => {
    const t = slowCheck(600, 61);
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    expect(t.calls.relay).toEqual(["dataIndexer", "computeBasic"]);
  });
  test("an order that would also be declined for its price expires before it is planned", () => expectExpired(slowCheck(600, 48, { price: "50000" })));
  test("an unsigned order follows the same rule when the supplier lookups are slow", async () => {
    for (const [after, served] of [[60, false], [61, true]] as const) {
      let now = DEADLINE - 600;
      const t = setup({ ...DD, now: () => now });
      const get = t.deps.suppliers.get;
      t.deps.suppliers.get = async (...a) => { now = DEADLINE - after; return get(...a); };
      if (served) expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
      else await expectExpired(t);
    }
  });
  test("a fully paid order is still delivered, without a second payment", async () => {
    const t = slowCheck(61, 48, { prepaid: ["dataIndexer", "computeBasic"] });
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    expect([t.calls.relay, t.calls.planCalls]).toEqual([[], 0]);
  });
  test("a partly paid order still continues as before", async () => {
    const t = slowCheck(61, 48, { prepaid: ["dataIndexer"] });
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    expect([t.calls.relay, t.calls.planCalls]).toEqual([["computeBasic"], 0]);
  });
  test("a normal order is served", async () => {
    const t = slowCheck(3600, 3587);
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    expect(t.calls.relay).toEqual(["dataIndexer", "computeBasic"]);
  });
});

describe("the cost probe before a signature decline has a time limit", () => {
  const MARKER = "https://user:pw@rpc.example";
  const never = () => new Promise<never>(() => {});
  /** An order with an invalid signature; `probes` gives the chain reads for dataIndexer, computeBasic and computeDeep. */
  const invalid = (probes: (() => Promise<bigint>)[], costProbeMs = 40) => {
    const t = setup({ ...DD, auth: signRequest({ input: "x" }), timing: { costProbeMs } });
    let started = 0;
    t.deps.paidOnChain = () => probes[started++]!();
    return { t, started: () => started };
  };
  const PROBE_ERROR = "order 7: cost probe failed";
  const PROBE_LATE = "order 7: cost probe out of time";
  const probeLogs = (t: T) => t.logs.filter((l) => l.includes("probe"));
  async function expectDeclined(t: T, paid: SupplierRole[]) {
    const started = performance.now();
    expect(await handleOrder(t.order, t.biz, t.deps)).toMatchObject({ status: "declined", code: 5 });
    expect(performance.now() - started).toBeLessThan(2000);
    expect(t.calls.decline).toEqual([[vault, 7n, 5]]);
    expect([t.calls.relay, t.calls.suppliers]).toEqual([[], []]);
    expect(t.calls.decisions).toHaveLength(1);
    expect(t.calls.decisions[0]).toMatchObject({
      decision: "declined", cost: paid.reduce((sum, role) => sum + prices[role], 0n), suppliers: paid.map((role) => ({ role, amount: prices[role].toString() })),
    });
  }

  test("a probe that never answers: declined without a cost, and no further read starts", async () => {
    const { t, started } = invalid([never, never, never]);
    await expectDeclined(t, []);
    expect(started()).toBe(1);
    expect(probeLogs(t)).toEqual([PROBE_LATE]);
  }, 3000);
  test("a probe that is partly done: declined with the cost found so far", async () => {
    const { t } = invalid([async () => prices.dataIndexer, never, never]);
    await expectDeclined(t, ["dataIndexer"]);
    expect(probeLogs(t)).toEqual([PROBE_LATE]);
  }, 3000);
  test("a probe that ends in time: the whole cost, without a probe log line", async () => {
    const { t } = invalid([async () => prices.dataIndexer, async () => prices.computeBasic, async () => 0n]);
    await expectDeclined(t, ["dataIndexer", "computeBasic"]);
    expect(probeLogs(t)).toEqual([]);
  });
  test("late results and late errors change nothing, start nothing and are not unhandled", async () => {
    const seen: unknown[] = [];
    const onUnhandled = (e: unknown) => { seen.push(e); };
    process.on("unhandledRejection", onUnhandled);
    try {
      const late = <V>(settle: () => V) => () => new Promise<V>((res, rej) => setTimeout(() => { try { res(settle()); } catch (e) { rej(e); } }, 90));
      for (const first of [late(() => prices.dataIndexer), late((): bigint => { throw new Error(MARKER); })]) {
        const { t, started } = invalid([first, async () => prices.computeBasic, async () => 0n], 20);
        // Closing takes longer than the late result, so a shared map would already hold it when the decision is posted.
        const decline = t.deps.operator.decline;
        t.deps.operator.decline = async (...a) => { await Bun.sleep(150); return decline(...a); };
        await expectDeclined(t, []);
        const logs = [...t.logs];
        await Bun.sleep(50);
        expect(started()).toBe(1);
        expect(t.logs).toEqual(logs);
        expect(probeLogs(t)).toEqual([PROBE_LATE]);
      }
      expect(seen).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
  test("a probe error is logged as a fixed text, and the other suppliers are still looked up", async () => {
    const { t } = invalid([async () => { throw new Error(MARKER); }, async () => prices.computeBasic, async () => 0n], 1000);
    await expectDeclined(t, ["computeBasic"]);
    expect(probeLogs(t)).toEqual([PROBE_ERROR]);
    expect(t.logs.join("\n")).not.toContain("rpc.example");
  });
  test("the expiry path at the start keeps its probe: no limit, and the error is logged as before", async () => {
    const t = setup({ now: DEADLINE, timing: { costProbeMs: 5 } });
    t.deps.paidOnChain = async () => { await Bun.sleep(40); return prices.dataIndexer; };
    expect(await handleOrder(t.order, t.biz, t.deps)).toEqual({ status: "failed", reason: "expired" });
    expect(t.calls.decisions[0]).toMatchObject({ cost: 50000n });
    const failing = setup({ now: DEADLINE });
    failing.deps.paidOnChain = async () => { throw new Error("rpc down"); };
    await handleOrder(failing.order, failing.biz, failing.deps);
    expect(failing.logs).toContain("chain probe failed: rpc down");
  });
});
