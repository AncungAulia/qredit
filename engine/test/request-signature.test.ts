import { describe, expect, test } from "bun:test";
import { handleOrder } from "../src/agent/pipeline.ts";
import type { SupplierRole } from "../src/setup/businesses.ts";
import { ADDR, BUYER, buyerPq, keysOnChain, OPERATOR, OTHER, otherPq, setup, signRequest, vault, type Opts } from "./helpers/pipeline.ts";

const never = () => new Promise<never>(() => {});
const DD = { service: "due-diligence", price: "300000" } as const;
type T = ReturnType<typeof setup>;

/** Declined with code 5, exactly once, before anything was paid, asked or planned. */
async function expectDeclinedUntouched(t: T) {
  expect(await handleOrder(t.order, t.biz, t.deps)).toMatchObject({ status: "declined", code: 5, reason: "request unreadable" });
  expect(t.calls.decline).toEqual([[vault, 7n, 5]]);
  expect(t.calls.relay).toEqual([]);
  expect(t.calls.suppliers).toEqual([]);
  expect(t.calls.resolved).toEqual([]);
  expect([t.calls.planCalls, t.calls.writeCalls]).toEqual([0, 0]);
  expect(t.calls.deliver).toEqual([]);
  expect(t.calls.decisions).toHaveLength(1);
  expect(t.calls.decisions[0]).toMatchObject({ decision: "declined", reason: "request unreadable" });
}
const resultLines = (t: T) => t.logs.filter((l) => l.includes("request signature"));
const withOtherKey = async (a: string) => ({ ...keysOnChain, [OTHER]: otherPq.publicKey })[a] ?? null;

describe("a valid request", () => {
  test("is served; the key read is the vault buyer's and one line logs the result", async () => {
    const t = setup({ auth: signRequest() });
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    expect(t.calls.keyReads[0]).toBe(BUYER);
    expect(t.calls.relay).toEqual(["dataIndexer"]);
    expect(resultLines(t)).toEqual(["order 7: request signature valid"]);
  });
  test("is served when signatures are required", async () => {
    const t = setup({ auth: signRequest(), required: true });
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
  });
  test("is checked against the vault's buyer, not the backend copy", async () => {
    const t = setup({ auth: signRequest(), copy: { buyer: OTHER } });
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    expect(t.calls.keyReads[0]).toBe(BUYER);
  });
  test("is checked before the suppliers, the buyer's card, any payment and the model", async () => {
    let seen: unknown;
    const t: T = setup({
      ...DD, auth: signRequest(),
      readKey: async (a) => {
        if (a === BUYER) seen = [t.calls.suppliers.length, t.calls.resolved.length, t.calls.relay.length, t.calls.planCalls];
        return keysOnChain[a] ?? null;
      },
    });
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    expect(seen).toEqual([0, 0, 0, 0]);
  });
});

describe("an invalid request is declined with 5 before any work", () => {
  const flipped = () => {
    const a = signRequest();
    return { ...a, signature: (a.signature[0] === "A" ? "B" : "A") + a.signature.slice(1) };
  };
  const cases: [string, () => Opts][] = [
    ["the text names another buyer", () => ({ auth: signRequest({ buyer: OTHER }) })],
    ["another account signed its own text", () => ({ auth: signRequest({ buyer: OTHER }, otherPq, OTHER), readKey: withOtherKey })],
    ["another account signed this order's text", () => ({ auth: signRequest({}, otherPq, OTHER), readKey: withOtherKey })],
    ["the signer is only the backend copy's buyer", () => ({ auth: signRequest(), onChain: { buyer: OTHER }, readKey: withOtherKey })],
    ["another vault", () => ({ auth: signRequest({ vault: "0x" + "11".repeat(20) }) })],
    ["another service", () => ({ auth: signRequest({ serviceId: 1 }) })],
    ["another input", () => ({ auth: signRequest({ input: `${ADDR} ` }) })],
    ["another chain", () => ({ auth: signRequest({}, buyerPq, BUYER, "qorechain-other") })],
    ["the wrong key", () => ({ auth: signRequest({}, otherPq) })],
    ["a flipped byte", () => ({ auth: flipped() })],
    ["a short signature", () => ({ auth: { ...signRequest(), signature: "AAAA" } })],
    ["a buyer without a registered and proven key", () => ({ auth: signRequest(), readKey: async (a) => (a === BUYER ? null : keysOnChain[a]!) })],
  ];
  for (const [name, opts] of cases) {
    for (const required of [false, true]) {
      test(`${name} (required: ${required})`, async () => {
        const t = setup({ ...DD, ...opts(), required });
        await expectDeclinedUntouched(t);
        expect(resultLines(t)).toEqual(["order 7: request signature invalid"]);
      });
    }
  }
  test("a request for a wrong service with a bad signature is declined by the signature check first", async () => {
    await expectDeclinedUntouched(setup({ serviceId: 3, auth: signRequest({ serviceId: 0 }) }));
  });
  test("a malformed auth still fails the request schema: code 5, no key read", async () => {
    const t = setup({ auth: { scheme: "ml-dsa-87", signer: BUYER } });
    await expectDeclinedUntouched(t);
    expect(t.calls.keyReads).toEqual([]);
  });
});

describe("a request without a signature", () => {
  test("is served while signatures are optional, without reading the buyer's key", async () => {
    const t = setup();
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    expect(t.calls.keyReads).not.toContain(BUYER);
    expect(resultLines(t)).toEqual(["order 7: request signature missing"]);
  });
  test("is declined with 5 when signatures are required, without reading a key", async () => {
    const t = setup({ ...DD, required: true });
    await expectDeclinedUntouched(t);
    expect(t.calls.keyReads).toEqual([]);
    expect(resultLines(t)).toEqual(["order 7: request signature missing"]);
  });
});

describe("the buyer's key cannot be read", () => {
  const failing = (times: number) => {
    let n = 0;
    return async (a: string) => {
      if (a === BUYER && ++n <= times) throw new Error(`fetch failed https://user:pw@rest.example/${a}`);
      return keysOnChain[a] ?? null;
    };
  };
  test("two failures and then a key: served, in three attempts", async () => {
    const t = setup({ auth: signRequest(), readKey: failing(2) });
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    expect(t.calls.keyReads.filter((a) => a === BUYER)).toHaveLength(3);
    expect(t.calls.relay).toEqual(["dataIndexer"]);
  });
  for (const [name, readKey] of [["always fails", failing(99)], ["never answers, even when aborted", never]] as const) {
    for (const required of [false, true]) {
      test(`${name} (required: ${required}): three attempts, then a retry without a decline or payment; the next run pays once`, async () => {
        const shared = new Set<SupplierRole>();
        const one = setup({ auth: signRequest(), readKey, required, shared, timing: { keyReadMs: 20 } });
        expect(await handleOrder(one.order, one.biz, one.deps)).toEqual({ status: "failed", reason: "temporary failure; will retry" });
        expect(one.calls.keyReads).toEqual([BUYER, BUYER, BUYER]);
        expect(one.calls.decline).toEqual([]);
        expect(one.calls.relay).toEqual([]);
        expect(one.calls.suppliers).toEqual([]);
        expect(one.calls.decisions.map((d) => d.decision)).toEqual(["failed"]);
        expect(one.logs.filter((l) => l.includes("[request-signature]"))).toHaveLength(1);
        expect(one.logs.join("\n")).not.toContain("rest.example");
        const two = setup({ auth: signRequest(), required, shared });
        expect((await handleOrder(two.order, two.biz, two.deps)).status).toBe("delivered");
        expect(two.calls.relay).toEqual(["dataIndexer"]);
      });
    }
  }
  test("an error that arrives after the time limit is not an unhandled rejection", async () => {
    const seen: unknown[] = [];
    const onUnhandled = (e: unknown) => { seen.push(e); };
    process.on("unhandledRejection", onUnhandled);
    try {
      const t = setup({ auth: signRequest(), timing: { keyReadMs: 5 }, readKey: () => new Promise((_, rej) => setTimeout(() => rej(new Error("late")), 40)) });
      expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("failed");
      await Bun.sleep(80);
      expect(seen).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});

describe("an order that an earlier run already paid for", () => {
  /** Run 1 pays the suppliers, then its delivery fails. */
  async function paidOnce() {
    const shared = new Set<SupplierRole>();
    const chain = new Set<SupplierRole>();
    const one = setup({ ...DD, auth: signRequest(), shared, chain, deliverThrow: true });
    expect((await handleOrder(one.order, one.biz, one.deps)).status).toBe("failed");
    expect(one.calls.relay).toEqual(["dataIndexer", "computeBasic"]);
    return { shared, chain };
  }
  test("still valid: delivered without paying again", async () => {
    const two = setup({ ...DD, auth: signRequest(), ...(await paidOnce()), opex: 0n });
    expect((await handleOrder(two.order, two.biz, two.deps)).status).toBe("delivered");
    expect(two.calls.relay).toEqual([]);
    expect(two.calls.planCalls).toBe(0);
    expect(resultLines(two)).toEqual(["order 7: request signature valid"]);
  });
  test("the buyer's key changed: declined once with the earlier cost, not paid again", async () => {
    const two = setup({ ...DD, auth: signRequest(), ...(await paidOnce()), readKey: async (a) => (a === BUYER ? otherPq.publicKey : keysOnChain[a]!) });
    await expectDeclinedUntouched(two);
    expect(two.calls.decisions[0]).toMatchObject({
      cost: 80000n, suppliers: [{ role: "dataIndexer", amount: "50000" }, { role: "computeBasic", amount: "30000" }],
    });
  });
  test("signatures became required: an unsigned paid order is declined with the earlier cost", async () => {
    const t = setup({ required: true, chain: new Set<SupplierRole>(["dataIndexer"]) });
    await expectDeclinedUntouched(t);
    expect(t.calls.decisions[0]).toMatchObject({ cost: 50000n });
  });
  test("a cost probe that fails does not stop the decline", async () => {
    const t = setup({ auth: signRequest({ input: "x" }) });
    t.deps.paidOnChain = async () => { throw new Error("rpc down"); };
    await expectDeclinedUntouched(t);
  });
  test("a key read failure leaves the paid order open, and the next run does not pay again", async () => {
    const paid = await paidOnce();
    const two = setup({ ...DD, auth: signRequest(), ...paid, readKey: async () => { throw new Error("down"); } });
    expect((await handleOrder(two.order, two.biz, two.deps)).status).toBe("failed");
    expect([two.calls.relay, two.calls.decline]).toEqual([[], []]);
    const three = setup({ ...DD, auth: signRequest(), ...paid });
    expect((await handleOrder(three.order, three.biz, three.deps)).status).toBe("delivered");
    expect(three.calls.relay).toEqual([]);
  });
  test("other declines keep their behaviour: an unreadable envelope makes no cost probe", async () => {
    const t = setup({ envelope: "junk", chain: new Set<SupplierRole>(["dataIndexer"]) });
    await expectDeclinedUntouched(t);
    expect(t.calls.probes).toBe(0);
  });
});

test("the request check logs nothing from the request, the signature, the key or the envelope", async () => {
  for (const auth of [signRequest(), signRequest({ input: "x" })]) {
    const t = setup({ auth });
    await handleOrder(t.order, t.biz, t.deps);
    const said = t.logs.join("\n") + JSON.stringify(t.calls.decisions, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    const key = Buffer.from(buyerPq.publicKey).toString("base64");
    for (const secret of [ADDR, auth.signature.slice(0, 40), key.slice(0, 40), t.text.slice(0, 40), BUYER, OPERATOR]) expect(said).not.toContain(secret);
  }
});
