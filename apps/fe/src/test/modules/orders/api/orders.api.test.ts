import { generatePqcKeypair } from "@qorechain/sdk";
import { hexToQor } from "@qredit/qore/address";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const calls: string[] = [];
const readVault = vi.fn();
const readBalance = vi.fn();
const readAllowance = vi.fn();
const send = vi.fn();
const sendForReceipt = vi.fn();
const ensureWindowFor = vi.fn();
const signerFor = vi.fn();
const post = vi.fn();
const get = vi.fn();
const resolve = vi.fn();
const seal = vi.fn();

vi.mock("@/lib/chain", () => ({
  readVault: (...a: unknown[]) => readVault(...a),
  publicClient: {},
  restUrl: () => "http://app/api/chain/rest",
}));
vi.mock("@/lib/fusd", () => ({
  readFusdBalance: (...a: unknown[]) => readBalance(...a),
  readFusdAllowance: (...a: unknown[]) => readAllowance(...a),
}));
vi.mock("@/lib/env", () => ({ env: { chainId: "qorechain-diana", apiUrl: "http://api" } }));
vi.mock("@/lib/apiClient", async (orig) => ({
  ...(await orig<typeof import("@/lib/apiClient")>()),
  api: { post: (...a: unknown[]) => post(...a), get: (...a: unknown[]) => get(...a) },
}));
vi.mock("@/modules/wallet/signer", async (orig) => ({
  ...(await orig<typeof import("@/modules/wallet/signer")>()),
  evmSignerFor: (s: unknown) => signerFor(s),
  ensureWindowFor: (...a: unknown[]) => ensureWindowFor(...a),
}));
vi.mock("@qredit/qore/seal", async (orig) => ({
  ...(await orig<typeof import("@qredit/qore/seal")>()),
  createRecipientResolver: () => (a: string) => resolve(a),
  sealRequest: (...a: unknown[]) => seal(...a),
}));

import { encodeAbiParameters, encodeEventTopics, encodeFunctionData } from "viem";
import { ERC20_ABI, FUSD_ADDRESS, LOAN_VAULT_ABI, VAULT_EVENTS, envelopeHash } from "@qredit/qore";
import { ApiError } from "@/lib/apiClient";
import type { Business } from "@/lib/schemas";
import { NOT_SEALABLE_SENTENCE, fetchCard, placeOrder, readQuote, type PlaceOrderProgress } from "@/modules/orders/api/orders.api";
import type { TestSession } from "@/modules/wallet/session";
import { WINDOW_FAILED_SENTENCE } from "@/modules/wallet/act";
import { TxFailed, TxReverted } from "@/modules/wallet/signer";

const EVM = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" as const;
const VAULT = "0x1111111111111111111111111111111111111111" as const;
const SPENDER = "0x2222222222222222222222222222222222222222" as const;
// Requests are signed and checked before sealing, so the wallet holds a throwaway ML-DSA-87 key and the chain answers with its public half.
const buyerKey = generatePqcKeypair(new Uint8Array(32).fill(7));
const session = { kind: "test", address: "qor1x", evm: EVM, account: { evm: EVM, pqc: buyerKey } } as unknown as TestSession;
const keyReply = () =>
  new Response(JSON.stringify({ found: true, account: { public_key: Buffer.from(buyerKey.publicKey).toString("base64"), possession_proven: true } }));
const business = { slug: "counterparty-check", vault: VAULT, spender: SPENDER } as unknown as Business;
const PRICE = 250_000n;
const TEXT = "-----BEGIN QORESEAL-----sealed";
const HASH = envelopeHash(TEXT);

function placedLog(orderId: bigint) {
  const topics = encodeEventTopics({ abi: VAULT_EVENTS, eventName: "OrderPlaced", args: { orderId, buyer: EVM } });
  const data = encodeAbiParameters(
    [{ type: "uint256" }, { type: "uint256" }, { type: "bytes32" }, { type: "uint256" }],
    [0n, PRICE, HASH, 1_800_000_000n],
  );
  return { address: VAULT, data, topics };
}

afterEach(() => vi.unstubAllGlobals());

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  vi.stubGlobal("fetch", async (url: string) => {
    if (!url.endsWith(hexToQor(EVM.toLowerCase()))) throw new Error(`unexpected read ${url}`);
    return keyReply();
  });
  signerFor.mockReturnValue({ address: EVM, send, sendForReceipt });
  readVault.mockImplementation(async (_v: string, fn: string) => {
    if (fn === "servicePrice") return PRICE;
    if (fn === "orderTtl") return 3600n;
    throw new Error(`unexpected read ${fn}`);
  });
  readBalance.mockResolvedValue(10_000_000n);
  readAllowance.mockImplementation(async () => {
    calls.push("allowance");
    return 0n;
  });
  get.mockRejectedValue(new ApiError("notFound", 404));
  resolve.mockResolvedValue({ recipient: true });
  seal.mockReturnValue(TEXT);
  post.mockImplementation(async () => {
    calls.push("post");
    return { data: { hash: HASH } };
  });
  ensureWindowFor.mockImplementation(async () => {
    calls.push("window");
    return null;
  });
  send.mockImplementation(async () => {
    calls.push("approve");
    return "0xapprove";
  });
  sendForReceipt.mockImplementation(async () => {
    calls.push("buy");
    return { hash: "0xbuy", receipt: { logs: [placedLog(7n)] } };
  });
});

test("readQuote reads the price and the refund time from the vault", async () => {
  expect(await readQuote(VAULT, 0)).toEqual({ price: PRICE, ttlSeconds: 3600 });
  expect(readVault).toHaveBeenCalledWith(VAULT, "servicePrice", [0n]);
});

test("placeOrder seals, posts, opens the window, approves and buys, in that order, and decodes the order id", async () => {
  const seen: PlaceOrderProgress[] = [];
  const result = await placeOrder(session, business, 0, "0xabc", (p) => seen.push(p));
  expect(result).toEqual({ orderId: "7", buyTx: "0xbuy" });
  expect(calls).toEqual(["post", "window", "allowance", "approve", "buy"]);
  expect(seen).toEqual(["sealing", "posting", "window", "approving", "buying", "placed"]);
  expect(resolve).toHaveBeenCalledWith(SPENDER);
  expect(seal.mock.calls[0]![0]).toMatchObject({ body: { v: 1, serviceId: 0, input: "0xabc" }, vault: VAULT, chainId: "qorechain-diana" });
  expect(post).toHaveBeenCalledWith("/v1/envelopes", { kind: "request", body: TEXT });
  expect(ensureWindowFor).toHaveBeenCalledWith(session, [FUSD_ADDRESS, VAULT]);
  expect(send).toHaveBeenCalledWith(FUSD_ADDRESS, encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [VAULT, PRICE] }));
  expect(sendForReceipt).toHaveBeenCalledWith(VAULT, encodeFunctionData({ abi: LOAN_VAULT_ABI, functionName: "buy", args: [0n, HASH] }));
});

test("the approval is skipped when the allowance already covers the price", async () => {
  readAllowance.mockImplementation(async () => {
    calls.push("allowance");
    return PRICE;
  });
  const seen: PlaceOrderProgress[] = [];
  await placeOrder(session, business, 0, "0xabc", (p) => seen.push(p));
  expect(calls).toEqual(["post", "window", "allowance", "buy"]);
  expect(seen).not.toContain("approving");
});

test("a hash that differs from the local one aborts before anything is paid", async () => {
  post.mockResolvedValue({ data: { hash: `0x${"1".repeat(64)}` } });
  await expect(placeOrder(session, business, 0, "0xabc", () => {})).rejects.toBeInstanceOf(TxFailed);
  expect(ensureWindowFor).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  expect(sendForReceipt).not.toHaveBeenCalled();
});

test("a spender without an inbox key ends in a sentence and nothing is posted", async () => {
  resolve.mockResolvedValue(null);
  await expect(placeOrder(session, business, 0, "0xabc", () => {})).rejects.toMatchObject({ reason: NOT_SEALABLE_SENTENCE });
  expect(post).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  expect(sendForReceipt).not.toHaveBeenCalled();
});

test("a wallet that holds too little fUSD is refused before sealing", async () => {
  readBalance.mockResolvedValue(PRICE - 1n);
  await expect(placeOrder(session, business, 0, "0xabc", () => {})).rejects.toBeInstanceOf(TxReverted);
  expect(resolve).not.toHaveBeenCalled();
});

test("a failed post is a sentence that says nothing was paid", async () => {
  post.mockRejectedValue(new ApiError("server", 500));
  await expect(placeOrder(session, business, 0, "0xabc", () => {})).rejects.toMatchObject({
    name: "TxFailed",
    reason: expect.stringContaining("Nothing was paid"),
  });
  expect(send).not.toHaveBeenCalled();
  expect(sendForReceipt).not.toHaveBeenCalled();
});

test("a payment without an OrderPlaced event is reported with its hash", async () => {
  sendForReceipt.mockResolvedValue({ hash: "0xbuy", receipt: { logs: [] } });
  await expect(placeOrder(session, business, 0, "0xabc", () => {})).rejects.toMatchObject({ name: "TxFailed", hash: "0xbuy" });
});

test("a session without a test wallet cannot place an order", async () => {
  signerFor.mockReturnValue(null);
  await expect(placeOrder({ kind: "none" } as never, business, 0, "0xabc", () => {})).rejects.toBeInstanceOf(TxFailed);
});

test("fetchCard returns the stored card, null for an unknown address, and rethrows other failures", async () => {
  get.mockResolvedValueOnce({ data: { card: "{\"a\":1}" } });
  expect(await fetchCard("qor1x")).toBe("{\"a\":1}");
  expect(get).toHaveBeenCalledWith("/v1/cards/qor1x");
  get.mockRejectedValueOnce(new ApiError("notFound", 404));
  expect(await fetchCard("qor1x")).toBeNull();
  get.mockRejectedValueOnce(new ApiError("server", 500));
  await expect(fetchCard("qor1x")).rejects.toBeInstanceOf(ApiError);
});

const NOTHING_PAID = expect.stringContaining("Nothing was paid");

test.each([
  ["the price read", () => readVault.mockRejectedValue(new Error("rpc down"))],
  ["the balance read", () => readBalance.mockRejectedValue(new Error("rpc down"))],
  ["the recipient lookup", () => resolve.mockRejectedValue(new Error("rest down"))],
])("a failed %s before the payment is a sentence that says nothing was paid", async (_name, fail) => {
  fail();
  await expect(placeOrder(session, business, 0, "0xabc", () => {})).rejects.toMatchObject({ name: "TxFailed", hash: null, reason: NOTHING_PAID });
  expect(send).not.toHaveBeenCalled();
  expect(sendForReceipt).not.toHaveBeenCalled();
});

test("a failed window or allowance read says nothing was paid", async () => {
  readAllowance.mockRejectedValue(new Error("rpc down"));
  await expect(placeOrder(session, business, 0, "0xabc", () => {})).rejects.toMatchObject({ name: "TxFailed", reason: NOTHING_PAID });
  expect(send).not.toHaveBeenCalled();
  expect(sendForReceipt).not.toHaveBeenCalled();
});

test("a buy that reverts keeps its hash and stays a revert, so the order can be tried again", async () => {
  sendForReceipt.mockRejectedValue(new TxReverted("0xbuy", "The vault refused this order."));
  await expect(placeOrder(session, business, 0, "0xabc", () => {})).rejects.toMatchObject({ name: "TxReverted", hash: "0xbuy" });
});

test("the order id comes from the receipt of the buy, with no second receipt lookup", async () => {
  const result = await placeOrder(session, business, 0, "0xabc", () => {});
  expect(result.orderId).toBe("7");
  expect(sendForReceipt).toHaveBeenCalledTimes(1);
});

test("a window failure says nothing was paid with the shared sentence", async () => {
  ensureWindowFor.mockRejectedValue(new Error("rpc down"));
  await expect(placeOrder(session, business, 0, "0xabc", () => {})).rejects.toMatchObject({ name: "TxFailed", reason: WINDOW_FAILED_SENTENCE });
  expect(send).not.toHaveBeenCalled();
});
