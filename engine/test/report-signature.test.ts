import { describe, expect, test } from "bun:test";
import { checkAuth, envelopeHash, reportDigest, reportText } from "@qredit/qore";
import { ApiError, createApi, UnreadableReply } from "../src/agent/api.ts";
import { handleOrder } from "../src/agent/pipeline.ts";
import { DELIVERY_MARGIN_S, SIGNATURE_TIMING } from "../src/agent/signatures.ts";
import type { SupplierRole } from "../src/setup/businesses.ts";
import {
  ADDR, chainId, keysOnChain, NOW, OPERATOR, operatorPq, OTHER, otherPq, setup, signReportWith, signRequest, vault, type Opts, type SignRequest,
} from "./helpers/pipeline.ts";

type T = ReturnType<typeof setup>;
const never = () => new Promise<never>(() => {});
const DEADLINE = NOW + 3600;
const lines = (t: T) => t.logs.filter((l) => /report (signed|unsigned)/.test(l));
const withOtherKey = async (a: string) => ({ ...keysOnChain, [OTHER]: otherPq.publicKey })[a] ?? null;
const api = (status: number, body: unknown) =>
  createApi({ url: "http://be", token: "t", fetch: (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status })) as unknown as typeof fetch });

/** Delivered exactly once, without a signature, with no second payment, model call, retry or decline. */
async function expectUnsigned(t: T, reason: string) {
  expect(await handleOrder(t.order, t.biz, t.deps)).toEqual({ status: "delivered", tx: "0xdel" });
  expect(t.report()).not.toHaveProperty("auth");
  expect(t.calls.deliver).toEqual([[vault, 7n, envelopeHash(t.stored())]]);
  expect(t.calls.decline).toEqual([]);
  expect(t.calls.relay).toEqual(["dataIndexer"]);
  expect(t.calls.writeCalls).toBe(1);
  expect(t.calls.decisions.map((d) => d.decision)).toEqual(["delivered"]);
  expect(lines(t)).toEqual([`order 7: report unsigned (${reason})`]);
}

async function expectSigned(t: T) {
  expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
  const opened = t.report() as Record<string, unknown>;
  expect(Object.keys(opened).at(-1)).toBe("auth");
  // Like the web app: the text comes from the opened report, the signer from the delivery, the key from the chain.
  const text = reportText({ vault, orderId: "7", reportHash: reportDigest(opened) });
  expect(await checkAuth({ chainId, text, signer: OPERATOR, auth: opened.auth, readKey: async (a) => (a === OPERATOR ? operatorPq.publicKey : null) })).toBe("valid");
  expect(t.calls.deliver).toEqual([[vault, 7n, envelopeHash(t.stored())]]);
  expect(lines(t)).toEqual(["order 7: report signed"]);
  return opened;
}

describe("a signed delivery", () => {
  test("verifies after opening, and the hash sent to the API is the hash of the sealed report", async () => {
    const t = setup();
    const opened = await expectSigned(t);
    expect(t.calls.signed).toEqual([{ vault, orderId: "7", reportHash: reportDigest(opened) }]);
    expect(t.calls.keyReads).toEqual([OPERATOR]);
  });
  test("verifies with both messages signed and a clock that moves on every read", async () => {
    let tick = NOW;
    await expectSigned(setup({ auth: signRequest(), required: true, now: () => tick++ }));
  });
  test("reads the key of the operator that delivers, not of the address as the API writes it", async () => {
    const t = setup({ signReport: async (r) => ({ ...signReportWith(r), signer: `0x${OPERATOR.slice(2).toUpperCase()}` }) });
    await expectSigned(t);
    expect(t.calls.keyReads).toEqual([OPERATOR]);
  });
  test("two temporary failures and then a signature: signed on the third attempt", async () => {
    let n = 0;
    const t = setup({ signReport: async (r) => { if (++n < 3) throw new ApiError(503, "try again"); return signReportWith(r); } });
    await expectSigned(t);
    expect(t.calls.signed).toHaveLength(3);
  });
  test("two failed reads of the operator's key and then the key: signed", async () => {
    let n = 0;
    await expectSigned(setup({ readKey: async (a) => { if (++n < 3) throw new Error("down"); return keysOnChain[a] ?? null; } }));
  });
  test("a delivery that failed is signed again on the next run, without paying again", async () => {
    const shared = new Set<SupplierRole>();
    const one = setup({ shared, deliverThrow: true });
    expect((await handleOrder(one.order, one.biz, one.deps)).status).toBe("failed");
    const two = setup({ shared, now: NOW + 900 });
    await expectSigned(two);
    expect(two.calls.relay).toEqual([]);
    expect(two.calls.signed[0]!.reportHash).not.toBe(one.calls.signed[0]!.reportHash);
  });
  test("an order that closed in the meantime is still already-closed", async () => {
    const t = setup({ closed: true });
    expect(await handleOrder(t.order, t.biz, t.deps)).toEqual({ status: "already-closed" });
  });
});

describe("a signing failure delivers once, unsigned", () => {
  const fails = (e: unknown): Opts => ({ signReport: async () => { throw e; } });
  const replies = (f: (r: SignRequest) => ReturnType<typeof signReportWith>, more: Opts = {}): Opts => ({ signReport: async (r) => f(r), ...more });
  const cases: [string, () => Opts, string, number][] = [
    ["HTTP 400", () => fails(new ApiError(400, "bad")), "signing refused", 1],
    ["HTTP 404 (an older API)", () => fails(new ApiError(404, "not found")), "signing refused", 1],
    ["HTTP 422", () => fails(new ApiError(422, "the order is not open")), "signing refused", 1],
    ["HTTP 500", () => fails(new ApiError(500, "internal")), "signing unavailable", 3],
    ["HTTP 503", () => fails(new ApiError(503, "try again")), "signing unavailable", 3],
    ["a network error", () => fails(new TypeError("fetch failed")), "signing unavailable", 3],
    ["a timeout", () => fails(new DOMException("aborted", "AbortError")), "signing unavailable", 3],
    ["a thrown value that is not an Error", () => fails(null), "signing unavailable", 3],
    ["a call that ignores its abort signal", () => ({ signReport: never, timing: { signMs: 20 } }), "signing unavailable", 3],
    ["a malformed reply", () => fails(new UnreadableReply()), "unreadable reply", 1],
    ["a reply that is not an auth at all", () => replies(() => null as never), "signature not valid", 1],
    ["another signer, whose own key is on chain", () => replies((r) => signReportWith(r, otherPq, OTHER), { readKey: withOtherKey }), "signature not valid", 1],
    ["another key under the operator's name", () => replies((r) => signReportWith(r, otherPq)), "signature not valid", 1],
    ["a signature for another report", () => replies((r) => signReportWith({ ...r, reportHash: `0x${"ab".repeat(32)}` })), "signature not valid", 1],
    ["a signature for another order", () => replies((r) => signReportWith({ ...r, orderId: "8" })), "signature not valid", 1],
    ["a signature for another vault", () => replies((r) => signReportWith({ ...r, vault: OTHER })), "signature not valid", 1],
    ["a signature over a request", () => replies(() => signRequest({ buyer: OPERATOR }, operatorPq, OPERATOR)), "signature not valid", 1],
    ["the operator that delivers is another account", () => ({ sender: () => OTHER, readKey: withOtherKey }), "signature not valid", 1],
    ["the operator has no key on chain", () => ({ readKey: async () => null }), "signature not valid", 1],
    ["the operator has another key on chain", () => ({ readKey: async () => otherPq.publicKey }), "signature not valid", 1],
    ["the operator's key cannot be read", () => ({ readKey: async () => { throw new Error("down"); } }), "operator key unreadable", 1],
    ["the operator's key read never ends", () => ({ readKey: never, timing: { keyReadMs: 20 } }), "operator key unreadable", 1],
    ["the operator's address cannot be found", () => ({ sender: () => { throw new Error("no operator"); } }), "unexpected error", 0],
  ];
  for (const [name, opts, reason, attempts] of cases) {
    test(`${name}: ${reason}, ${attempts} attempt(s)`, async () => {
      const t = setup(opts());
      await expectUnsigned(t, reason);
      expect(t.calls.signed).toHaveLength(attempts);
    });
  }
  test("an unreadable operator key is read three times", async () => {
    const t = setup({ readKey: async () => { throw new Error("down"); } });
    await expectUnsigned(t, "operator key unreadable");
    expect(t.calls.keyReads).toEqual([OPERATOR, OPERATOR, OPERATOR]);
  });
  for (const [name, status, body, reason] of [
    ["an older API", 404, "404 Not Found", "signing refused"],
    ["a refusal", 422, { error: "the order is not open" }, "signing refused"],
    ["an internal error", 500, { error: "internal" }, "signing unavailable"],
    ["a reply with a missing field", 200, { scheme: "ml-dsa-87", signer: OPERATOR }, "unreadable reply"],
    ["a reply that is not JSON", 200, "<html>", "unreadable reply"],
  ] as const) {
    test(`through the real API client: ${name}`, () => expectUnsigned(setup({ signReport: (r) => api(status, body).signReport(r) }), reason));
  }
});

describe("the total time budget", () => {
  test("ends a signing call that never answers", async () => {
    const t = setup({ signReport: never, timing: { signMs: 60_000, budgetMs: 60 } });
    const started = performance.now();
    await expectUnsigned(t, "out of time");
    expect(performance.now() - started).toBeLessThan(2000);
    expect(t.calls.signed).toHaveLength(1);
  }, 4000);
  test("also covers the operator key reads", async () => {
    await expectUnsigned(setup({ readKey: never, timing: { keyReadMs: 60_000, budgetMs: 200 } }), "out of time");
  }, 4000);
  test("stops further attempts, and ignores late results and errors", async () => {
    const seen: unknown[] = [];
    const onUnhandled = (e: unknown) => { seen.push(e); };
    process.on("unhandledRejection", onUnhandled);
    try {
      const failing = setup({ signReport: () => new Promise((_, rej) => setTimeout(() => rej(new Error("late")), 120)), timing: { signMs: 60_000, budgetMs: 40 } });
      await expectUnsigned(failing, "out of time");
      const answering = setup({ signReport: (r) => new Promise((res) => setTimeout(() => res(signReportWith(r)), 120)), timing: { signMs: 60_000, budgetMs: 40 } });
      await expectUnsigned(answering, "out of time");
      const stored = answering.stored();
      const between = setup({ signReport: async () => { throw new ApiError(503, "x"); }, timing: { waitMs: 120, budgetMs: 40 } });
      await expectUnsigned(between, "out of time");
      await Bun.sleep(300);
      expect(seen).toEqual([]);
      expect([failing.calls.signed.length, answering.calls.signed.length, between.calls.signed.length]).toEqual([1, 1, 1]);
      expect(answering.calls.keyReads).toEqual([]);
      expect(answering.stored()).toBe(stored);
      expect([failing, answering, between].map((t) => [t.calls.deliver.length, lines(t).length])).toEqual([[1, 1], [1, 1], [1, 1]]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
  test("is 15 s, and the API call has more time than the API's own 3 s chain read", () => {
    expect(SIGNATURE_TIMING).toEqual({ attempts: 3, waitMs: 500, keyReadMs: 4000, signMs: 5000, budgetMs: 15_000, costProbeMs: 10_000 });
  });
});

describe("the order's deadline", () => {
  const needed = DELIVERY_MARGIN_S + SIGNATURE_TIMING.budgetMs / 1000;
  /** Time jumps to `at` once the report is being written, after the pipeline's own expiry check. */
  const lateBy = (at: number): Opts => {
    let now = NOW;
    return { now: () => now, llm: { async write() { now = at; return { prose: { summary: "ok", findings: [] }, model: "m/x" }; } } };
  };
  test("the margin is 60 s on top of the budget", () => {
    expect(needed).toBe(75);
  });
  test("with too little time left, nothing is asked and the report goes out unsigned", async () => {
    const t = setup(lateBy(DEADLINE - needed));
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    expect(t.report()).not.toHaveProperty("auth");
    expect([t.calls.signed, t.calls.keyReads]).toEqual([[], []]);
    expect(t.calls.deliver).toHaveLength(1);
    expect(lines(t)).toEqual(["order 7: report unsigned (too little time)"]);
  });
  test("a step that uses its whole budget still leaves the margin, by the clock that checks the deadline", async () => {
    // The clock advances by the whole budget while the API hangs; the budget itself is shortened to keep the test fast.
    const budgetS = 1;
    let now = NOW;
    let deliveredAt = 0;
    const t = setup({
      now: () => now, timing: { signMs: 60_000, budgetMs: budgetS * 1000 },
      llm: { async write() { now = DEADLINE - DELIVERY_MARGIN_S - budgetS - 1; return { prose: { summary: "ok", findings: [] }, model: "m/x" }; } },
      signReport: () => { now += budgetS; return never(); },
    });
    const deliver = t.deps.operator.deliver;
    t.deps.operator.deliver = async (...a) => { deliveredAt = now; return deliver(...a); };
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    expect(t.calls.signed).toHaveLength(1);
    expect(lines(t)).toEqual(["order 7: report unsigned (out of time)"]);
    expect(DEADLINE - deliveredAt).toBeGreaterThanOrEqual(DELIVERY_MARGIN_S);
  });
  test("with one second more, it is signed", async () => {
    await expectSigned(setup(lateBy(DEADLINE - needed - 1)));
  });
});

test("the signing step logs no hash, text, signature, key, address, URL or raw error", async () => {
  const noisy = `http://user:pw@be.internal/v1/report-signatures ${OPERATOR}`;
  const runs: Opts[] = [
    {}, { signReport: async () => { throw new ApiError(422, noisy); } }, { signReport: async () => { throw new Error(noisy); } },
    { readKey: async () => { throw new Error(noisy); } }, { sender: () => { throw new Error(noisy); } },
    { signReport: async (r) => signReportWith(r, otherPq) },
  ];
  for (const o of runs) {
    const t = setup(o);
    expect((await handleOrder(t.order, t.biz, t.deps)).status).toBe("delivered");
    const said = t.logs.join("\n") + JSON.stringify(t.calls.decisions, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    const signed = t.calls.signed[0];
    const secrets = [
      "be.internal", "user:pw", OPERATOR, ADDR, "qredit-report-v1", Buffer.from(operatorPq.publicKey).toString("base64").slice(0, 40),
      t.stored().slice(0, 40), ...(signed ? [signed.reportHash] : []),
      ...[(t.report() as { auth?: { signature: string } }).auth?.signature.slice(0, 40)].filter((x) => x !== undefined),
    ];
    for (const s of secrets) expect(said).not.toContain(s);
  }
});
