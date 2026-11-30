// @vitest-environment node
// Real ML-DSA-87 signatures from throwaway keys go through the real checkAuth; only the chain is a fake.
import { generatePqcKeypair } from "@qorechain/sdk";
import { hexToQor } from "@qredit/qore/address";
import { reportDigest, reportText, signText } from "@qredit/qore/signed";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const getTransaction = vi.hoisted(() => vi.fn());
vi.mock("@/lib/chain", () => ({
  publicClient: { getTransaction: (a: unknown) => getTransaction(a) },
  restUrl: () => "https://app.example/api/chain/rest",
}));
// The backend names another operator, as after an agent key rotation. Its key is registered too, so a check that
// trusted the backend would accept that operator's signature.
const getBusinesses = vi.hoisted(() => vi.fn());
vi.mock("@/modules/market/api/market.api", () => ({ getBusinesses }));

import { env } from "@/lib/env";
import { loadWithLimit, LOAD_LIMIT_MS } from "@/lib/limit";
import { checkReportSignature, TX_READ_LIMIT_MS } from "@/modules/inbox/api/reportSignature";
import { parseReport } from "@/modules/inbox/schemas/report.schema";

const VAULT = "0x37bbb37dd96a973a22ca64bc809a8bc4d54b03d4" as const;
const OTHER_VAULT = "0x1111111111111111111111111111111111111111" as const;
const OPERATOR = "0xa1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e" as const;
const OTHER = "0xb2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f" as const;
const TX = `0x${"ab".repeat(32)}` as const;
const operatorKey = generatePqcKeypair(new Uint8Array(32).fill(1));
const otherKey = generatePqcKeypair(new Uint8Array(32).fill(2));

const REPORT = {
  v: 1,
  business: "counterparty-check",
  verdict: { label: "A", rule: "otherwise" },
  facts: { txSent: 1284, laterFact: { z: 1, a: [null, true] } },
  findings: [],
  summary: "A short summary.",
  generatedBy: "facts-only",
  createdAt: "2026-11-25T14:30:00Z",
  laterField: { b: 2, a: 1 },
};

type Json = Record<string, unknown>;
const signed = (report: Json, o: { key?: typeof operatorKey; signer?: string; vault?: string; orderId?: string; chainId?: string } = {}): Json => ({
  ...report,
  auth: signText({
    chainId: o.chainId ?? env.chainId,
    secretKey: (o.key ?? operatorKey).secretKey,
    signer: o.signer ?? OPERATOR,
    text: reportText({ vault: o.vault ?? VAULT, orderId: o.orderId ?? "5", reportHash: reportDigest(report) }),
  }),
});
const check = (report: unknown, o: { vault?: `0x${string}`; orderId?: string } = {}) =>
  checkReportSignature({ vault: o.vault ?? VAULT, orderId: o.orderId ?? "5", report, deliveredTx: TX });

// The chain's keys by account; the fake answers like GET /qorechain/pqc/v1/account/{qor1...}.
let keys: Record<string, Uint8Array>;
const fetchFn = vi.fn();
const account = (key: Uint8Array) => ({ found: true, account: { public_key: Buffer.from(key).toString("base64"), possession_proven: true } });

beforeEach(() => {
  keys = { [hexToQor(OPERATOR)]: operatorKey.publicKey, [hexToQor(OTHER)]: otherKey.publicKey };
  getBusinesses.mockReset().mockResolvedValue([{ vault: VAULT, operator: OTHER }]);
  getTransaction.mockReset().mockResolvedValue({ from: OPERATOR, to: VAULT });
  fetchFn.mockReset().mockImplementation(async (url: string) => {
    const key = keys[url.split("/").pop()!];
    return new Response(JSON.stringify(key ? account(key) : { found: false, account: null }));
  });
  vi.stubGlobal("fetch", fetchFn);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const deep = (levels: number) => {
  let value: unknown = 1;
  for (let i = 0; i < levels; i++) value = { a: value };
  return value;
};

test("a report signed by the sender of the delivery is valid; the transaction and the key are read from the chain", async () => {
  expect(await check(signed(REPORT))).toBe("valid");
  expect(getTransaction).toHaveBeenCalledWith({ hash: TX });
  expect(fetchFn.mock.calls.map((c) => c[0])).toEqual([`https://app.example/api/chain/rest/qorechain/pqc/v1/account/${hexToQor(OPERATOR)}`]);
});

test("the signer is the sender of the delivery even when the backend names another operator", async () => {
  expect(await check(signed(REPORT))).toBe("valid");
  expect(await check(signed(REPORT, { key: otherKey, signer: OTHER }))).toBe("invalid");
  expect(getBusinesses).not.toHaveBeenCalled();
});

test("addresses are compared without regard to case", async () => {
  getTransaction.mockResolvedValue({ from: OPERATOR.toUpperCase().replace("0X", "0x"), to: VAULT.toUpperCase().replace("0X", "0x") });
  expect(await check(signed(REPORT))).toBe("valid");
});

test("the unsealed value is what is signed: the parsed report has another digest, because it drops unknown fields and fills defaults", async () => {
  const raw = signed(REPORT);
  const parsed = parseReport(raw)!;
  expect(reportDigest(parsed.report as unknown as Json)).not.toBe(reportDigest(raw));
  expect(await check(raw)).toBe("valid");
});

test("the check does not change the report", async () => {
  const raw = signed(REPORT);
  const before = JSON.stringify(raw);
  await check(raw);
  expect(JSON.stringify(raw)).toBe(before);
});

describe("a signature that does not belong to this report is invalid", () => {
  test("a changed value, a removed unknown field and an added field", async () => {
    const raw = signed(REPORT);
    const without = { ...raw };
    delete without.laterField;
    expect(await check({ ...raw, summary: "Another summary." })).toBe("invalid");
    expect(await check(without)).toBe("invalid");
    expect(await check({ ...raw, extra: 1 })).toBe("invalid");
  });
  test("another order, vault or chain", async () => {
    expect(await check(signed(REPORT), { orderId: "6" })).toBe("invalid");
    getTransaction.mockResolvedValue({ from: OPERATOR, to: OTHER_VAULT });
    expect(await check(signed(REPORT), { vault: OTHER_VAULT })).toBe("invalid");
    getTransaction.mockResolvedValue({ from: OPERATOR, to: VAULT });
    expect(await check(signed(REPORT, { chainId: "qorechain-other" }))).toBe("invalid");
  });
  test("a real signature of another account, named as signer or not, is not the sender's", async () => {
    // A signature that is correct for its own named signer, whose key is registered: only the sender of the delivery counts.
    expect(await check(signed(REPORT, { key: otherKey, signer: OTHER }))).toBe("invalid");
    expect(await check(signed(REPORT, { key: otherKey, signer: OPERATOR }))).toBe("invalid");
    expect(fetchFn.mock.calls.every((c) => String(c[0]).endsWith(hexToQor(OPERATOR)))).toBe(true);
  });
  test("a key that is not registered", async () => {
    keys = {};
    expect(await check(signed(REPORT))).toBe("invalid");
  });
  test("a malformed auth", async () => {
    for (const auth of ["text", 5, [], {}, { ...(signed(REPORT).auth as Json), signature: "AAAA" }]) expect(await check({ ...REPORT, auth })).toBe("invalid");
  });
});

test("a delivery sent to another contract, or that created one, names no signer: invalid without a key read", async () => {
  for (const to of [OTHER_VAULT, null]) {
    getTransaction.mockResolvedValue({ from: OPERATOR, to });
    expect(await check(signed(REPORT))).toBe("invalid");
  }
  expect(fetchFn).not.toHaveBeenCalled();
});

test("a value with no auth, whatever its type, is missing, and nothing is read", async () => {
  for (const value of [REPORT, { ...REPORT, auth: null }, { ...REPORT, auth: undefined }, {}, null, undefined, "text", 5, true, [], [{ auth: {} }], Object.assign([1], { auth: {} }), Object.create({ auth: {} }), deep(20_000)]) {
    expect(await check(value)).toBe("missing");
  }
  expect(getTransaction).not.toHaveBeenCalled();
  expect(fetchFn).not.toHaveBeenCalled();
});

test("an error while the digest is computed is invalid, not unchecked, and nothing is read", async () => {
  const auth = signed(REPORT).auth;
  const nested = { ...REPORT, facts: deep(20_000) };
  expect(() => reportDigest(nested)).toThrow(/cannot be represented as JSON/);
  expect(await check({ ...nested, auth })).toBe("invalid");
  expect(getTransaction).not.toHaveBeenCalled();
});

describe("only a failed read is unchecked", () => {
  test("the transaction is not found or cannot be read", async () => {
    getTransaction.mockRejectedValue(new Error("not found"));
    expect(await check(signed(REPORT))).toBe("unchecked");
  });
  test("the answer holds no sender", async () => {
    for (const answer of [null, {}, { from: "nope", to: VAULT }]) {
      getTransaction.mockResolvedValue(answer);
      expect(await check(signed(REPORT))).toBe("unchecked");
    }
  });
  test("the key cannot be read", async () => {
    fetchFn.mockRejectedValue(new Error("offline"));
    expect(await check(signed(REPORT))).toBe("unchecked");
    fetchFn.mockImplementation(async () => new Response("{}", { status: 502 }));
    expect(await check(signed(REPORT))).toBe("unchecked");
  });
  test("a transaction read that never answers ends at its time limit", async () => {
    vi.useFakeTimers();
    getTransaction.mockReturnValue(new Promise(() => {}));
    const result = check(signed(REPORT));
    await vi.advanceTimersByTimeAsync(TX_READ_LIMIT_MS + 1);
    expect(await result).toBe("unchecked");
  });
  test("a key read that never answers ends at the time limit of the key reader", async () => {
    fetchFn.mockImplementation((_url: string, init: RequestInit) => new Promise((_ok, fail) => init.signal!.addEventListener("abort", () => fail(new Error("aborted")))));
    vi.useFakeTimers();
    const result = check(signed(REPORT));
    await vi.advanceTimersByTimeAsync(8_001);
    expect(await result).toBe("unchecked");
  });
});

describe("loading the signing code", () => {
  const unhandled = vi.fn();
  beforeEach(() => {
    unhandled.mockReset();
    process.on("unhandledRejection", unhandled);
    vi.useFakeTimers();
  });
  afterEach(() => void process.off("unhandledRejection", unhandled));
  /** Lets Node report a rejection that nothing handled. */
  const settle = async () => {
    vi.useRealTimers();
    await new Promise((resolve) => setTimeout(resolve, 20));
  };

  test("a load that never ends stops after 15 seconds", async () => {
    expect(LOAD_LIMIT_MS).toBe(15_000);
    const outcome = loadWithLimit(() => new Promise(() => {})).catch((e: Error) => e.message);
    const ended = vi.fn();
    void outcome.then(ended);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(ended).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(await outcome).toMatch(/took too long/);
  });

  test.each(["ends", "fails"])("a load that %s after the limit is ignored and leaves no unhandled rejection", async (how) => {
    let end!: () => void;
    const load = () => new Promise<string>((ok, no) => (end = () => (how === "ends" ? ok("late") : no(new Error("late")))));
    const outcome = loadWithLimit(load).then(() => "used", () => "refused");
    await vi.advanceTimersByTimeAsync(LOAD_LIMIT_MS + 1);
    end();
    expect(await outcome).toBe("refused");
    await settle();
    expect(unhandled).not.toHaveBeenCalled();
  });

  test("every call loads again, so a failed load can be tried again", async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce("code");
    await expect(loadWithLimit(load)).rejects.toThrow("offline");
    expect(await loadWithLimit(load)).toBe("code");
    expect(load).toHaveBeenCalledTimes(2);
  });
});
