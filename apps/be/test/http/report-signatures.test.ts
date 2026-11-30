import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { MessageAuth } from "@qredit/qore";
import type { Db } from "../../src/db/client.ts";
import { applyVaultEvent, getOrder, listBusinesses, upsertBusiness } from "../../src/db/store/index.ts";
import { createApp } from "../../src/http/app.ts";
import { createReportSigner } from "../../src/services/report-signer.ts";
import { CHAIN_ID, fragments, REPORT_HASH, signatureFragments, testAccounts, VAULT, verifyReport } from "../helpers/report-signing.ts";
import { useTestDb } from "../helpers/db.ts";

const TOKEN = "t".repeat(32);
const OTHER_VAULT = "0x37bbb37dd96a973a22ca64bc809a8bc4d54b03d5";
const BUYER = "0x00000000000000000000000000000000000000bb";
const testDb = useTestDb();
let db: Db;
let acc: Awaited<ReturnType<typeof testAccounts>>;
let chainOperator: string;
let chainDown = false;
let chainReads = 0;
let logs: string[];
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  acc = await testAccounts();
});

const placed = (vault: string, orderId: string) => ({
  kind: "OrderPlaced" as const, vault, orderId, block: 100, logIndex: 0, tx: `0xtx${orderId}`, buyer: BUYER, serviceId: 0, price: "250000",
  requestRef: `0x${orderId.padStart(64, "0")}`, deadline: 2_000_000_000,
});
const business = (vault: string, version: 1 | 2 = 2) => ({
  slug: `s-${vault.slice(-2)}-${version}`, vault, name: "n", tagline: "t", services: [], operator: "0x00000000000000000000000000000000000000dd",
  spender: "0x00000000000000000000000000000000000000ee", startBlock: 1, version,
});

beforeEach(async () => {
  db = await testDb();
  logs = [];
  chainOperator = acc.operatorA.evm;
  chainDown = false;
  chainReads = 0;
  await upsertBusiness(db, business(VAULT));
  await applyVaultEvent(db, placed(VAULT, "7"));
  const signReport = createReportSigner({
    chainId: CHAIN_ID,
    vaults: () => listBusinesses(db),
    order: (vault, orderId) => getOrder(db, vault, orderId),
    readOperator: async () => {
      chainReads++;
      if (chainDown) throw new Error("rpc down");
      return chainOperator;
    },
    operators: [acc.operatorA, acc.operatorB],
    neverSign: [acc.relayer.evm, acc.treasury.evm],
    log: (line: string) => logs.push(line),
  });
  app = createApp({
    db, engineToken: TOKEN, corsOrigins: [], relayerAddress: "qor1relayer",
    relay: async () => ({ txHash: "H", success: true }),
    faucet: async () => ({ tx: "F" }),
    verifyCard: async () => ({ ok: true }),
    signReport,
    trustedProxyHops: 1,
    rateLimits: { envelopes: 1000, cards: 1000, faucet: 1000 },
  });
});

const engine = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" };
const body = (over: Record<string, unknown> = {}) => ({ vault: VAULT, orderId: "7", reportHash: REPORT_HASH, ...over });
const post = (b: unknown, headers: Record<string, string> = engine) =>
  app.request("/v1/report-signatures", { method: "POST", headers, body: typeof b === "string" ? b : JSON.stringify(b) });

describe("POST /v1/report-signatures", () => {
  test("answers 401 without a token and with a wrong token, and does nothing", async () => {
    expect((await post(body(), { "content-type": "application/json" })).status).toBe(401);
    expect((await post(body(), { authorization: `Bearer ${"x".repeat(32)}`, "content-type": "application/json" })).status).toBe(401);
    expect((await post(body(), { authorization: "Bearer ", "content-type": "application/json" })).status).toBe(401);
    expect(logs).toEqual([]);
  });

  test("signs a claimed order; the answer is a MessageAuth that verifies for that report only", async () => {
    const res = await post(body());
    expect(res.status).toBe(200);
    const auth = (await res.json()) as MessageAuth;
    expect(Object.keys(auth).sort()).toEqual(["scheme", "signature", "signer"]);
    expect(auth.signer).toBe(acc.operatorA.evm.toLowerCase());
    expect(await verifyReport(auth, { account: acc.operatorA, orderId: "7" })).toBe("valid");
    expect(await verifyReport(auth, { account: acc.operatorA, orderId: "8" })).toBe("invalid");
    expect(await verifyReport(auth, { account: acc.operatorA, orderId: "7", vault: OTHER_VAULT })).toBe("invalid");
    expect(await verifyReport(auth, { account: acc.operatorA, orderId: "7", reportHash: `0x${"cd".repeat(32)}` })).toBe("invalid");
  });

  test("signs an open order and a mixed-case request", async () => {
    await applyVaultEvent(db, placed(VAULT, "8"));
    const res = await post(body({ orderId: "8", vault: VAULT.toUpperCase().replace("0X", "0x"), reportHash: REPORT_HASH.toUpperCase().replace("0X", "0x") }));
    expect(res.status).toBe(200);
    expect(await verifyReport(await res.json(), { account: acc.operatorA, orderId: "8" })).toBe("valid");
  });

  test("the key follows the on-chain operator, not the database column", async () => {
    chainOperator = acc.operatorB.evm; // the database still lists a third address as operator
    const auth = (await (await post(body())).json()) as MessageAuth;
    expect(await verifyReport(auth, { account: acc.operatorB, orderId: "7" })).toBe("valid");
  });

  test.each([
    ["an unknown field", { text: "qredit-report-v1:0x00" }],
    ["a signer", { signer: "0x00000000000000000000000000000000000000aa" }],
    ["a chain id", { chainId: "other" }],
    ["an operator", { operator: "0x00000000000000000000000000000000000000aa" }],
    ["an extra field", { foo: 1 }],
  ])("refuses %s with 400", async (_name, extra) => {
    const res = await post(body(extra));
    expect(res.status).toBe(400);
    expect(logs).toEqual([]);
  });

  test.each([
    ["no vault", { vault: undefined }],
    ["a short vault", { vault: "0x1234" }],
    ["a vault without 0x", { vault: VAULT.slice(2) }],
    ["a non-hex vault", { vault: `0x${"g".repeat(40)}` }],
    ["a numeric order id", { orderId: 7 }],
    ["an order id with a leading zero", { orderId: "07" }],
    ["a negative order id", { orderId: "-1" }],
    ["a hex order id", { orderId: "0x7" }],
    ["an empty order id", { orderId: "" }],
    ["an order id longer than 78 digits", { orderId: "1".repeat(79) }],
    ["a short hash", { reportHash: `0x${"ab".repeat(31)}` }],
    ["a hash without 0x", { reportHash: "ab".repeat(32) }],
    ["a non-hex hash", { reportHash: `0x${"zz".repeat(32)}` }],
    ["a hash of the wrong type", { reportHash: 5 }],
  ])("refuses %s with 400", async (_name, over) => {
    expect((await post(body(over))).status).toBe(400);
    expect(logs).toEqual([]);
  });

  describe("order id range", () => {
    const MAX = (2n ** 256n - 1n).toString();
    test("accepts 2^256-1, which has 78 digits", async () => {
      expect(MAX.length).toBe(78);
      await applyVaultEvent(db, { ...placed(VAULT, MAX), requestRef: `0x${"11".repeat(32)}` });
      const res = await post(body({ orderId: MAX }));
      expect(res.status).toBe(200);
      expect(await verifyReport(await res.json(), { account: acc.operatorA, orderId: MAX })).toBe("valid");
    });
    test("refuses 79 digits with 400", async () => {
      expect((await post(body({ orderId: "9".repeat(79) }))).status).toBe(400);
      expect((await post(body({ orderId: `1${"0".repeat(78)}` }))).status).toBe(400);
    });
    test("a 78-digit id above 2^256-1 is refused with 422 and no chain read", async () => {
      expect((await post(body({ orderId: "9".repeat(78) }))).status).toBe(422);
      expect(chainReads).toBe(0);
    });
  });

  test("refuses a body that is not JSON, an array and null with 400", async () => {
    expect((await post("{not json")).status).toBe(400);
    expect((await post("[]")).status).toBe(400);
    expect((await post("null")).status).toBe(400);
  });

  test.each(["delivered", "in_review", "settled", "rejected", "declined", "reclaimed"])("refuses an order that is %s with 422", async (status) => {
    await db.query("update qredit.orders set status = $1 where vault = $2 and order_id = '7'", [status, VAULT]);
    const res = await post(body());
    expect(res.status).toBe(422);
    expect(Object.keys(await res.json())).toEqual(["error"]);
  });

  test("refuses an unknown order and an order id that exists only in another vault", async () => {
    await upsertBusiness(db, business(OTHER_VAULT));
    await applyVaultEvent(db, placed(OTHER_VAULT, "55"));
    expect((await post(body({ orderId: "99" }))).status).toBe(422);
    expect((await post(body({ orderId: "55" }))).status).toBe(422);
    expect((await post(body({ orderId: "55", vault: OTHER_VAULT }))).status).toBe(200);
  });

  test("refuses an unknown vault, a v1 vault and a retired vault", async () => {
    expect((await post(body({ vault: "0x00000000000000000000000000000000000000f1" }))).status).toBe(422);
    const v1 = "0x00000000000000000000000000000000000000a1";
    await upsertBusiness(db, business(v1, 1));
    await applyVaultEvent(db, placed(v1, "1"));
    expect((await post(body({ vault: v1, orderId: "1" }))).status).toBe(422);
    // A fresh v2 vault for the same slug retires the first one.
    const old = business(OTHER_VAULT);
    await upsertBusiness(db, old);
    await applyVaultEvent(db, placed(OTHER_VAULT, "3"));
    await upsertBusiness(db, { ...old, vault: "0x00000000000000000000000000000000000000a2" });
    expect((await post(body({ vault: OTHER_VAULT, orderId: "3" }))).status).toBe(422);
  });

  test("refuses an operator the backend does not hold, and the relayer and treasury accounts", async () => {
    for (const operator of ["0x00000000000000000000000000000000000000ee", acc.relayer.evm, acc.treasury.evm]) {
      chainOperator = operator;
      expect((await post(body())).status).toBe(422);
    }
  });

  test("answers 503 with a fixed message when the chain cannot be read, and signs nothing", async () => {
    chainDown = true;
    const res = await post(body());
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(text).not.toContain("rpc down");
    expect(text).not.toContain("signature");
    expect(logs.join("\n")).not.toContain("rpc down");
  });

  test("answers 500 with a fixed message when the signature does not verify with the account's own key", async () => {
    const broken = { ...acc.operatorA, pqc: { publicKey: acc.operatorB.pqc.publicKey, secretKey: acc.operatorA.pqc.secretKey } };
    const bad = createApp({
      db, engineToken: TOKEN, corsOrigins: [], relayerAddress: "r", relay: async () => ({ txHash: "H", success: true }), faucet: async () => ({ tx: "F" }),
      verifyCard: async () => ({ ok: true }), trustedProxyHops: 1, rateLimits: { envelopes: 1000, cards: 1000, faucet: 1000 },
      signReport: createReportSigner({
        chainId: CHAIN_ID, vaults: () => listBusinesses(db), order: (v, o) => getOrder(db, v, o), readOperator: async () => acc.operatorA.evm,
        operators: [broken], neverSign: [], log: (l: string) => logs.push(l),
      }),
    });
    const res = await bad.request("/v1/report-signatures", { method: "POST", headers: engine, body: JSON.stringify(body()) });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internal error" });
  });

  test("the call has no side effects and can be repeated", async () => {
    const before = await getOrder(db, VAULT, "7");
    expect((await post(body())).status).toBe(200);
    expect((await post(body())).status).toBe(200);
    expect(await getOrder(db, VAULT, "7")).toEqual(before);
  });

  test("logs one line per request and no hash, signature, text or key", async () => {
    const auth = (await (await post(body())).json()) as MessageAuth;
    await post(body({ orderId: "99" }));
    chainDown = true;
    await post(body());
    expect(logs.length).toBe(3);
    const all = logs.join("\n");
    expect(all).toContain(VAULT);
    for (const secret of [REPORT_HASH, REPORT_HASH.slice(2), "qredit-report-v1", ...signatureFragments(auth), ...fragments(acc.operatorA.pqc.secretKey)]) {
      expect(all).not.toContain(secret);
    }
  });

  test("failure bodies carry no signature, hash or key", async () => {
    const outputs: string[] = [];
    await db.query("update qredit.orders set status = 'settled' where order_id = '7'");
    outputs.push(await (await post(body())).text());
    outputs.push(await (await post(body({ text: "x" }))).text());
    chainDown = true;
    outputs.push(await (await post(body({ orderId: "99" }))).text());
    for (const o of outputs) {
      expect(o).not.toContain(REPORT_HASH);
      expect(o).not.toContain(acc.operatorA.evm.toLowerCase());
      expect(o.length).toBeLessThan(120);
    }
  });
});
