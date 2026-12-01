import { describe, expect, test } from "bun:test";
import { generateSealKeys, recipientOf } from "@qorechain/qoreseal";
import { generateMnemonic, generatePqcKeypair } from "@qorechain/sdk";
import { checkAuth, envelopeHash, hexToQor, requestText } from "@qredit/qore";
import { privateKeyToAccount } from "viem/accounts";
import { openRequest } from "../src/agent/seal.ts";
import { memoryKeystore } from "../src/keystore.ts";
import { loadAccount } from "../src/setup/accounts.ts";
import { DEMO_BUYER, parseDemoOrderArgs, placeOrder, type DemoOrderSteps } from "../src/setup/demo-buyer.ts";

const chainId = "qorechain-diana";
const vault = "0x37BBb37dD96a973A22cA64bc809A8bC4d54B03D4";
const spender = "0x" + "bb".repeat(20);
const input = "0x487f449c21a48eaf9d2eb3804f511dfb7715eea9";
const agent = generateSealKeys();
const otherPq = generatePqcKeypair(new Uint8Array(32).fill(9));
// A throwaway account, derived exactly as the owner CLI derives the demo buyer.
const buyer = await loadAccount(memoryKeystore({ [DEMO_BUYER]: { mnemonic: generateMnemonic(256) } }), DEMO_BUYER);

function setup(over: Partial<DemoOrderSteps> = {}) {
  const calls: string[] = [];
  const logs: string[] = [];
  const keyReads: string[] = [];
  const posted: string[] = [];
  const steps: DemoOrderSteps = {
    chainId,
    readKey: async (a) => { calls.push("readKey"); keyReads.push(a); return buyer.pqc.publicKey; },
    price: async () => { calls.push("price"); return 200_000n; },
    recipient: async () => { calls.push("recipient"); return recipientOf(agent); },
    post: async (text) => { calls.push("post"); posted.push(text); return envelopeHash(text); },
    pay: async (p) => { calls.push(`pay ${p.serviceId} ${p.price} ${p.hash}`); return { orderId: "7" }; },
    ...over,
  };
  const place = (o: { unsigned?: boolean; serviceId?: number } = {}) => placeOrder(buyer, { vault, spender, input, ...o }, steps, (l) => logs.push(l));
  const opened = () => openRequest({ text: posted[0]!, requestRef: envelopeHash(posted[0]!), vault, keys: agent, chainId });
  return { calls, logs, keyReads, posted, place, opened };
}

describe("a demo order", () => {
  test("is signed by default with the buyer's own key, and checked with its on-chain key before anything is posted or paid", async () => {
    const t = setup();
    expect(await t.place({ serviceId: 2 })).toEqual({ orderId: "7" });
    expect(t.calls).toEqual(["readKey", "price", "recipient", "post", `pay 2 200000 ${envelopeHash(t.posted[0]!)}`]);
    expect(t.keyReads).toEqual([buyer.evm.toLowerCase()]);
    const { auth, ...rest } = t.opened();
    expect(rest).toEqual({ v: 1, serviceId: 2, input });
    const text = requestText({ buyer: buyer.evm, vault, serviceId: 2, input });
    expect(await checkAuth({ chainId, text, signer: buyer.evm, auth, readKey: async () => buyer.pqc.publicKey })).toBe("valid");
    expect(t.logs).toEqual(["request: signed, and checked with the buyer's on-chain ML-DSA-87 key"]);
  });
  test("with --unsigned it has no auth, reads no key and says so", async () => {
    const t = setup();
    expect(await t.place({ unsigned: true })).toEqual({ orderId: "7" });
    expect(t.opened()).toEqual({ v: 1, serviceId: 0, input });
    expect(t.calls[0]).toBe("price");
    expect(t.keyReads).toEqual([]);
    expect(t.logs).toEqual(["request: unsigned (--unsigned)"]);
  });
  for (const [name, readKey, message] of [
    ["the buyer has no proven key", async () => null, /nothing was sent or paid/],
    ["another key is registered", async () => otherPq.publicKey, /nothing was sent or paid/],
    ["the key cannot be read", async () => { throw new Error("down"); }, /could not be read; nothing was sent or paid/],
  ] as const) {
    test(`stops before posting or paying when ${name}`, async () => {
      const t = setup({ readKey });
      await expect(t.place()).rejects.toThrow(message);
      expect(t.calls).toEqual([]);
      expect(t.logs).toEqual([]);
    });
  }
  test("does not pay when the posted hash differs or the business has no seal key", async () => {
    const wrong = setup({ post: async () => "0x" + "00".repeat(32) });
    await expect(wrong.place()).rejects.toThrow(/hash differs/);
    const none = setup({ recipient: async () => null });
    await expect(none.place()).rejects.toThrow(/no ML-KEM key/);
    for (const t of [wrong, none]) expect(t.calls.some((c) => c.startsWith("pay"))).toBe(false);
  });
  test("the account that pays is the one whose ML-DSA key init registers", () => {
    // init registers `buyer.pqc` on `buyer.cosmos`; the order is sent with `buyer.privateKey` and signed as `buyer.evm`.
    expect(privateKeyToAccount(buyer.privateKey as `0x${string}`).address.toLowerCase()).toBe(buyer.evm.toLowerCase());
    expect(hexToQor(buyer.evm.toLowerCase())).toBe(buyer.cosmos);
    expect(buyer.pqc.publicKey).toHaveLength(2592);
  });
});

describe("demo-order arguments", () => {
  test("--unsigned may stand anywhere; by default the request is signed", () => {
    expect(parseDemoOrderArgs(["a", "x"])).toEqual({ slug: "a", input: "x", unsigned: false });
    for (const args of [["a", "x", "--unsigned"], ["--unsigned", "a", "x"]]) expect(parseDemoOrderArgs(args)).toEqual({ slug: "a", input: "x", unsigned: true });
  });
  test("a missing or extra argument and an unknown option are refused", () => {
    for (const args of [[], ["a"], ["a", ""], ["a", "x", "y"], ["a", "x", "--unsiged"]]) expect(() => parseDemoOrderArgs(args)).toThrow(/usage: demo-order/);
  });
});
