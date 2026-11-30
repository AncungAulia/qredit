import { describe, expect, test } from "bun:test";
import { pqKeyFromSeed } from "@qorechain/qoresign";
import { createKeyReader, checkAuth, reportDigest, reportText, requestText, signText, type MessageAuth } from "../src/signed.ts";
import { requestSchema } from "../src/seal.ts";
import { hexToQor } from "../src/address.ts";

const chainId = "qorechain-diana";
const vault = "0x37bbb37dd96a973a22ca64bc809a8bc4d54b03d4";
const buyer = "0x1111111111111111111111111111111111111111";
const other = "0x2222222222222222222222222222222222222222";
const reportHash = `0x${"ab".repeat(32)}` as const;
// Throwaway keys from fixed seeds.
const buyerKey = pqKeyFromSeed(new Uint8Array(32).fill(1));
const otherKey = pqKeyFromSeed(new Uint8Array(32).fill(2));
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const sign = (text: string, key = buyerKey, signer = buyer, chain = chainId) => signText({ chainId: chain, secretKey: key.secretKey, signer, text });
const check = (text: string, auth: unknown, key: Uint8Array | null = buyerKey.publicKey, signer = buyer, chain = chainId) =>
  checkAuth({ chainId: chain, text, signer, auth, readKey: async () => key });

describe("message texts", () => {
  // Expected hashes were computed with `cast keccak` over these hand-written canonical strings, not with the code under test:
  //   {"buyer":"0x1111...","input":"Review this contract","serviceId":1,"vault":"0x37bb..."}
  //   {"orderId":"7","reportHash":"0xabab...","vault":"0x37bb..."}
  test("request text is fixed", () => {
    expect(requestText({ buyer, vault, serviceId: 1, input: "Review this contract" })).toBe(
      "qredit-request-v1:0x8cd67622d3f7e8d47ed2f03aae667287062d2fe3b4d668c4fc836fc5eb4b704c",
    );
  });
  test("report text is fixed", () => {
    expect(reportText({ vault, orderId: "7", reportHash })).toBe("qredit-report-v1:0x01bed59903ffadc1c78aff498f0bea1dcb8f85a6bb55287aa270bbb746cd61b2");
  });
  test("addresses are lowercased in both texts", () => {
    const up = (a: string) => "0x" + a.slice(2).toUpperCase();
    expect(requestText({ buyer: up(buyer), vault: up(vault), serviceId: 1, input: "Review this contract" })).toBe(requestText({ buyer, vault, serviceId: 1, input: "Review this contract" }));
    expect(reportText({ vault: up(vault), orderId: "7", reportHash })).toBe(reportText({ vault, orderId: "7", reportHash }));
  });
  // cast keccak '{"a":{"b":[1,{"c":2,"d":3}],"z":"x"},"title":"t"}'
  const expected = "0xda9fd35dd01aff75f0813dd839af5e3ac70349951ebed22b5078aad6f809dd45";
  test("digest ignores key order at every level and leaves out auth", () => {
    const a = { title: "t", a: { z: "x", b: [1, { d: 3, c: 2 }] } };
    const b = { a: { b: [1, { c: 2, d: 3 }], z: "x" }, title: "t", auth: { scheme: "ml-dsa-87", signer: buyer, signature: "AAAA" } };
    expect(reportDigest(a)).toBe(expected);
    expect(reportDigest(b)).toBe(expected);
  });
  test("digest drops undefined fields, turns dates into strings, and refuses what JSON cannot hold", () => {
    expect(reportDigest({ x: 1, y: undefined })).toBe(reportDigest({ x: 1 }));
    expect(reportDigest({ at: new Date(0) })).toBe(reportDigest({ at: "1970-01-01T00:00:00.000Z" }));
    expect(() => reportDigest({ n: 1n })).toThrow(/JSON/);
  });
  test("each field changes the text", () => {
    const base = { buyer, vault, serviceId: 1, input: "x" };
    const t = requestText(base);
    expect(requestText({ ...base, buyer: other })).not.toBe(t);
    expect(requestText({ ...base, vault: other })).not.toBe(t);
    expect(requestText({ ...base, serviceId: 2 })).not.toBe(t);
    expect(requestText({ ...base, input: "y" })).not.toBe(t);
    const r = { vault, orderId: "7", reportHash };
    expect(reportText({ ...r, vault: other })).not.toBe(reportText(r));
    expect(reportText({ ...r, orderId: "8" })).not.toBe(reportText(r));
    expect(reportText({ ...r, reportHash: `0x${"cd".repeat(32)}` })).not.toBe(reportText(r));
  });
});

describe("signing and checking", () => {
  const reqText = requestText({ buyer, vault, serviceId: 1, input: "Review this contract" });
  const repText = reportText({ vault, orderId: "7", reportHash });

  test("a valid request and report pass; the signer is stored lowercase", async () => {
    const mixed = "0x" + buyer.slice(2).toUpperCase();
    const auth = sign(reqText, buyerKey, mixed);
    expect(auth.signer).toBe(buyer);
    expect(auth.scheme).toBe("ml-dsa-87");
    expect(await check(reqText, auth)).toBe("valid");
    expect(await check(repText, sign(repText))).toBe("valid");
    expect(await check(reqText, auth, buyerKey.publicKey, mixed)).toBe("valid");
  });
  test("a changed text fails, and a signature does not carry over to another vault, order or purpose", async () => {
    const auth = sign(reqText);
    expect(await check(requestText({ buyer, vault, serviceId: 1, input: "Review this contrac" }), auth)).toBe("invalid");
    expect(await check(requestText({ buyer, vault: other, serviceId: 1, input: "Review this contract" }), auth)).toBe("invalid");
    const rep = sign(repText);
    expect(await check(reportText({ vault, orderId: "8", reportHash }), rep)).toBe("invalid");
    expect(await check(reportText({ vault: other, orderId: "7", reportHash }), rep)).toBe("invalid");
    expect(await check(repText, auth)).toBe("invalid");
    expect(await check(reqText, rep)).toBe("invalid");
  });
  test("the wrong signer, key or chain fails", async () => {
    const auth = sign(reqText);
    expect(await check(reqText, auth, buyerKey.publicKey, other)).toBe("invalid");
    expect(await check(reqText, auth, otherKey.publicKey)).toBe("invalid");
    expect(await check(reqText, auth, buyerKey.publicKey, buyer, "qorechain-other")).toBe("invalid");
  });
  test("a malformed auth is invalid without throwing and without reading the key", async () => {
    const auth = sign(reqText);
    let reads = 0;
    const run = (a: unknown) => checkAuth({ chainId, text: reqText, signer: buyer, auth: a, readKey: async () => (reads++, buyerKey.publicKey) });
    const bytes = unb64(auth.signature);
    const flipped = bytes.slice();
    flipped[10] ^= 1;
    const cases: unknown[] = [
      { ...auth, scheme: "ed25519" },
      { ...auth, extra: 1 },
      { ...auth, signer: other },
      { ...auth, signature: b64(bytes.slice(0, 100)) },
      { ...auth, signature: b64(new Uint8Array(4628)) },
      { ...auth, signature: "not base64!!" },
      { ...auth, signature: ` ${auth.signature}` },
      { ...auth, signature: `${auth.signature}\n` },
      { ...auth, signature: auth.signature.replace(/=+$/, "") + "A" },
      { ...auth, signature: "A".repeat(7000) },
      { ...auth, signature: 5 },
      "text",
      42,
      [],
      {},
    ];
    for (const c of cases) expect(await run(c)).toBe("invalid");
    expect(reads).toBe(0);
    // A flipped byte is a well-formed signature that does not verify, so the key is read.
    expect(await run({ ...auth, signature: b64(flipped) })).toBe("invalid");
    expect(reads).toBe(1);
  });
  test("the URL-safe alphabet and extra padding are refused", async () => {
    const auth = sign(reqText);
    expect(auth.signature).toMatch(/[+/]/); // a 4,627-byte signature always has some in the standard alphabet
    expect(await check(reqText, { ...auth, signature: auth.signature.replace(/\+/g, "-").replace(/\//g, "_") })).toBe("invalid");
    expect(await check(reqText, { ...auth, signature: auth.signature + "=" })).toBe("invalid");
  });
  test("a missing auth gives missing", async () => {
    expect(await check(reqText, undefined)).toBe("missing");
    expect(await check(reqText, null)).toBe("missing");
  });
  test("a key that is not registered or proven gives invalid", async () => {
    expect(await check(reqText, sign(reqText), null)).toBe("invalid");
  });
  test("a failed key read throws", async () => {
    const readKey = async (): Promise<Uint8Array | null> => {
      throw new Error("network down");
    };
    await expect(checkAuth({ chainId, text: reqText, signer: buyer, auth: sign(reqText), readKey })).rejects.toThrow("network down");
  });
  test("a key of the wrong size cannot make verification throw", async () => {
    expect(await check(reqText, sign(reqText), new Uint8Array(10))).toBe("invalid");
  });
});

describe("request schema", () => {
  const auth: MessageAuth = { scheme: "ml-dsa-87", signer: buyer, signature: "A".repeat(100) };
  const base = { v: 1, serviceId: 0, input: "x" };
  test("unsigned requests still parse and unknown fields are still refused", () => {
    expect(requestSchema.safeParse(base).success).toBe(true);
    expect(requestSchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
  });
  test("an optional, length-limited auth is accepted", () => {
    expect(requestSchema.safeParse({ ...base, auth }).success).toBe(true);
    expect(requestSchema.safeParse({ ...base, auth: { ...auth, signature: "A".repeat(6173) } }).success).toBe(false);
    expect(requestSchema.safeParse({ ...base, auth: { ...auth, signer: "0x".padEnd(60, "1") } }).success).toBe(false);
    expect(requestSchema.safeParse({ ...base, auth: { ...auth, extra: 1 } }).success).toBe(false);
    expect(requestSchema.safeParse({ ...base, auth: null }).success).toBe(false);
  });
});

describe("key reader", () => {
  const account = (over: Record<string, unknown> = {}) => ({
    found: true,
    account: { address: hexToQor(buyer), public_key: b64(buyerKey.publicKey), algorithm_id: 1, algorithm_name: "dilithium5", key_type: "hybrid", possession_proven: true, ...over },
  });
  const reply = (body: unknown, status = 200) => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  const read = (f: unknown, rest = "https://rest.example/") => createKeyReader({ rest, fetch: f as typeof fetch })(buyer);

  test("returns the proven key and asks the right URL, also for a relative base", async () => {
    const urls: string[] = [];
    const f = async (u: string) => (urls.push(u), reply(account())());
    expect(await read(f)).toEqual(buyerKey.publicKey);
    expect(urls[0]).toBe(`https://rest.example/qorechain/pqc/v1/account/${hexToQor(buyer)}`);
    await read(f, "/api/chain/rest");
    expect(urls[1]).toBe(`/api/chain/rest/qorechain/pqc/v1/account/${hexToQor(buyer)}`);
  });
  test("an account the chain does not know is null", async () => {
    expect(await read(reply({ found: false, account: null }))).toBeNull(); // the testnet's real reply
    expect(await read(reply({ found: false }))).toBeNull();
  });
  test("a found account without its data is an unreadable reply", async () => {
    await expect(read(reply({ found: true, account: null }))).rejects.toThrow(/unreadable/);
  });
  test("a key without proof of possession, with unknown proof, or of the wrong size is null", async () => {
    expect(await read(reply(account({ possession_proven: false })))).toBeNull();
    expect(await read(reply(account({ possession_proven: "true" })))).toBeNull();
    const { possession_proven: _p, ...rest } = account().account;
    expect(await read(reply({ found: true, account: rest }))).toBeNull();
    expect(await read(reply(account({ public_key: b64(new Uint8Array(100)) })))).toBeNull();
    expect(await read(reply(account({ public_key: "%%%" })))).toBeNull();
  });
  test("network, HTTP and unreadable replies are thrown", async () => {
    await expect(read(async () => { throw new Error("offline"); })).rejects.toThrow("offline");
    await expect(read(reply({}, 500))).rejects.toThrow(/500/);
    await expect(read(reply("not json"))).rejects.toThrow();
    await expect(read(reply({ nope: true }))).rejects.toThrow(/unreadable/);
  });
  test("nothing is cached: a key registered later is seen", async () => {
    let calls = 0;
    const f = async () => (calls++ === 0 ? reply({ found: false })() : reply(account())());
    const reader = createKeyReader({ rest: "https://r", fetch: f as unknown as typeof fetch });
    expect(await reader(buyer)).toBeNull();
    expect(await reader(buyer)).toEqual(buyerKey.publicKey);
  });
  test("a request that does not finish is aborted", async () => {
    const f = (_: string, init?: RequestInit) => new Promise((_res, rej) => init?.signal?.addEventListener("abort", () => rej(new Error("aborted"))));
    await expect(createKeyReader({ rest: "https://r", fetch: f as unknown as typeof fetch, timeoutMs: 20 })(buyer)).rejects.toThrow("aborted");
  });
  test("an invalid address is null without a request", async () => {
    let calls = 0;
    const f = async () => (calls++, reply(account())());
    expect(await createKeyReader({ rest: "https://r", fetch: f as unknown as typeof fetch })("nope")).toBeNull();
    expect(calls).toBe(0);
  });
});
