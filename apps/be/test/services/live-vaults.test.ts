import { describe, expect, test } from "bun:test";
import { v2Spenders, windowItems } from "../../src/services/live-vaults.ts";

const biz = (vault: string, version: 1 | 2, operator = "0xOP", spender = "0xSP", retired = false) => ({
  slug: "s", vault, name: "n", tagline: "t", services: [], operator, spender, startBlock: 1, version, ended: null, retired,
});
const list = [biz("0xV1", 1), biz("0xV2", 2), biz("0xOther", 2, "0xELSE"), biz("0xOld", 2, "0xOP", "0xSP", true)];

describe("live vaults", () => {
  test("window targets list only v2 vaults of the operator", () => {
    const accounts = [{ evm: "0xop" }, { evm: "0xnobody" }];
    const items = windowItems(accounts, list);
    expect(items).toEqual([{ account: accounts[0], targets: ["0xV2"] }]);
  });

  test("the relayer allow-list holds v2 vaults only", () => {
    expect([...v2Spenders(list).keys()]).toEqual(["0xv2", "0xother"]);
  });
});
