import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { Business } from "../../src/db/store/businesses.ts";
import type { Order } from "../../src/db/store/orders.ts";
import { reportSignerFor, ReportSignRejected } from "../../src/services/report-signer.ts";
import { CHAIN_ID, REPORT_HASH, testAccounts, type TestAccount, VAULT, verifyReport } from "../helpers/report-signing.ts";

let acc: Awaited<ReturnType<typeof testAccounts>>;
beforeAll(async () => {
  acc = await testAccounts();
});

const biz: Business = { slug: "s", vault: VAULT, name: "n", tagline: "t", services: [], operator: "0x1", spender: "0x2", startBlock: 1, version: 2, ended: null, retired: false };
const order: Order = {
  vault: VAULT, orderId: "7", buyer: "0xb", serviceId: 0, price: "1", requestRef: "0xr", deadline: 1, status: "claimed", placedTx: "0xt", placedBlock: 1,
  envelopeHash: null, reviewEnds: null, refund: null,
};
const build = (o: { operator: string; operators: TestAccount[]; relayer?: { evm: string }; treasury?: { evm: string } }) => {
  const logs: string[] = [];
  const warnings: string[] = [];
  const sign = reportSignerFor({
    chainId: CHAIN_ID, vaults: async () => [biz], order: async () => order, readOperator: async () => o.operator,
    operators: o.operators, relayer: o.relayer ?? acc.relayer, treasury: o.treasury ?? acc.treasury,
    log: (l) => logs.push(l), warn: (l) => warnings.push(l),
  });
  return { sign, logs, warnings };
};
const req = { vault: VAULT, orderId: "7", reportHash: REPORT_HASH };
const mixed = (a: string) => `0x${a.slice(2).split("").map((c, i) => (i % 2 ? c.toLowerCase() : c.toUpperCase())).join("")}`;

describe("reportSignerFor", () => {
  test("signs for a held operator", async () => {
    const { sign } = build({ operator: acc.operatorA.evm, operators: [acc.operatorA] });
    expect(await verifyReport(await sign(req), { account: acc.operatorA, orderId: "7" })).toBe("valid");
  });

  test.each(["relayer", "treasury"] as const)("a held %s account is never used, in any letter case", async (name) => {
    const held = acc[name];
    for (const operator of [held.evm, held.evm.toLowerCase(), mixed(held.evm)]) {
      const { sign } = build({ operator, operators: [acc.operatorA, held] });
      const err = await sign(req).then(() => null, (e: unknown) => e);
      expect(err).toBeInstanceOf(ReportSignRejected);
    }
  });

  test("the exclusion matches the relayer and treasury addresses in any letter case", async () => {
    const { sign } = build({
      operator: acc.relayer.evm, operators: [acc.relayer], relayer: { evm: mixed(acc.relayer.evm) }, treasury: { evm: acc.treasury.evm.toLowerCase() },
    });
    expect(await sign(req).then(() => null, (e: unknown) => e)).toBeInstanceOf(ReportSignRejected);
  });

  test("an operator that is not excluded still signs next to an excluded one", async () => {
    const { sign } = build({ operator: acc.operatorB.evm, operators: [acc.relayer, acc.operatorB, acc.treasury] });
    expect(await verifyReport(await sign(req), { account: acc.operatorB, orderId: "7" })).toBe("valid");
  });

  test("one startup warning gives only the number of excluded accounts", () => {
    const { warnings } = build({ operator: acc.operatorA.evm, operators: [acc.operatorA, acc.relayer, acc.treasury] });
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain("2");
    for (const a of [acc.relayer, acc.treasury, acc.operatorA]) {
      expect(warnings[0]).not.toContain(a.evm.slice(2, 14).toLowerCase());
      expect(warnings[0]).not.toContain(a.evm.slice(2, 14).toUpperCase());
    }
  });

  test("no warning when no operator is excluded", () => {
    expect(build({ operator: acc.operatorA.evm, operators: [acc.operatorA, acc.operatorB] }).warnings).toEqual([]);
  });
});

describe("server wiring", () => {
  test("server.ts builds the signer through reportSignerFor with the relayer and treasury, on the short-timeout client", () => {
    const src = readFileSync(new URL("../../src/server.ts", import.meta.url), "utf8");
    expect(src).toContain("reportSignerFor(");
    expect(src).not.toContain("createReportSigner(");
    const from = src.slice(src.indexOf("reportSignerFor("));
    const args = from.slice(0, from.indexOf("});"));
    expect(args).toMatch(/relayer[,\s]/);
    expect(args).toMatch(/treasury[,\s]/);
    expect(args).toContain("operators");
    expect(args).toContain("operatorClient");
    expect(src).toContain("retryCount: 0");
  });
});
