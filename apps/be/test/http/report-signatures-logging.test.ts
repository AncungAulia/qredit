import { afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { Business } from "../../src/db/store/businesses.ts";
import type { Order } from "../../src/db/store/orders.ts";
import { createApp } from "../../src/http/app.ts";
import { createReportSigner } from "../../src/services/report-signer.ts";
import { CHAIN_ID, REPORT_HASH, testAccounts, type TestAccount, VAULT } from "../helpers/report-signing.ts";

const TOKEN = "t".repeat(32);
const DB_MARKER = "DBMARKER-postgres://user:pw@db.internal:5432/qredit";
const KEY_MARKER = "KEYMARKER-secret-bytes";
let acc: Awaited<ReturnType<typeof testAccounts>>;
beforeAll(async () => {
  acc = await testAccounts();
});

// Every line written through console, whatever the level.
let lines: string[];
const saved = { log: console.log, error: console.error, warn: console.warn, info: console.info };
beforeEach(() => {
  lines = [];
  const take = (...a: unknown[]) => void lines.push(a.map(String).join(" "));
  console.log = take;
  console.error = take;
  console.warn = take;
  console.info = take;
});
afterEach(() => Object.assign(console, saved));

const biz = (): Business => ({
  slug: "s", vault: VAULT, name: "n", tagline: "t", services: [], operator: "0x1", spender: "0x2", startBlock: 1, version: 2, ended: null, retired: false,
});
const order = (status: Order["status"] = "claimed"): Order => ({
  vault: VAULT, orderId: "7", buyer: "0xb", serviceId: 0, price: "1", requestRef: "0xr", deadline: 1, status, placedTx: "0xt", placedBlock: 1,
  envelopeHash: null, reviewEnds: null, refund: null,
});

type Over = {
  vaults?: () => Promise<Business[]>;
  order?: () => Promise<Order | null>;
  readOperator?: () => Promise<string>;
  operators?: TestAccount[];
};
const appWith = (signReport: Parameters<typeof createApp>[0]["signReport"]) =>
  createApp({
    db: undefined as never, engineToken: TOKEN, corsOrigins: [], relayerAddress: "r", relay: async () => ({ txHash: "H", success: true }),
    faucet: async () => ({ tx: "F" }), verifyCard: async () => ({ ok: true }), trustedProxyHops: 1, rateLimits: { envelopes: 1000, cards: 1000, faucet: 1000 },
    signReport,
  });
const send = (app: ReturnType<typeof createApp>) =>
  app.request("/v1/report-signatures", {
    method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ vault: VAULT, orderId: "7", reportHash: REPORT_HASH }),
  });

// No injected log: the signer writes through its default, so any extra console line from anywhere is counted.
const call = async (o: Over = {}) => {
  const app = appWith(
    createReportSigner({
      chainId: CHAIN_ID, vaults: o.vaults ?? (async () => [biz()]), order: o.order ?? (async () => order()),
      readOperator: o.readOperator ?? (async () => acc.operatorA.evm), operators: o.operators ?? [acc.operatorA], neverSign: [acc.relayer.evm, acc.treasury.evm],
    }),
  );
  const res = await send(app);
  return { status: res.status, text: await res.text() };
};

const brokenKey = (): TestAccount => ({ ...acc.operatorA, pqc: { publicKey: acc.operatorA.pqc.publicKey, secretKey: new TextEncoder().encode(KEY_MARKER) } }) as TestAccount;
// The signing step itself throws an error that names a marker, as a library could when it rejects a key.
const throwingKey = (): TestAccount =>
  ({ ...acc.operatorA, pqc: { publicKey: acc.operatorA.pqc.publicKey, get secretKey(): Uint8Array { throw new Error(KEY_MARKER); } } }) as TestAccount;
const mismatched = (): TestAccount => ({ ...acc.operatorA, pqc: { publicKey: acc.operatorB.pqc.publicKey, secretKey: acc.operatorA.pqc.secretKey } }) as TestAccount;
const dbDown = async (): Promise<never> => {
  throw new Error(DB_MARKER);
};

describe("exactly one log line per request", () => {
  // Thunks, because the accounts exist only once beforeAll has run.
  const cases: [string, () => Over, number, string][] = [
    ["signed", () => ({}), 200, "result=signed"],
    ["unknown vault", () => ({ vaults: async () => [] }), 422, "result=unknown-vault"],
    ["order not open", () => ({ order: async () => order("settled") }), 422, "result=order-not-open"],
    ["order missing", () => ({ order: async () => null }), 422, "result=order-not-open"],
    ["operator not held", () => ({ readOperator: async () => "0x00000000000000000000000000000000000000ee" }), 422, "result=operator-not-held"],
    ["chain read failure", () => ({ readOperator: async () => { throw new Error("rpc"); } }), 503, "result=chain-unavailable"],
    ["database failure reading vaults", () => ({ vaults: dbDown }), 500, "result=db-unavailable"],
    ["database failure reading the order", () => ({ order: dbDown }), 500, "result=db-unavailable"],
    ["signing failure", () => ({ operators: [brokenKey()] }), 500, "result=sign-failed"],
    ["signing error that names a marker", () => ({ operators: [throwingKey()] }), 500, "result=sign-failed"],
    ["own check failure", () => ({ operators: [mismatched()] }), 500, "result=own-check-failed"],
  ];
  test.each(cases)("%s", async (_name, over, status, result) => {
    const res = await call(over());
    expect(res.status).toBe(status);
    expect(lines.length).toBe(1);
    expect(lines[0]).toContain("[report-sign]");
    expect(lines[0]).toContain(result);
  });

  test.each(cases.filter((c) => c[2] === 500))("%s answers the same generic 500 and leaks no marker", async (_name, over) => {
    const res = await call(over());
    expect(JSON.parse(res.text)).toEqual({ error: "internal error" });
    const everything = `${res.text}\n${lines.join("\n")}`;
    expect(everything).not.toContain("DBMARKER");
    expect(everything).not.toContain("KEYMARKER");
    expect(everything).not.toContain("postgres://");
  });

  test("an error nobody expected still reaches the app-wide handler", async () => {
    const res = await send(appWith(async () => { throw new Error("surprise"); }));
    expect(res.status).toBe(500);
    expect(lines).toEqual(["[http] surprise"]);
  });
});
