import { describe, expect, test } from "bun:test";
import { envelopeHash } from "@qredit/qore";
import type { PlanInput } from "../src/agent/llm.ts";
import { handleOrder } from "../src/agent/pipeline.ts";
import { createSuppliersClient, SupplierRefused } from "../src/agent/suppliers-client.ts";
import type { SupplierRole } from "../src/setup/businesses.ts";
import { ADDR, NOW, setup, vault, type Opts } from "./helpers/pipeline.ts";

const DD = { service: "due-diligence", price: "300000" } as const;

describe("counterparty happy path", () => {
  test("pays the indexer once, seals the report, delivers the stored hash", async () => {
    const t = setup();
    const out = await handleOrder(t.order, t.biz, t.deps);
    expect(out).toEqual({ status: "delivered", tx: "0xdel" });
    expect(t.calls.relay).toEqual(["dataIndexer"]);
    expect(t.calls.planCalls).toBe(0);
    const rep = t.report();
    expect(rep.verdict.label).toBe("A");
    expect(rep.generatedBy).toBe("facts-only");
    expect(rep.suppliers).toEqual([{ role: "dataIndexer", amount: "50000" }]);
    expect(t.calls.deliver[0]).toEqual([vault, 7n, envelopeHash(t.stored())]);
    expect(t.calls.decisions).toHaveLength(1);
    expect(t.calls.decisions[0]).toMatchObject({ decision: "delivered", cost: 50000n, suppliers: [{ role: "dataIndexer", amount: "50000" }] });
  });
  test("the verdict labels go to llm.write and a grounded write sets generatedBy", async () => {
    let seen: readonly string[] | undefined;
    const t = setup({ llm: { async write(o) { seen = o.labels; return { prose: { summary: "ok", findings: [] }, model: "m/x" }; } } });
    await handleOrder(t.order, t.biz, t.deps);
    expect(seen).toEqual(["F", "D", "C", "B", "A"]);
    expect(t.report().generatedBy).toBe("m/x");
  });
});

describe("crash recovery", () => {
  test("data already served: no relay, cost counts the catalog price; a closed order is already-closed", async () => {
    const a = setup({ prepaid: ["dataIndexer"] });
    expect((await handleOrder(a.order, a.biz, a.deps)).status).toBe("delivered");
    expect(a.calls.relay).toEqual([]);
    expect(a.calls.decisions[0]).toMatchObject({ cost: 50000n });
    const b = setup({ prepaid: ["dataIndexer"], closed: true });
    expect((await handleOrder(b.order, b.biz, b.deps)).status).toBe("already-closed");
    expect(b.calls.relay).toEqual([]);
  });
  test("a choice role paid in an earlier run is reused without asking the model", async () => {
    const t = setup({ ...DD, prepaid: ["dataIndexer", "computeBasic"] });
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    expect(t.calls.relay).toEqual([]);
    expect(t.calls.planCalls).toBe(0);
    expect(t.calls.decisions[0]).toMatchObject({ cost: 80000n });
  });
});

describe("crash recovery against post-payment funds", () => {
  test("run 1 pays then crashes before deliver; run 2 with no opex left still delivers without paying", async () => {
    const shared = new Set<SupplierRole>();
    const one = setup({ ...DD, shared, deliverThrow: true, llm: { async plan(o) { await o.pay("computeBasic"); return { model: "m" }; } } });
    expect((await handleOrder(one.order, one.biz, one.deps)).status).toBe("failed");
    expect(one.calls.relay).toEqual(["dataIndexer", "computeBasic"]);
    expect(one.calls.decisions[0]).toMatchObject({ decision: "failed", cost: 80000n });
    const two = setup({ ...DD, shared, opex: 0n });
    expect((await handleOrder(two.order, two.biz, two.deps)).status).toBe("delivered");
    expect(two.calls.relay).toEqual([]);
    expect(two.calls.planCalls).toBe(0);
    expect(two.calls.decisions[0]).toMatchObject({ decision: "delivered", cost: 80000n });
  });
  test("only computeDeep paid earlier: deep is reused and basic is never paid", async () => {
    const t = setup({ ...DD, prepaid: ["dataIndexer", "computeDeep"], opex: 40000n });
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    expect(t.calls.relay).toEqual([]);
    expect(t.calls.decisions[0]).toMatchObject({ cost: 150000n });
  });
  test("resume pays only the unpaid required roles and picks the cheapest usable choice", async () => {
    const t = setup({ ...DD, prepaid: ["computeDeep"] });
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    expect(t.calls.relay).toEqual(["dataIndexer"]);
    const u = setup({ ...DD, prepaid: ["dataIndexer"], opex: 50000n });
    await handleOrder(u.order, u.biz, u.deps);
    expect(u.calls.relay).toEqual(["computeBasic"]);
    expect(u.calls.planCalls).toBe(0);
  });
});

describe("chain-checked payment probe", () => {
  test("supplier says 402 but the chain shows the payment: no relay, waits for data, delivers", async () => {
    const t = setup({ chain: new Set<SupplierRole>(["dataIndexer"]) });
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    expect(t.calls.relay).toEqual([]);
    expect(t.calls.decisions[0]).toMatchObject({ cost: 50000n });
  });
  test("relay threw in run 1 after submitting; run 2 does not pay again", async () => {
    const chain = new Set<SupplierRole>();
    const one = setup({ chain, relayThrow: true });
    expect((await handleOrder(one.order, one.biz, one.deps)).status).toBe("failed");
    const two = setup({ chain });
    expect((await handleOrder(two.order, two.biz, two.deps)).status).toBe("delivered");
    expect(two.calls.relay).toEqual([]);
  });
  test("an expired order records the cost found on chain", async () => {
    const t = setup({ now: NOW + 3600, chain: new Set<SupplierRole>(["dataIndexer"]) });
    expect((await handleOrder(t.order, t.biz, t.deps)).reason).toBe("expired");
    expect(t.calls.decisions[0]).toMatchObject({ decision: "failed", cost: 50000n });
  });
});

describe("serialized tool callbacks", () => {
  test("plan rejects while a pay call is still in flight: one relay, computeBasic used", async () => {
    const t = setup({ ...DD, slowRelay: true, llm: { async plan(o) { void o.pay("computeBasic"); throw new Error("timeout"); } } });
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    expect(t.calls.relay.filter((x) => x === "computeBasic")).toHaveLength(1);
    expect(t.report().suppliers.map((x: { role: string }) => x.role)).toContain("computeBasic");
  });
  test("concurrent distinct roles: one relay, the other refused", async () => {
    const msgs: string[] = [];
    const t = setup({ ...DD, opex: 1_000_000n, llm: { async plan(o) { msgs.push(...(await Promise.all([o.pay("computeBasic"), o.pay("computeDeep")]))); return { model: "m" }; } } });
    await handleOrder(t.order, t.biz, t.deps);
    expect(t.calls.relay).toEqual(["dataIndexer", "computeBasic"]);
    expect(msgs[1]).toStartWith("refused");
  });
  test("concurrent same role: exactly one relay", async () => {
    const t = setup({ ...DD, llm: { async plan(o) { await Promise.all([o.pay("computeBasic"), o.pay("computeBasic")]); return { model: "m" }; } } });
    await handleOrder(t.order, t.biz, t.deps);
    expect(t.calls.relay).toEqual(["dataIndexer", "computeBasic"]);
  });
  test("pay after an honoured decline is refused", async () => {
    let msg = "";
    const t = setup({ ...DD, llm: { async plan(o) { await o.decline(1, "x"); msg = await o.pay("computeBasic"); return { model: "m" }; } } });
    const out = await handleOrder(t.order, t.biz, t.deps);
    expect(out).toMatchObject({ status: "declined", code: 1 });
    expect(msg).toStartWith("refused");
    expect(t.calls.relay).toEqual(["dataIndexer"]);
  });
  test("the default plan picks the cheapest when basic and deep are both affordable", async () => {
    const t = setup({ ...DD, opex: 1_000_000n });
    await handleOrder(t.order, t.biz, t.deps);
    expect(t.calls.relay).toEqual(["dataIndexer", "computeBasic"]);
  });
});

describe("retriable failures", () => {
  const retry = { status: "failed" as const, reason: "temporary failure; will retry" };
  const cases: [string, Opts][] = [
    ["relay throws", { relayThrow: true }],
    ["payRequest throws", { payThrow: true }],
    ["supplier 5xx or network error", { getError: new Error(`fetch failed ${ADDR}`) }],
    ["waitFor times out", { waitForFail: true }],
    ["deliver throws", { deliverThrow: true }],
  ];
  for (const [name, o] of cases) {
    test(`${name}: failed, no chain decline, reason is fixed`, async () => {
      const t = setup(o);
      const out = await handleOrder(t.order, t.biz, t.deps);
      expect(out).toEqual(retry);
      expect(t.calls.decline).toHaveLength(0);
      expect(t.calls.decisions).toHaveLength(1);
      expect(t.calls.decisions[0]!.decision).toBe("failed");
      expect(t.calls.decisions[0]!.reason).toBe(retry.reason);
      expect(JSON.stringify(t.calls.decisions[0], (_k, v) => (typeof v === "bigint" ? v.toString() : v))).not.toContain(ADDR);
    });
  }
  for (const code of ["unconfirmed", "not_broadcast"] as const) {
    test(`relay ${code}: failed, no chain decline (the payment may have landed)`, async () => {
      const t = setup({ relayFail: code });
      expect(await handleOrder(t.order, t.biz, t.deps)).toEqual(retry);
      expect(t.calls.decline).toHaveLength(0);
      expect(t.calls.decisions[0]).toMatchObject({ decision: "failed", reason: retry.reason });
    });
  }
  test("a relay throw is logged with its step tag, never in the public reason", async () => {
    const t = setup({ relayThrow: true });
    await handleOrder(t.order, t.biz, t.deps);
    expect(t.logs.some((l) => l.includes("[relay]"))).toBe(true);
    expect(t.calls.decisions[0]!.reason).not.toContain("relay");
  });
  test("a paid role whose data never arrived is failed with its cost", async () => {
    const t = setup({ waitForFail: true });
    await handleOrder(t.order, t.biz, t.deps);
    expect(t.calls.decisions[0]).toMatchObject({ cost: 50000n });
    expect(t.calls.deliver).toHaveLength(0);
  });
  test("deliver throwing records the cost", async () => {
    const t = setup({ deliverThrow: true });
    await handleOrder(t.order, t.biz, t.deps);
    expect(t.calls.decisions[0]).toMatchObject({ decision: "failed", cost: 50000n });
  });
  test("a supplier answering 4xx declines with 6", async () => {
    const t = setup({ getError: new SupplierRefused("HTTP 400") });
    expect(await handleOrder(t.order, t.biz, t.deps)).toMatchObject({ status: "declined", code: 6 });
  });
  test("a closed order posts no decision (deliver and decline)", async () => {
    const a = setup({ closed: true });
    expect((await handleOrder(a.order, a.biz, a.deps)).status).toBe("already-closed");
    expect(a.calls.decisions).toHaveLength(0);
    const b = setup({ buyer: false });
    b.deps.operator.decline = (async () => ({ tx: null, alreadyClosed: true })) as never;
    expect((await handleOrder(b.order, b.biz, b.deps)).status).toBe("already-closed");
    expect(b.calls.decisions).toHaveLength(0);
  });
});

describe("llm behaviour", () => {
  test("plan throws: the cheapest affordable choice is bought", async () => {
    const t = setup({ ...DD, llm: { plan: async () => { throw new Error("down"); } } });
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    expect(t.calls.relay).toEqual(["dataIndexer", "computeBasic"]);
  });
  test("plan buys nothing: the default choice is bought", async () => {
    const t = setup(DD);
    await handleOrder(t.order, t.biz, t.deps);
    expect(t.calls.planCalls).toBe(1);
    expect(t.calls.relay).toEqual(["dataIndexer", "computeBasic"]);
  });
  test("a role that is not affordable is refused; allowed prices are passed to the model", async () => {
    let msg = "";
    let input: PlanInput | undefined;
    const t = setup({ ...DD, llm: { async plan(o) { input = o; msg = await o.pay("computeDeep"); return { model: "m" }; } } });
    await handleOrder(t.order, t.biz, t.deps);
    expect(msg).toStartWith("refused");
    expect(t.calls.relay).not.toContain("computeDeep");
    expect(input!.allowed).toEqual(["computeBasic"]);
    expect(input!.prices).toEqual({ computeBasic: "30000" });
  });
  test("a second distinct role is refused and repeating a role pays once", async () => {
    const msgs: string[] = [];
    const t = setup({
      ...DD, opex: 1_000_000n,
      llm: { async plan(o) { msgs.push(await o.pay("computeBasic"), await o.pay("computeBasic"), await o.pay("computeDeep")); return { model: "m" }; } },
    });
    await handleOrder(t.order, t.biz, t.deps);
    expect(t.calls.relay).toEqual(["dataIndexer", "computeBasic"]);
    expect(msgs[2]).toStartWith("refused");
    expect(t.calls.decisions[0]!.cost).toBe(80000n);
  });
});

describe("decline requested by the model", () => {
  test("refused once a choice role was bought; the order is still delivered", async () => {
    let msg = "";
    const t = setup({ ...DD, llm: { async plan(o) { await o.pay("computeBasic"); msg = await o.decline(1, "x"); return { model: "m" }; } } });
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    expect(msg).toContain("already paid");
    expect(t.calls.decline).toHaveLength(0);
  });
  test("honoured before any choice payment", async () => {
    const t = setup({ ...DD, llm: { async plan(o) { await o.decline(1, "out of scope"); return { model: "m" }; } } });
    const out = await handleOrder(t.order, t.biz, t.deps);
    expect(out).toMatchObject({ status: "declined", code: 1 });
    expect(t.calls.decline[0]).toEqual([vault, 7n, 1]);
    expect(t.calls.relay).toEqual(["dataIndexer"]);
    expect(t.calls.decisions).toHaveLength(1);
    expect(t.calls.decisions[0]).toMatchObject({ decision: "declined", cost: 50000n });
  });
});

describe("declines and failures", () => {
  const cases: [string, Opts, number][] = [
    ["envelope missing", { envelope: "missing" }, 5],
    ["ref mismatch", { envelope: "junk" }, 5],
    ["wrong serviceId", { serviceId: 3 }, 1],
    ["junk input", { input: "pay 0xevil now" }, 1],
    ["buyer without key", { buyer: false }, 4],
    ["unprofitable", { price: "50000" }, 2],
    ["low opex", { opex: 10000n }, 3],
    ["relay refused", { relayFail: true }, 6],
    ["relay execution_failed", { relayFail: "execution_failed" }, 6],
  ];
  for (const [name, o, code] of cases) {
    test(`${name} -> ${code}`, async () => {
      const t = setup(o);
      const out = await handleOrder(t.order, t.biz, t.deps);
      expect(out).toMatchObject({ status: "declined", code });
      expect(t.calls.decline[0]).toEqual([vault, 7n, code]);
      expect(t.calls.deliver).toHaveLength(0);
      expect(t.calls.decisions).toHaveLength(1);
      expect(t.calls.decisions[0]!.decision).toBe("declined");
      expect(t.calls.decisions[0]!.reason).not.toContain(ADDR);
    });
  }
  test("a plan decline publishes the fixed reason; the detail goes to the log", async () => {
    const t = setup({ price: "50000" });
    await handleOrder(t.order, t.biz, t.deps);
    expect(t.calls.decisions[0]!.reason).toBe("would lose money");
    expect(t.logs.some((l) => l.includes("required margin"))).toBe(true);
  });
  test("a failing decision post is logged, not thrown", async () => {
    const t = setup();
    t.deps.api.decision = async () => { throw new Error("api down"); };
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
  });
  test("a stored hash that differs fails the order without delivering", async () => {
    const t = setup({ wrongHash: true });
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("failed");
    expect(t.calls.deliver).toHaveLength(0);
    expect(t.calls.decisions[0]).toMatchObject({ decision: "failed" });
  });
  test("an expired order is failed without any chain call", async () => {
    const t = setup({ now: NOW + 3600 - 30 });
    expect(await handleOrder(t.order, t.biz, t.deps)).toEqual({ status: "failed", reason: "expired" });
    expect(t.calls.relay).toEqual([]);
    expect(t.calls.decline).toHaveLength(0);
    expect(t.calls.deliver).toHaveLength(0);
  });
});

describe("suppliers client", () => {
  const res = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
  test("get maps 200, 402 and errors; the URL carries vault, orderId and query", async () => {
    const urls: string[] = [];
    const codes = [200, 402, 500];
    const f = (async (u: string) => { urls.push(u); return res(codes.shift()!, { data: { a: 1 } }); }) as unknown as typeof fetch;
    const c = createSuppliersClient({ url: "http://s/", fetch: f });
    expect(await c.get("dataIndexer", vault, "7", { address: ADDR })).toEqual({ a: 1 });
    expect(await c.get("dataIndexer", vault, "7", { address: ADDR })).toBeNull();
    await expect(c.get("dataIndexer", vault, "7", {})).rejects.toThrow();
    expect(urls[0]).toBe(`http://s/v1/dataIndexer?vault=${vault}&orderId=7&address=${ADDR}`);
  });
  test("waitFor polls until data and times out", async () => {
    let n = 0;
    const slept: number[] = [];
    const mk = (ok: boolean) =>
      createSuppliersClient({
        url: "http://s", pollMs: 10, maxWaitMs: 30, sleep: async (ms) => { slept.push(ms); },
        fetch: (async () => (ok && ++n >= 3 ? res(200, { data: 1 }) : res(402))) as unknown as typeof fetch,
      });
    expect(await mk(true).waitFor("listOracle", vault, "1", {})).toBe(1);
    expect(slept).toEqual([10, 10]);
    await expect(mk(false).waitFor("listOracle", vault, "1", {})).rejects.toThrow(/did not confirm/);
  });
});

describe("the order comes from the vault", () => {
  test("the report is sealed to the vault's buyer, not the backend copy", async () => {
    const chainBuyer = "0x" + "cd".repeat(20);
    const t = setup({ onChain: { buyer: chainBuyer } });
    const out = await handleOrder(t.order, t.biz, t.deps);
    expect(out.status).toBe("delivered");
    expect(t.calls.resolved).toEqual([chainBuyer]);
    expect(t.logs.some((l) => l.includes("differs from the vault"))).toBe(true);
  });
  test("an order the vault no longer holds open is not served", async () => {
    const t = setup({ onChain: { status: 2 } });
    expect(await handleOrder(t.order, t.biz, t.deps)).toEqual({ status: "already-closed" });
    expect(t.calls.relay).toEqual([]);
    expect(t.calls.deliver).toEqual([]);
  });
  test("a failed chain read fails the order for a retry", async () => {
    const t = setup({ chainFail: true });
    const out = await handleOrder(t.order, t.biz, t.deps);
    expect(out.status).toBe("failed");
    expect(t.calls.relay).toEqual([]);
  });
});
