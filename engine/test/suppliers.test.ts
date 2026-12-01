import { describe, expect, test } from "bun:test";
import { chainPayments, createSupplierApp, PAYMENT_TIMING, type PaymentSource } from "../src/suppliers/app.ts";

const V = "0x00000000000000000000000000000000000000aa";
const START = 1234;
const vaults = new Map([[V, { startBlock: START }]]);
const catalog = {
  dataIndexer: { name: "Data Indexer", priceUnits: "50000", address: "0x00000000000000000000000000000000000000d1" },
  listOracle: { name: "List Oracle", priceUnits: "100000", address: "0x00000000000000000000000000000000000000d2" },
  computeBasic: { name: "Compute Basic", priceUnits: "500000", address: "0x00000000000000000000000000000000000000d3" },
  computeDeep: { name: "Compute Deep", priceUnits: "1500000", address: "0x00000000000000000000000000000000000000d4" },
};

function app(paid: bigint | Error) {
  const calls: unknown[] = [];
  const payments: PaymentSource = { paid: async (vault, orderId, supplier, startBlock) => { calls.push([vault, orderId, supplier, startBlock]); if (paid instanceof Error) throw paid; return paid; } };
  const data = {
    dataIndexer: async (q: Record<string, string>) => ({ address: q.address, txCount: 3 }),
    listOracle: async () => ({ match: false }),
    computeBasic: async () => ({ ok: true }),
    computeDeep: async () => ({ ok: true }),
  };
  return { a: createSupplierApp({ payments, vaults, catalog, data }), calls };
}

describe("suppliers", () => {
  test("GET /health answers ok without a payment check", async () => {
    const { a, calls } = app(new Error("must not be called"));
    const res = await a.request("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(calls).toEqual([]);
  });

  test("402 with the price until paid", async () => {
    const { a } = app(10_000n);
    const res = await a.request(`/v1/dataIndexer?vault=${V}&orderId=7&address=qor1x`);
    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({ priceUnits: "50000", payTo: catalog.dataIndexer.address });
  });

  test("returns data once the vault paid this supplier for this order", async () => {
    const { a, calls } = app(50_000n);
    const res = await a.request(`/v1/dataIndexer?vault=${V}&orderId=7&address=qor1x`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ supplier: "Data Indexer", data: { address: "qor1x", txCount: 3 } });
    expect(calls).toEqual([[V, "7", catalog.dataIndexer.address, START]]);
  });

  test("validates role, vault and order id", async () => {
    const { a } = app(0n);
    expect((await a.request(`/v1/unknown?vault=${V}&orderId=1`)).status).toBe(404);
    expect((await a.request(`/v1/listOracle?vault=0x12&orderId=1`)).status).toBe(400);
    expect((await a.request(`/v1/listOracle?vault=${V}&orderId=x`)).status).toBe(400);
  });

  test("an unknown vault is refused before any chain call", async () => {
    const { a, calls } = app(50_000n);
    const res = await a.request(`/v1/dataIndexer?vault=0x00000000000000000000000000000000000000bb&orderId=7`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "unknown vault" });
    expect(calls).toEqual([]);
  });

  test("prototype keys are not roles; order ids are bounded", async () => {
    const { a, calls } = app(0n);
    expect((await a.request(`/v1/constructor?vault=${V}&orderId=1`)).status).toBe(404);
    expect((await a.request(`/v1/__proto__?vault=${V}&orderId=1`)).status).toBe(404);
    expect((await a.request(`/v1/listOracle?vault=${V}&orderId=${"9".repeat(79)}`)).status).toBe(400);
    expect((await a.request(`/v1/listOracle?vault=${V}&orderId=${"9".repeat(78)}`)).status).toBe(402);
    expect(calls.length).toBe(1);
  });

  test("an RPC failure is 503, not a crash", async () => {
    const { a } = app(new Error("rpc down"));
    const res = await a.request(`/v1/dataIndexer?vault=${V}&orderId=7`);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "payment check unavailable" });
  });
});

const TTL = 3600n;
const FAST = { attempts: 3, attemptMs: 200, waitMs: 1, totalMs: 2_000 };
const SUPPLIER = catalog.dataIndexer.address;

/** A chain with one block per second (block n has time n) and one order, placed in block `placed`. */
function chain(o: { head: number; placed: number; payments?: { block: number; amount: bigint }[]; order?: boolean }) {
  const ranges: [number, number][] = [];
  const blocks: number[] = [];
  const client = {
    getBlock: async (p?: { blockNumber?: bigint }): Promise<{ number: bigint; timestamp: bigint }> => {
      const number = p?.blockNumber ?? BigInt(o.head);
      blocks.push(Number(number));
      return { number, timestamp: number };
    },
    readContract: async (p: { functionName: string }): Promise<unknown> => {
      if (p.functionName === "orderTtl") return TTL;
      return ["0x", 0, o.order === false ? 0n : BigInt(o.placed) + TTL, o.order === false ? 0 : 1, 0n, "0x", 0n];
    },
    getLogs: async (p: { fromBlock: bigint; toBlock: bigint }): Promise<{ args: { amount: bigint } }[]> => {
      const [a, b] = [Number(p.fromBlock), Number(p.toBlock)];
      ranges.push([a, b]);
      return (o.payments ?? []).filter((x) => x.block >= a && x.block <= b).map((x) => ({ args: { amount: x.amount } }));
    },
  };
  return { client, ranges, blocks };
}
type Chain = ReturnType<typeof chain>;
const paidOn = (c: Chain, startBlock = 1_000, timing = FAST) => chainPayments(c.client as never, undefined, timing).paid(V, "7", SUPPLIER, startBlock);

/** Makes the first `times` matching calls of one read fail. Returns how often it was called. */
function failFirst(c: Chain, name: keyof Chain["client"], times: number, when: (p: any) => boolean) {
  const real = c.client[name] as (p?: any) => Promise<unknown>;
  let calls = 0;
  (c.client as any)[name] = async (p?: any) => {
    if (when(p) && ++calls <= times) throw new Error("tx not found");
    return real(p);
  };
  return () => calls;
}
const READS: [string, keyof Chain["client"], (p: any) => boolean][] = [
  ["the order", "readContract", (p) => p.functionName === "orders"],
  ["the order lifetime", "readContract", (p) => p.functionName === "orderTtl"],
  ["the head", "getBlock", (p) => p?.blockNumber === undefined],
  ["an older block", "getBlock", (p) => p?.blockNumber !== undefined],
  ["the last log range", "getLogs", (p) => p.toBlock === 500_000n],
];

describe("chainPayments", () => {
  test("with a long history it reads only the blocks around and after the order", async () => {
    const c = chain({ head: 1_000_000, placed: 999_500, payments: [{ block: 999_600, amount: 10n }] });
    expect(await paidOn(c)).toBe(10n);
    expect(c.ranges).toEqual([[998_000, 999_999], [1_000_000, 1_000_000]]);
    expect(c.blocks).toEqual([1_000_000, 998_000]);
  });

  test("an old order needs only a few steps back", async () => {
    const c = chain({ head: 1_000_000, placed: 500_000, payments: [{ block: 500_000, amount: 10n }] });
    expect(await paidOn(c)).toBe(10n);
    expect(c.blocks.length).toBeLessThanOrEqual(10);
  });

  test("finds payments in the block of the order, in the last block and between, without a gap or an overlap", async () => {
    for (const age of [0, 1, 1_999, 2_000, 2_001, 5_999, 6_000, 6_001, 30_000]) {
      const head = 500_000;
      const placed = head - age;
      const payments = [{ block: placed, amount: 1n }, { block: Math.floor((placed + head) / 2), amount: 10n }, { block: head, amount: 100n }];
      const c = chain({ head, placed, payments });
      expect(await paidOn(c)).toBe(111n);
      c.ranges.forEach(([a], i) => { if (i > 0) expect(a).toBe(c.ranges[i - 1]![1] + 1); });
      expect(c.ranges[0]![0]).toBeLessThanOrEqual(placed);
      expect(c.ranges.at(-1)![1]).toBe(head);
    }
  });

  test("a block with the same time as the order is not early enough to start from", async () => {
    // Blocks 7,999 and 8,000 share one second. The order and its payment are in 7,999, and the first step back lands on 8,000.
    const c = chain({ head: 10_000, placed: 8_000, payments: [{ block: 7_999, amount: 5n }] });
    const real = c.client.getBlock;
    c.client.getBlock = async (p) => {
      const b = await real(p);
      return b.number === 7_999n ? { ...b, timestamp: 8_000n } : b;
    };
    expect(await paidOn(c)).toBe(5n);
  });

  test("never reads before the start block of the vault", async () => {
    const c = chain({ head: 5_500, placed: 1_000, payments: [{ block: 1_000, amount: 3n }, { block: 900, amount: 50n }] });
    expect(await paidOn(c, 1_000)).toBe(3n);
    expect(c.ranges[0]![0]).toBe(1_000);
  });

  for (const [what, name, when] of READS) {
    test(`${what}: a failed read is tried again alone, and nothing is counted twice`, async () => {
      const c = chain({ head: 500_000, placed: 497_000, payments: [{ block: 497_500, amount: 10n }, { block: 500_000, amount: 5n }] });
      const calls = failFirst(c, name, 2, when);
      expect(await paidOn(c)).toBe(15n);
      expect(calls()).toBeGreaterThanOrEqual(3);
      expect(new Set(c.ranges.map(String)).size).toBe(c.ranges.length);
    });

    test(`${what}: a read that keeps failing throws after three attempts, and never means unpaid`, async () => {
      const c = chain({ head: 500_000, placed: 497_000 });
      const calls = failFirst(c, name, Infinity, when);
      await expect(paidOn(c)).rejects.toThrow("tx not found");
      expect(calls()).toBe(3);
    });
  }

  test("a node that does not know the order, or is behind it, throws instead of saying unpaid", async () => {
    const unknown = chain({ head: 500_000, placed: 499_900, order: false });
    await expect(paidOn(unknown)).rejects.toThrow("does not know this order");
    expect(unknown.ranges).toEqual([]);
    const behind = chain({ head: 499_000, placed: 499_900 });
    await expect(paidOn(behind)).rejects.toThrow("behind this order");
    expect(behind.ranges).toEqual([]);
  });

  test("when the first head is behind the order, a newer one is read and used", async () => {
    const c = chain({ head: 500_000, placed: 499_900, payments: [{ block: 499_950, amount: 10n }] });
    const real = c.client.getBlock;
    let first = true;
    c.client.getBlock = async (p) => {
      if (p?.blockNumber !== undefined || !first) return real(p);
      first = false;
      return { number: 499_000n, timestamp: 499_000n };
    };
    expect(await paidOn(c)).toBe(10n);
    expect(c.ranges.at(-1)![1]).toBe(500_000);
  });

  test("a read that never ends is stopped", async () => {
    const c = chain({ head: 500_000, placed: 499_900 });
    let reads = 0;
    c.client.getLogs = () => { reads++; return new Promise(() => {}); };
    await expect(paidOn(c, 1_000, { ...FAST, attemptMs: 10 })).rejects.toThrow("timed out");
    expect(reads).toBe(3);
  });

  test("no read starts after the total limit", async () => {
    const c = chain({ head: 500_000, placed: 400_000 });
    let reads = 0;
    c.client.getLogs = async () => { reads++; await Bun.sleep(20); return []; };
    const started = Date.now();
    await expect(paidOn(c, 1_000, { ...FAST, totalMs: 100 })).rejects.toThrow("timed out");
    expect(Date.now() - started).toBeLessThan(600);
    const atEnd = reads;
    expect(atEnd).toBeGreaterThan(0);
    await Bun.sleep(150);
    expect(reads).toBe(atEnd);
  });

  test("the real limits: 3 attempts of 15 s per read, and 60 s in total, well below the server's 120 s idle timeout", () => {
    expect(PAYMENT_TIMING).toEqual({ attempts: 3, attemptMs: 15_000, waitMs: 1_000, totalMs: 60_000 });
  });
});

describe("chainPayments with relayed payments", () => {
  const relayedPage = async () => {
    const { encodeFunctionData } = await import("viem");
    const { VAULT_ABI } = await import("@qredit/qore");
    const data = (o: bigint) => Buffer.from(encodeFunctionData({ abi: VAULT_ABI, functionName: "paySupplier", args: [SUPPLIER as `0x${string}`, 40n, o] }).slice(2), "hex").toString("base64");
    const tx = (o: bigint) => ({ body: { messages: [{ "@type": "/qorechain.abstractaccount.v1.MsgExecuteEVM", to: V, data: data(o) }] } });
    const response = (txhash: string, height: string) => ({ txhash, height, code: 0, events: [] });
    return JSON.stringify({ txs: [tx(7n), tx(8n)], tx_responses: [response("A", "499900"), response("B", "499950")] });
  };
  const relayedOn = (f: () => Promise<Response>) => {
    const c = chain({ head: 500_000, placed: 499_900, payments: [{ block: 499_950, amount: 10n }] });
    return chainPayments(c.client as never, { rest: "http://x", relayer: "qor1r", fetch: f as unknown as typeof fetch }, FAST).paid(V, "7", SUPPLIER, 1_000);
  };

  test("adds payments the relayer forwarded for this vault, order and supplier, also in the block of the order", async () => {
    const body = await relayedPage();
    expect(await relayedOn(async () => new Response(body))).toBe(50n);
  });

  test("a failed tx search is tried again; one that keeps failing throws", async () => {
    const body = await relayedPage();
    let calls = 0;
    expect(await relayedOn(async () => (++calls < 3 ? new Response("", { status: 502 }) : new Response(body)))).toBe(50n);
    expect(calls).toBe(3);
    calls = 0;
    await expect(relayedOn(async () => { calls++; return new Response("", { status: 502 }); })).rejects.toThrow("HTTP 502");
    expect(calls).toBe(3);
  });
});

describe("data function errors", () => {
  const failing = (msg: string) => {
    const payments: PaymentSource = { paid: async () => 10_000_000n };
    const boom = async () => { throw new Error(msg); };
    return createSupplierApp({ payments, vaults, catalog, data: { dataIndexer: boom, listOracle: boom, computeBasic: boom, computeDeep: boom } });
  };
  test("an invalid or required error is HTTP 400", async () => {
    expect((await failing("invalid address").request(`/v1/dataIndexer?vault=${V}&orderId=7`)).status).toBe(400);
    expect((await failing("address required").request(`/v1/dataIndexer?vault=${V}&orderId=7`)).status).toBe(400);
  });
  test("any other error is HTTP 503", async () => {
    expect((await failing("mcp timeout").request(`/v1/dataIndexer?vault=${V}&orderId=7`)).status).toBe(503);
  });
});
