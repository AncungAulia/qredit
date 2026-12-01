import { beforeAll, describe, expect, test } from "bun:test";
import type { Business } from "../../src/db/store/businesses.ts";
import type { Order } from "../../src/db/store/orders.ts";
import { createReportSigner, ReportSignInternal, ReportSignRejected, ReportSignUnavailable, viemOperatorReader } from "../../src/services/report-signer.ts";
import { CHAIN_ID, fragments, REPORT_HASH, signatureFragments, testAccounts, type TestAccount, VAULT, verifyReport } from "../helpers/report-signing.ts";

let acc: Awaited<ReturnType<typeof testAccounts>>;
beforeAll(async () => {
  acc = await testAccounts();
});

const biz = (over: Partial<Business> = {}): Business => ({
  slug: "s", vault: VAULT, name: "n", tagline: "t", services: [], operator: "0x0000000000000000000000000000000000000001", spender: "0xsp",
  startBlock: 1, version: 2, ended: null, retired: false, ...over,
});
const order = (status: Order["status"], over: Partial<Order> = {}): Order => ({
  vault: VAULT, orderId: "7", buyer: "0xb", serviceId: 0, price: "1", requestRef: "0xr", deadline: 1, status, placedTx: "0xt", placedBlock: 1,
  envelopeHash: null, reviewEnds: null, refund: null, ...over,
});

type Setup = {
  businesses?: Business[];
  orders?: Order[];
  operator?: () => Promise<string>;
  operators?: () => TestAccount[];
  neverSign?: () => string[];
  timeoutMs?: number;
};
function setup(o: Setup = {}) {
  const logs: string[] = [];
  const reads: string[] = [];
  const businesses = o.businesses ?? [biz()];
  const orders = o.orders ?? [order("claimed")];
  const sign = createReportSigner({
    chainId: CHAIN_ID,
    vaults: async () => businesses,
    order: async (vault, orderId) => orders.find((x) => x.vault === vault && x.orderId === orderId) ?? null,
    readOperator: async (vault) => {
      reads.push(vault);
      return o.operator ? o.operator() : acc.operatorA.evm;
    },
    operators: (o.operators ?? (() => [acc.operatorA, acc.operatorB]))(),
    neverSign: (o.neverSign ?? (() => []))(),
    timeoutMs: o.timeoutMs,
    log: (line: string) => logs.push(line),
  });
  const req = (over: Partial<{ vault: string; orderId: string; reportHash: string }> = {}) => ({ vault: VAULT, orderId: "7", reportHash: REPORT_HASH, ...over });
  return { sign, logs, reads, req };
}

describe("signing a report", () => {
  test("returns a signature by the on-chain operator that verifies for this report only", async () => {
    const { sign, req } = setup();
    const auth = await sign(req());
    expect(auth.scheme).toBe("ml-dsa-87");
    expect(auth.signer).toBe(acc.operatorA.evm.toLowerCase());
    expect(await verifyReport(auth, { account: acc.operatorA, orderId: "7" })).toBe("valid");
    expect(await verifyReport(auth, { account: acc.operatorA, orderId: "8" })).toBe("invalid");
    expect(await verifyReport(auth, { account: acc.operatorA, orderId: "7", vault: "0x37bbb37dd96a973a22ca64bc809a8bc4d54b03d5" })).toBe("invalid");
    expect(await verifyReport(auth, { account: acc.operatorA, orderId: "7", reportHash: `0x${"cd".repeat(32)}` })).toBe("invalid");
    expect(await verifyReport(auth, { account: acc.operatorA, orderId: "7", chainId: "qorechain-other" })).toBe("invalid");
    expect(await verifyReport(auth, { account: acc.operatorB, orderId: "7" })).toBe("invalid");
  });

  test("an open order can be signed for as well as a claimed one", async () => {
    const { sign, req } = setup({ orders: [order("open")] });
    expect(await verifyReport(await sign(req()), { account: acc.operatorA, orderId: "7" })).toBe("valid");
  });

  test("mixed-case input is accepted and gives a signature that verifies", async () => {
    const { sign, req, reads } = setup();
    const auth = await sign(req({ vault: VAULT.toUpperCase().replace("0X", "0x"), reportHash: REPORT_HASH.toUpperCase().replace("0X", "0x") }));
    expect(await verifyReport(auth, { account: acc.operatorA, orderId: "7" })).toBe("valid");
    expect(reads).toEqual([VAULT]);
  });

  test("the on-chain operator decides the key, whatever the database says", async () => {
    // The database claims operator A; the chain says operator B.
    const { sign, req } = setup({ businesses: [biz({ operator: acc.operatorA.evm.toLowerCase() })], operator: async () => acc.operatorB.evm });
    const auth = await sign(req());
    expect(auth.signer).toBe(acc.operatorB.evm.toLowerCase());
    expect(await verifyReport(auth, { account: acc.operatorB, orderId: "7" })).toBe("valid");
    expect(await verifyReport(auth, { account: acc.operatorA, orderId: "7" })).toBe("invalid");
  });

  test("the on-chain operator is matched without regard to letter case", async () => {
    const { sign, req } = setup({ operator: async () => acc.operatorB.evm.toLowerCase() });
    expect((await sign(req())).signer).toBe(acc.operatorB.evm.toLowerCase());
    const upper = setup({ operator: async () => acc.operatorB.evm.toUpperCase().replace("0X", "0x") });
    expect((await upper.sign(upper.req())).signer).toBe(acc.operatorB.evm.toLowerCase());
  });
});

describe("refusals", () => {
  const refused = async (s: ReturnType<typeof setup>, over: Parameters<ReturnType<typeof setup>["req"]>[0] = {}) => {
    const err = await s.sign(s.req(over)).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(ReportSignRejected);
    return (err as Error).message;
  };

  test.each(["delivered", "in_review", "settled", "rejected", "declined", "reclaimed"] as const)("an order that is %s is refused without a chain read", async (status) => {
    const s = setup({ orders: [order(status)] });
    await refused(s);
    expect(s.reads).toEqual([]);
  });

  test("an unknown order is refused", async () => {
    await refused(setup(), { orderId: "99" });
  });

  test("an order id that exists only in another vault is refused", async () => {
    const other = "0x37bbb37dd96a973a22ca64bc809a8bc4d54b03d5";
    const s = setup({ businesses: [biz(), biz({ vault: other, slug: "o" })], orders: [order("claimed", { vault: other, orderId: "55" })] });
    await refused(s, { orderId: "55" });
    expect(s.reads).toEqual([]);
  });

  test("an unknown vault, a v1 vault and a retired vault are refused without a chain read", async () => {
    for (const businesses of [[], [biz({ version: 1 })], [biz({ retired: true })]]) {
      const s = setup({ businesses });
      await refused(s);
      expect(s.reads).toEqual([]);
    }
  });

  test("an operator the backend does not hold is refused", async () => {
    await refused(setup({ operator: async () => "0x00000000000000000000000000000000000000ee" }));
  });

  test("a relayer or treasury account is never used, even when passed as an operator", async () => {
    for (const held of [acc.relayer, acc.treasury]) {
      const s = setup({
        operator: async () => held.evm,
        operators: () => [acc.operatorA, held],
        neverSign: () => [acc.relayer.evm, acc.treasury.evm],
      });
      await refused(s);
    }
  });

  test("a vault that has the relayer as operator is refused even if the relayer key is in the list", async () => {
    const s = setup({ operator: async () => acc.relayer.evm, operators: () => [acc.relayer], neverSign: () => [acc.relayer.evm.toLowerCase()] });
    await refused(s);
  });

  test("the messages are short and fixed", async () => {
    const messages = [
      await refused(setup({ businesses: [] })),
      await refused(setup({ orders: [order("settled")] })),
      await refused(setup({ operator: async () => "0x00000000000000000000000000000000000000ee" })),
    ];
    for (const m of messages) expect(m.length).toBeLessThan(60);
    expect(new Set(messages).size).toBe(3);
  });
});

describe("chain read failure", () => {
  test("a failed read is a temporary failure and nothing is signed", async () => {
    const s = setup({ operator: async () => { throw new Error("connect ECONNREFUSED https://rpc.example/?key=SECRETKEY123"); } });
    const err = await s.sign(s.req()).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(ReportSignUnavailable);
    expect((err as Error).message).not.toContain("SECRETKEY123");
    expect(s.logs.join("\n")).not.toContain("SECRETKEY123");
  });

  test("a read that never answers ends before 5 seconds", async () => {
    const s = setup({ operator: () => new Promise<string>(() => {}) });
    const t0 = performance.now();
    const err = await Promise.race([s.sign(s.req()).then(() => null, (e: unknown) => e), new Promise((r) => setTimeout(() => r("still waiting"), 4800))]);
    expect(err).toBeInstanceOf(ReportSignUnavailable);
    expect(performance.now() - t0).toBeLessThan(4500);
  }, 8000);

  test("the read timeout can be shortened", async () => {
    const s = setup({ operator: () => new Promise<string>(() => {}), timeoutMs: 50 });
    const t0 = performance.now();
    const outcome = await Promise.race([s.sign(s.req()).catch(() => "ended"), new Promise((r) => setTimeout(() => r("still waiting"), 1500))]);
    expect(outcome).toBe("ended");
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  test("an answer that is not an address is a temporary failure", async () => {
    const s = setup({ operator: async () => "not an address" });
    expect(await s.sign(s.req()).then(() => null, (e: unknown) => e)).toBeInstanceOf(ReportSignUnavailable);
  });
});

describe("own check", () => {
  test("a signature that does not verify with the account's own key is never returned", async () => {
    // Operator A's secret key paired with operator B's public key: signing works, verifying cannot.
    const broken = { ...acc.operatorA, pqc: { publicKey: acc.operatorB.pqc.publicKey, secretKey: acc.operatorA.pqc.secretKey } };
    const s = setup({ operators: () => [broken as TestAccount] });
    const err = await s.sign(s.req()).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(ReportSignRejected);
    expect(err).not.toBeInstanceOf(ReportSignUnavailable);
    expect(err).toBeInstanceOf(ReportSignInternal);
    expect(s.logs.length).toBe(1);
    expect(s.logs[0]).toContain("own-check-failed");
  });

  test("a malformed secret key gives the fixed error and one log line, and its bytes appear nowhere", async () => {
    const marker = "KEYMARKER-secret-bytes";
    const bad = { ...acc.operatorA, pqc: { publicKey: acc.operatorA.pqc.publicKey, secretKey: new TextEncoder().encode(marker) } } as TestAccount;
    const s = setup({ operators: () => [bad] });
    const err = (await s.sign(s.req()).then(() => null, (e: unknown) => e)) as Error;
    expect(err).toBeInstanceOf(ReportSignInternal);
    expect(err.message).toBe("report signing failed");
    expect(s.logs.length).toBe(1);
    expect(s.logs[0]).toContain("sign-failed");
    const text = [err.message, err.stack ?? "", s.logs.join("\n"), String((err as { cause?: unknown }).cause ?? "")].join("\n");
    expect(text).not.toContain(marker);
    expect(text).not.toContain(Buffer.from(marker).toString("hex"));
    expect(text).not.toContain(Buffer.from(marker).toString("base64"));
  });

  test("a database error gives one log line, the typed internal error and none of its text", async () => {
    const logs: string[] = [];
    const sign = createReportSigner({
      chainId: CHAIN_ID, vaults: async () => { throw new Error("DBMARKER-host"); }, order: async () => null, readOperator: async () => acc.operatorA.evm,
      operators: [acc.operatorA], neverSign: [], log: (l: string) => logs.push(l),
    });
    const err = (await sign({ vault: VAULT, orderId: "7", reportHash: REPORT_HASH }).then(() => null, (e: unknown) => e)) as Error;
    expect(err).toBeInstanceOf(ReportSignInternal);
    expect(`${err.message}${err.stack}`).not.toContain("DBMARKER");
    expect(logs.length).toBe(1);
    expect(logs[0]).toContain("db-unavailable");
    expect(logs[0]).not.toContain("DBMARKER");
  });
});

describe("logging and leaks", () => {
  test("one line per request with the vault, order and result, and nothing secret", async () => {
    const ok = setup();
    const auth = await ok.sign(ok.req());
    const cases = [
      setup({ businesses: [] }),
      setup({ orders: [order("settled")] }),
      setup({ operator: async () => "0x00000000000000000000000000000000000000ee" }),
      setup({ operator: async () => { throw new Error(`boom ${REPORT_HASH}`); } }),
    ];
    for (const c of cases) await c.sign(c.req()).catch(() => {});
    const everything = [ok, ...cases];
    for (const c of everything) expect(c.logs.length).toBe(1);
    expect(ok.logs[0]).toContain(VAULT);
    expect(ok.logs[0]).toContain("7");
    expect(ok.logs[0]).toContain("signed");
    const all = everything.flatMap((c) => c.logs).join("\n");
    const secrets = [
      REPORT_HASH, REPORT_HASH.slice(2), REPORT_HASH.slice(10, 40), "qredit-report-v1", ...signatureFragments(auth),
      ...fragments(acc.operatorA.pqc.secretKey), ...fragments(acc.operatorA.pqc.publicKey),
    ];
    for (const secret of secrets) expect(all).not.toContain(secret);
    expect(all).not.toMatch(/[A-Za-z0-9+/]{60,}/);
  });

  test("the signing path never reads the key pair of a held account into an error", async () => {
    const s = setup({ operator: async () => { throw new Error("x"); } });
    const err = (await s.sign(s.req()).catch((e: unknown) => e)) as Error;
    const text = `${err.message}${err.stack ?? ""}`;
    for (const f of fragments(acc.operatorA.pqc.secretKey)) expect(text).not.toContain(f);
  });
});

describe("viemOperatorReader", () => {
  test("reads operator() from the vault with the generated ABI", async () => {
    const calls: { address: string; functionName: string; abi: readonly { type: string; name?: string; stateMutability?: string; outputs?: { type: string }[] }[] }[] = [];
    const read = viemOperatorReader({ readContract: (async (a: (typeof calls)[number]) => (calls.push(a), acc.operatorA.evm)) as never });
    expect(await read(VAULT)).toBe(acc.operatorA.evm);
    expect(calls[0]!.address).toBe(VAULT);
    expect(calls[0]!.functionName).toBe("operator");
    const fn = calls[0]!.abi.find((i) => i.type === "function" && i.name === "operator");
    expect(fn?.stateMutability).toBe("view");
    expect(fn?.outputs?.map((o) => o.type)).toEqual(["address"]);
  });
});
