// @vitest-environment node
// Real throwaway ML-DSA-87 keys, the real signing code, the real sealing and the real checkAuth. Only the chain,
// the backend and the wallet transactions are fakes. Every failure must stop before anything is posted or paid.
import { generatePqcKeypair } from "@qorechain/sdk";
import { open, envelopeFromText, recipientOf, sealKeysFromSeed } from "@qorechain/qoreseal";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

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
}));

import { encodeAbiParameters, encodeEventTopics, getAddress } from "viem";
import { envelopeHash, REQUEST_PURPOSE, requestSchema, VAULT_EVENTS } from "@qredit/qore";
import { hexToQor } from "@qredit/qore/address";
import { checkAuth, requestText } from "@qredit/qore/signed";
import { ApiError } from "@/lib/apiClient";
import type { Business } from "@/lib/schemas";
import { MAX_INPUT } from "@qredit/qore/seal-shared";
import { LOAD_LIMIT_MS } from "@/lib/limit";
import { KEY_READ_LIMIT_MS, KEY_UNREADABLE_SENTENCE, NOT_SIGNED_SENTENCE } from "@/modules/orders/api/signRequest";
import { NOT_PAID_SENTENCE, placeOrder, RECIPIENT_LIMIT_MS } from "@/modules/orders/api/orders.api";
import { NO_TEST_WALLET_SENTENCE } from "@/modules/wallet/act";
import type { WalletSession } from "@/modules/wallet/session";

const BUYER = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" as const;
const OTHER_ACCOUNT = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC" as const;
// Checksummed, so the letters are in mixed case.
const VAULT = getAddress("0xabcdef0123456789abcdef0123456789abcdef01");
const SPENDER = getAddress("0xbbccddee22222222222222222222222222aaff22");
const INPUT = "0x9999999999999999999999999999999999999999";
const PRICE = 250_000n;
const buyerKey = generatePqcKeypair(new Uint8Array(32).fill(7));
const otherKey = generatePqcKeypair(new Uint8Array(32).fill(8));
const spenderSeal = sealKeysFromSeed(new Uint8Array(32).fill(5));
const business = { slug: "counterparty-check", vault: VAULT, spender: SPENDER } as unknown as Business;
const testSession = (o: { evm?: string; key?: { secretKey: Uint8Array } } = {}) =>
  ({ kind: "test", address: "qor1x", evm: BUYER, account: { evm: o.evm ?? BUYER, pqc: o.key ?? buyerKey } }) as unknown as WalletSession;
const session = testSession();

// The chain: what GET /qorechain/pqc/v1/account/{qor1...} answers for each account.
type Reply = () => Promise<Response>;
let chain: Record<string, Reply>;
const reply = (body: unknown, status = 200): Reply => async () => new Response(JSON.stringify(body), { status });
const registered = (key: { publicKey: Uint8Array }, proven = true) =>
  reply({ found: true, account: { public_key: Buffer.from(key.publicKey).toString("base64"), possession_proven: proven } });
const fetchFake = vi.fn(async (url: string, init?: { signal?: AbortSignal }) => {
  void init;
  calls.push("check");
  const answer = chain[url.split("/").pop()!];
  if (!answer) throw new Error(`unexpected read ${url}`);
  return answer();
});

const lastPosted = (): string => (post.mock.calls.at(-1)![1] as { body: string }).body;
const sealedRequest = (text: string): unknown =>
  JSON.parse(
    new TextDecoder().decode(
      open({ chainId: "qorechain-diana", purpose: REQUEST_PURPOSE, envelope: envelopeFromText(text), keys: spenderSeal, aad: new TextEncoder().encode(VAULT.toLowerCase()) }),
    ),
  );

const spies: { mockRestore(): void; mock: { calls: unknown[] } }[] = [];
beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  chain = { [hexToQor(BUYER.toLowerCase())]: registered(buyerKey) };
  vi.stubGlobal("fetch", fetchFake);
  spies.push(vi.spyOn(console, "log"), vi.spyOn(console, "warn"), vi.spyOn(console, "error"), vi.spyOn(console, "info"));
  signerFor.mockReset();
  signerFor.mockReturnValue({ address: BUYER, send, sendForReceipt });
  readVault.mockImplementation(async (_v: string, fn: string) => (fn === "servicePrice" ? PRICE : 3600n));
  readBalance.mockResolvedValue(10_000_000n);
  readAllowance.mockImplementation(async () => {
    calls.push("allowance");
    return 0n;
  });
  get.mockRejectedValue(new ApiError("notFound", 404));
  resolve.mockResolvedValue(recipientOf(spenderSeal));
  post.mockImplementation(async (_p: string, body: { body: string }) => {
    calls.push("post");
    return { data: { hash: envelopeHash(body.body) } };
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
    const topics = encodeEventTopics({ abi: VAULT_EVENTS, eventName: "OrderPlaced", args: { orderId: 7n, buyer: BUYER } });
    const data = encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "bytes32" }, { type: "uint256" }], [0n, PRICE, `0x${"11".repeat(32)}`, 1n]);
    return { hash: "0xbuy", receipt: { logs: [{ address: VAULT, data, topics }] } };
  });
});
afterEach(() => {
  vi.doUnmock("@qredit/qore/signed");
  // A test may replace the sealing code; put the fake recipient lookup back for the next one.
  vi.doMock("@qredit/qore/seal", async (orig) => ({
    ...(await orig<typeof import("@qredit/qore/seal")>()),
    createRecipientResolver: () => (a: string) => resolve(a),
  }));
  vi.useRealTimers();
  vi.unstubAllGlobals();
  spies.splice(0).forEach((s) => s.mockRestore());
});

/** Only the timeouts are faked, so the signing code still loads; waits until the key read has started. */
async function startWithFakeTimeouts(): Promise<{ result: Promise<unknown> }> {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const result = place().then(() => "paid", (e: unknown) => e);
  for (let i = 0; i < 1000 && fetchFake.mock.calls.length === 0; i++) await new Promise((r) => setImmediate(r));
  expect(fetchFake).toHaveBeenCalledTimes(1);
  return { result };
}
const place = (s: WalletSession = session) => placeOrder(s, business, 0, INPUT, () => {});
const nothingSentOrPaid = () => {
  expect(post).not.toHaveBeenCalled();
  expect(ensureWindowFor).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  expect(sendForReceipt).not.toHaveBeenCalled();
};

describe("a signed order", () => {
  test("checks the signature, then posts, opens the window, approves and buys", async () => {
    await place();
    expect(calls).toEqual(["check", "post", "window", "allowance", "approve", "buy"]);
    expect(sendForReceipt).toHaveBeenCalledTimes(1);
  });

  test("seals { v, serviceId, input, auth } that the agent's request schema accepts and that verifies for the account that buys", async () => {
    await place();
    const body = requestSchema.parse(sealedRequest(lastPosted()));
    expect(body).toMatchObject({ v: 1, serviceId: 0, input: INPUT, auth: { scheme: "ml-dsa-87", signer: BUYER.toLowerCase() } });
    const buyer = (signerFor.mock.results[0]!.value as { address: string }).address;
    const verify = (o: { buyer?: string; vault?: string; serviceId?: number; input?: string; chainId?: string }) =>
      checkAuth({
        chainId: o.chainId ?? "qorechain-diana",
        text: requestText({ buyer: o.buyer ?? buyer, vault: o.vault ?? VAULT, serviceId: o.serviceId ?? body.serviceId, input: o.input ?? body.input }),
        signer: buyer,
        auth: body.auth,
        readKey: async () => buyerKey.publicKey,
      });
    expect(await verify({})).toBe("valid");
    expect(await verify({ buyer: OTHER_ACCOUNT })).toBe("invalid");
    expect(await verify({ vault: SPENDER })).toBe("invalid");
    expect(await verify({ serviceId: 1 })).toBe("invalid");
    expect(await verify({ input: `${INPUT}0` })).toBe("invalid");
    expect(await verify({ chainId: "other-chain" })).toBe("invalid");
  });

  test("the posted text holds neither the signature nor the input in plain form", async () => {
    await place();
    const body = requestSchema.parse(sealedRequest(lastPosted()));
    expect(lastPosted()).not.toContain(body.auth!.signature);
    expect(lastPosted()).not.toContain(INPUT);
    expect(JSON.stringify(post.mock.calls)).not.toContain(body.auth!.signature);
  });

  test("a QoreX session with the test wallet unlocked signs with the test wallet, never with QoreX", async () => {
    const qorex = { kind: "qorex", address: "qor1q", evm: OTHER_ACCOUNT, testWallet: session } as unknown as WalletSession;
    await place(qorex);
    expect(requestSchema.parse(sealedRequest(lastPosted())).auth!.signer).toBe(BUYER.toLowerCase());
    expect(calls).toEqual(["check", "post", "window", "allowance", "approve", "buy"]);
  });
});

test("the signing code loads when an order is placed, not when the order code is imported", async () => {
  let loaded = 0;
  vi.resetModules();
  vi.doMock("@qredit/qore/signed", async () => {
    loaded++;
    return await vi.importActual<typeof import("@qredit/qore/signed")>("@qredit/qore/signed");
  });
  const fresh = await import("@/modules/orders/api/orders.api");
  expect(loaded).toBe(0);
  await fresh.placeOrder(session, business, 0, INPUT, () => {});
  expect(loaded).toBe(1);
});

describe("a request that cannot be signed and checked stops before anything is sent", () => {
  const SIGN = { name: "TxFailed", hash: null, reason: NOT_SIGNED_SENTENCE };
  const CHAIN = { name: "TxFailed", hash: null, reason: KEY_UNREADABLE_SENTENCE };
  const OTHER = { name: "TxFailed", hash: null, reason: NOT_PAID_SENTENCE };
  const qor = hexToQor(BUYER.toLowerCase());

  test.each([
    ["no key registered", () => (chain[qor] = reply({ found: false, account: null })), SIGN],
    ["a key without proof of possession", () => (chain[qor] = registered(buyerKey, false)), SIGN],
    ["another key registered for the account", () => (chain[qor] = registered(otherKey)), SIGN],
    ["a key of the wrong length", () => (chain[qor] = reply({ found: true, account: { public_key: "AAAA", possession_proven: true } })), SIGN],
    ["an HTTP failure of the key read", () => (chain[qor] = reply({}, 500)), CHAIN],
    ["a reply that cannot be read", () => (chain[qor] = reply({ nonsense: true })), CHAIN],
    ["a reply that is not JSON", () => (chain[qor] = async () => new Response("<html>", { status: 200 })), CHAIN],
    ["a network failure of the key read", () => (chain[qor] = async () => Promise.reject(new TypeError("fetch failed"))), CHAIN],
  ])("%s", async (_name, arrange, expected) => {
    arrange();
    await expect(place()).rejects.toMatchObject(expected);
    nothingSentOrPaid();
  });

  test("a signing error says nothing was paid (a key of the wrong shape)", async () => {
    await expect(place(testSession({ key: { secretKey: new Uint8Array(3) } }))).rejects.toMatchObject(OTHER);
    nothingSentOrPaid();
  });

  test("a wallet without an ML-DSA key says nothing was paid", async () => {
    const noKey = { kind: "test", address: "qor1x", evm: BUYER, account: { evm: BUYER } } as unknown as WalletSession;
    await expect(place(noKey)).rejects.toMatchObject(OTHER);
    nothingSentOrPaid();
  });

  test("a signing code that fails to load says nothing was paid", async () => {
    vi.resetModules(); // the code of an earlier order is cached, so load the order code again
    vi.doMock("@qredit/qore/signed", () => {
      throw new Error("chunk failed to load");
    });
    const fresh = await import("@/modules/orders/api/orders.api");
    await expect(fresh.placeOrder(session, business, 0, INPUT, () => {})).rejects.toMatchObject(OTHER);
    nothingSentOrPaid();
    expect(fetchFake).not.toHaveBeenCalled();
  });

  test("a wallet whose account is not the one that buys is refused before the chain is read", async () => {
    await expect(place(testSession({ evm: OTHER_ACCOUNT }))).rejects.toMatchObject(SIGN);
    nothingSentOrPaid();
    expect(fetchFake).not.toHaveBeenCalled();
  });

  test("the match of the account ignores letter case", async () => {
    await place(testSession({ evm: BUYER.toLowerCase() }));
    expect(sendForReceipt).toHaveBeenCalledTimes(1);
  });

  test("a QoreX session without a test wallet keeps the wallet sentence and reads nothing", async () => {
    signerFor.mockReturnValue(null);
    const qorex = { kind: "qorex", address: "qor1q", evm: OTHER_ACCOUNT, testWallet: null } as unknown as WalletSession;
    await expect(place(qorex)).rejects.toMatchObject({ name: "TxFailed", reason: NO_TEST_WALLET_SENTENCE });
    nothingSentOrPaid();
    expect(fetchFake).not.toHaveBeenCalled();
  });

  test("an account that is replaced after signing stops the order before the window", async () => {
    signerFor.mockReset();
    signerFor.mockReturnValueOnce({ address: BUYER, send, sendForReceipt }).mockReturnValue({ address: OTHER_ACCOUNT, send, sendForReceipt });
    await expect(place()).rejects.toMatchObject(OTHER);
    nothingSentOrPaid();
  });

  test("an account that changes inside the lock stops the order before the approval and the buy", async () => {
    signerFor.mockReset();
    signerFor.mockReturnValueOnce({ address: BUYER, send, sendForReceipt }).mockReturnValueOnce({ address: BUYER, send, sendForReceipt });
    signerFor.mockReturnValue({ address: OTHER_ACCOUNT, send, sendForReceipt });
    await expect(place()).rejects.toMatchObject(OTHER);
    expect(send).not.toHaveBeenCalled();
    expect(sendForReceipt).not.toHaveBeenCalled();
  });

  describe("a key read that hangs", () => {
    test("has a limit that a buyer can wait for", () => {
      expect(KEY_READ_LIMIT_MS).toBeLessThanOrEqual(15_000);
    });

    test("is ended by the limit even when the network ignores the abort", async () => {
      chain[qor] = () => new Promise<Response>(() => {});
      const { result } = await startWithFakeTimeouts();
      await vi.advanceTimersByTimeAsync(KEY_READ_LIMIT_MS + 1);
      expect(await result).toMatchObject(CHAIN);
      nothingSentOrPaid();
    });

    test("is ended by the abort of the key reader when the network honours it", async () => {
      fetchFake.mockImplementationOnce(
        (_url: string, init?: { signal?: AbortSignal }) =>
          new Promise<Response>((_, fail) => init?.signal?.addEventListener("abort", () => fail(new DOMException("aborted", "AbortError")))),
      );
      const { result } = await startWithFakeTimeouts();
      await vi.advanceTimersByTimeAsync(9_000);
      expect(await result).toMatchObject(CHAIN);
      nothingSentOrPaid();
    });
  });

  test("a failed attempt can be repeated: it signs and checks again, then pays exactly once", async () => {
    chain[qor] = reply({ found: false, account: null });
    await expect(place()).rejects.toMatchObject(SIGN);
    expect(fetchFake).toHaveBeenCalledTimes(1);
    chain[qor] = registered(buyerKey);
    await place();
    expect(fetchFake).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenCalledTimes(1);
    expect(sendForReceipt).toHaveBeenCalledTimes(1);
  });
});

// Loading the signing and sealing code, and looking up the recipient, may never end. Each ends the order, before anything is sent.
describe("code that never loads", () => {
  const HANG_SIGNED = () => vi.doMock("@qredit/qore/signed", () => new Promise(() => {}));
  const HANG_SEAL = () => vi.doMock("@qredit/qore/seal", () => new Promise(() => {}));
  const untilCalled = async (fn: { mock: { calls: unknown[] } }) => {
    for (let i = 0; i < 1000 && fn.mock.calls.length === 0; i++) await new Promise((r) => setImmediate(r));
  };

  async function freshOrder(): Promise<(s?: WalletSession) => Promise<unknown>> {
    vi.resetModules();
    const fresh = await import("@/modules/orders/api/orders.api");
    return (s = session) => fresh.placeOrder(s, business, 0, INPUT, () => {});
  }

  test("a signing code that never loads ends the order after the load limit", async () => {
    HANG_SIGNED();
    const placeFresh = await freshOrder();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const result = placeFresh().then(() => "paid", (e: unknown) => e);
    await untilCalled(resolve); // the recipient is looked up first, then the signing code is requested
    await vi.advanceTimersByTimeAsync(LOAD_LIMIT_MS + 1);
    expect(await result).toMatchObject({ name: "TxFailed", hash: null, reason: NOT_PAID_SENTENCE });
    nothingSentOrPaid();
    expect(fetchFake).not.toHaveBeenCalled();
  });

  test("a sealing code that never loads ends the order after the load limit", async () => {
    HANG_SEAL();
    const placeFresh = await freshOrder();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const result = placeFresh().then(() => "paid", (e: unknown) => e);
    await untilCalled(readBalance);
    for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
    await vi.advanceTimersByTimeAsync(LOAD_LIMIT_MS + 1);
    expect(await result).toMatchObject({ name: "TxFailed", hash: null, reason: NOT_PAID_SENTENCE });
    nothingSentOrPaid();
    expect(resolve).not.toHaveBeenCalled();
  });

  test.each([
    ["signing", "@qredit/qore/signed"],
    ["sealing", "@qredit/qore/seal"],
  ])("a late %s load does not continue the stopped order, and a new attempt places exactly one order", async (_n, specifier) => {
    let release!: (m: unknown) => void;
    const late = new Promise((r) => (release = r));
    const actual = await vi.importActual<Record<string, unknown>>(specifier);
    vi.resetModules();
    const factory = vi.fn(() => late);
    vi.doMock(specifier, factory);
    const fresh = await import("@/modules/orders/api/orders.api");
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const first = fresh.placeOrder(session, business, 0, INPUT, () => {}).then(() => "paid", (e: unknown) => e);
    await untilCalled(factory);
    await vi.advanceTimersByTimeAsync(LOAD_LIMIT_MS + 1);
    expect(await first).toMatchObject({ reason: NOT_PAID_SENTENCE });
    vi.useRealTimers();
    // The load ends after the order was stopped (the sealing code with the same fake recipient lookup as the other tests).
    release(specifier.endsWith("/seal") ? { ...actual, createRecipientResolver: () => (a: string) => resolve(a) } : actual);
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    nothingSentOrPaid();
    expect((await fresh.placeOrder(session, business, 0, INPUT, () => {}))).toEqual({ orderId: "7", buyTx: "0xbuy" });
    expect(post).toHaveBeenCalledTimes(1);
    expect(sendForReceipt).toHaveBeenCalledTimes(1);
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  test("a late failure of the load is harmless", async () => {
    let fail!: (e: Error) => void;
    const late = new Promise((_, f) => (fail = f));
    vi.resetModules();
    const factory = vi.fn(() => late);
    vi.doMock("@qredit/qore/signed", factory);
    const fresh = await import("@/modules/orders/api/orders.api");
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const first = fresh.placeOrder(session, business, 0, INPUT, () => {}).then(() => "paid", (e: unknown) => e);
    await untilCalled(factory);
    await vi.advanceTimersByTimeAsync(LOAD_LIMIT_MS + 1);
    expect(await first).toMatchObject({ reason: NOT_PAID_SENTENCE });
    vi.useRealTimers();
    fail(new Error("offline"));
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
    nothingSentOrPaid();
  });

  test("a recipient lookup that never ends stops the order before anything is signed or sent", async () => {
    resolve.mockReturnValue(new Promise(() => {}));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const result = place().then(() => "paid", (e: unknown) => e);
    await untilCalled(resolve);
    await vi.advanceTimersByTimeAsync(RECIPIENT_LIMIT_MS + 1);
    expect(await result).toMatchObject({ name: "TxFailed", hash: null, reason: NOT_PAID_SENTENCE });
    nothingSentOrPaid();
    expect(fetchFake).not.toHaveBeenCalled();
  });
});

// What is signed is exactly what is sealed: the same service and the same input, character for character.
describe("the signed values are the sealed values", () => {
  const SERVICE = 3;
  // Outer spaces, mixed case, a decomposed accent (e and a combining acute) and an emoji: trimming, lower-casing or normalising would change it.
  const ODD = "  MiXed Caseé \u{1F600} 0xAbC  ";
  const placeAs = (input: string, serviceId = SERVICE) => placeOrder(session, business, serviceId, input, () => {});

  test.each([
    ["an input with outer spaces, mixed case, a decomposed accent and an emoji", ODD],
    ["an input of exactly the longest length", "x".repeat(MAX_INPUT)],
    ["an input of the longest length made of two-unit characters", "\u{1F600}".repeat(MAX_INPUT / 2)],
  ])("%s", async (_name, input) => {
    expect(input.length).toBe(input === ODD ? ODD.length : MAX_INPUT);
    await placeAs(input);
    const body = requestSchema.parse(sealedRequest(lastPosted()));
    expect(body.serviceId).toBe(SERVICE);
    expect(body.input).toBe(input);
    // The account and the vault are the ones the order uses, in their own letter case.
    const buyer = (signerFor.mock.results[0]!.value as { address: string }).address;
    expect(buyer).toBe(BUYER);
    expect(business.vault).toBe(VAULT);
    const verify = (o: { serviceId?: number; input?: string }) =>
      checkAuth({
        chainId: "qorechain-diana",
        text: requestText({ buyer, vault: business.vault, serviceId: o.serviceId ?? body.serviceId, input: o.input ?? body.input }),
        signer: buyer,
        auth: body.auth,
        readKey: async () => buyerKey.publicKey,
      });
    expect(await verify({})).toBe("valid");
    expect(await verify({ serviceId: 0 })).toBe("invalid");
    expect(await verify({ input: input.trim() === input ? `${input} ` : input.trim() })).toBe("invalid");
    const recased = input.toLowerCase() === input ? input.toUpperCase() : input.toLowerCase();
    if (recased !== input) expect(await verify({ input: recased })).toBe("invalid");
    // The same service is paid for.
    expect(sendForReceipt.mock.calls[0]![1]).toContain("0000000000000000000000000000000000000000000000000000000000000003");
  });
});

describe("sealing", () => {
  test("a sealing error says nothing was paid and nothing is posted", async () => {
    resolve.mockResolvedValue({ mlkemPublicKey: new Uint8Array(3) }); // a recipient the sealing code cannot use
    await expect(place()).rejects.toMatchObject({ name: "TxFailed", hash: null, reason: NOT_PAID_SENTENCE });
    nothingSentOrPaid();
  });
});

// A secret key must reach no error (with its cause), no log, no request to the chain and no posted text, on any path.
describe("nothing secret leaves the wallet", () => {
  const secretKey = buyerKey.secretKey;
  const b64 = Buffer.from(secretKey).toString("base64");
  const hex = Buffer.from(secretKey).toString("hex");
  // Several parts of the key, not only its start: the first, a middle and the last 32 characters in each encoding.
  const parts = [b64, hex].flatMap((t) => [t.slice(0, 32), t.slice(Math.floor(t.length / 2), Math.floor(t.length / 2) + 32), t.slice(-32)]);
  const everything = (e: unknown): string => {
    const seen: string[] = [];
    for (let c: unknown = e, i = 0; c !== undefined && c !== null && i < 10; i++, c = (c as { cause?: unknown }).cause) {
      const o = c as { message?: string; name?: string; stack?: string; reason?: string };
      seen.push(String(c), o.message ?? "", o.name ?? "", o.stack ?? "", o.reason ?? "", JSON.stringify(c, Object.getOwnPropertyNames(Object(c))));
    }
    return seen.join("\n");
  };
  const assertNoSecret = (e: unknown) => {
    const shown = [everything(e), ...spies.flatMap((x) => x.mock.calls.map((c) => JSON.stringify(c))), JSON.stringify(fetchFake.mock.calls), JSON.stringify(post.mock.calls)].join("\n");
    for (const part of parts) expect(shown).not.toContain(part);
  };
  const qor = hexToQor(BUYER.toLowerCase());

  const scenarios: [string, () => Promise<unknown>][] = [
    [
      "a signing error that holds the key in its message and its cause",
      async () => {
        vi.resetModules();
        vi.doMock("@qredit/qore/signed", async () => ({
          ...(await vi.importActual<typeof import("@qredit/qore/signed")>("@qredit/qore/signed")),
          signText: () => {
            throw new Error(`bad key ${b64}`, { cause: new Error(`inner ${hex}`) });
          },
        }));
        const fresh = await import("@/modules/orders/api/orders.api");
        return fresh.placeOrder(session, business, 0, INPUT, () => {}).catch((e: unknown) => e);
      },
    ],
    [
      "a signature that does not pass the check",
      async () => {
        chain[qor] = registered(otherKey);
        return place().catch((e: unknown) => e);
      },
    ],
    [
      "a failed key read",
      async () => {
        chain[qor] = reply({}, 500);
        return place().catch((e: unknown) => e);
      },
    ],
    [
      "a key read that never ends",
      async () => {
        chain[qor] = () => new Promise<Response>(() => {});
        const { result } = await startWithFakeTimeouts();
        await vi.advanceTimersByTimeAsync(KEY_READ_LIMIT_MS + 1);
        return result;
      },
    ],
    [
      "a signing code that fails to load and names the key",
      async () => {
        vi.resetModules();
        vi.doMock("@qredit/qore/signed", () => {
          throw new Error(`chunk ${b64}`, { cause: hex });
        });
        const fresh = await import("@/modules/orders/api/orders.api");
        return fresh.placeOrder(session, business, 0, INPUT, () => {}).catch((e: unknown) => e);
      },
    ],
    [
      "a signing code that never loads",
      async () => {
        vi.resetModules();
        const factory = vi.fn(() => new Promise(() => {}));
        vi.doMock("@qredit/qore/signed", factory);
        const fresh = await import("@/modules/orders/api/orders.api");
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const result = fresh.placeOrder(session, business, 0, INPUT, () => {}).then(() => "paid", (e: unknown) => e);
        for (let i = 0; i < 1000 && factory.mock.calls.length === 0; i++) await new Promise((r) => setImmediate(r));
        await vi.advanceTimersByTimeAsync(LOAD_LIMIT_MS + 1);
        return result;
      },
    ],
  ];

  test.each(scenarios)("%s", async (_name, run) => {
    const e = await run();
    expect(e).toMatchObject({ name: "TxFailed" });
    assertNoSecret(e);
    nothingSentOrPaid();
  });

  test("a successful order posts neither the key nor the signature", async () => {
    await place();
    assertNoSecret(undefined);
    const body = requestSchema.parse(sealedRequest(lastPosted()));
    expect(lastPosted()).not.toContain(body.auth!.signature);
  });

  test("the check itself finds a key in an error, its cause and the logs (a guard against a test that cannot fail)", () => {
    expect(() => assertNoSecret(new Error("x", { cause: new Error(`a ${b64}`) }))).toThrow();
    expect(() => assertNoSecret(Object.assign(new Error("x"), { reason: hex }))).toThrow();
    console.log(hex);
    expect(() => assertNoSecret(undefined)).toThrow();
  });
});
