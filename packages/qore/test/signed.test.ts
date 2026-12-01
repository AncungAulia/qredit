import { describe, expect, test } from "bun:test";
import { pqKeyFromSeed } from "@qorechain/qoresign";
import { createKeyReader, checkAuth, reportDigest, reportText, requestText, signText, type MessageAuth } from "../src/signed.ts";
import { requestSchema } from "../src/seal.ts";
import { hexToQor } from "../src/address.ts";

const chainId = "qorechain-diana";
// Fixture addresses contain a-f, so changing their case really changes the text.
const vault = "0x37bbb37dd96a973a22ca64bc809a8bc4d54b03d4";
const vaultMixed = "0x37BBb37dD96a973A22cA64bc809A8bC4d54B03D4";
const buyer = "0xa1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e";
const buyerMixed = "0xA1b2C3d4E5f60718293A4b5C6d7E8f9A0b1C2d3E";
const other = "0xb2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f";
const reportHash = `0x${"ab".repeat(32)}` as const;
// Throwaway keys from fixed seeds.
const buyerKey = pqKeyFromSeed(new Uint8Array(32).fill(1));
const otherKey = pqKeyFromSeed(new Uint8Array(32).fill(2));
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const sign = (text: string, key = buyerKey, signer = buyer, chain = chainId) => signText({ chainId: chain, secretKey: key.secretKey, signer, text });

// checkAuth with a key stub that looks keys up by the exact address it is asked for (a case-sensitive map) and records every call.
let calls: string[] = [];
const check = (text: string, auth: unknown, o: { signer?: string; chain?: string; keys?: Record<string, Uint8Array | null> } = {}) => {
  calls = [];
  const keys = o.keys ?? { [buyer]: buyerKey.publicKey };
  return checkAuth({ chainId: o.chain ?? chainId, text, signer: o.signer ?? buyer, auth, readKey: async (a) => (calls.push(a), keys[a] ?? null) });
};

describe("message texts", () => {
  // Expected hashes were computed with `cast keccak` over these hand-written canonical strings, not with the code under test:
  //   {"buyer":"0xa1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e","input":"Review this contract","serviceId":1,"vault":"0x37bbb37dd96a973a22ca64bc809a8bc4d54b03d4"}
  //   {"orderId":"7","reportHash":"0xabab...","vault":"0x37bb..."}
  test("request text is fixed", () => {
    expect(requestText({ buyer, vault, serviceId: 1, input: "Review this contract" })).toBe(
      "qredit-request-v1:0xe425a3c3a3f89db859806ea552cb471a375f715d389ea82a1a972a2a78fe4352",
    );
  });
  test("report text is fixed", () => {
    expect(reportText({ vault, orderId: "7", reportHash })).toBe("qredit-report-v1:0x01bed59903ffadc1c78aff498f0bea1dcb8f85a6bb55287aa270bbb746cd61b2");
  });
  test("a mixed-case buyer gives the same request text as the lowercase buyer", () => {
    const lowerText = requestText({ buyer, vault, serviceId: 1, input: "Review this contract" });
    expect(requestText({ buyer: buyerMixed, vault, serviceId: 1, input: "Review this contract" })).toBe(lowerText);
    expect(lowerText).toBe("qredit-request-v1:0xe425a3c3a3f89db859806ea552cb471a375f715d389ea82a1a972a2a78fe4352");
  });
  test("a mixed-case vault gives the same text in both messages", () => {
    expect(requestText({ buyer, vault: vaultMixed, serviceId: 1, input: "Review this contract" })).toBe(requestText({ buyer, vault, serviceId: 1, input: "Review this contract" }));
    expect(reportText({ vault: vaultMixed, orderId: "7", reportHash })).toBe(reportText({ vault, orderId: "7", reportHash }));
  });
  test("an uppercase-hex report hash gives the same report text", () => {
    expect(reportText({ vault, orderId: "7", reportHash: `0x${"AB".repeat(32)}` })).toBe(reportText({ vault, orderId: "7", reportHash }));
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
  test("reportDigest refuses values that are not a JSON object", () => {
    for (const v of [null, [1], [], "text", 42, undefined]) expect(() => reportDigest(v as never)).toThrow(/report must be a JSON object/);
    // [1] and {"0":1} must never share a digest.
    expect(() => reportDigest([1] as never)).toThrow();
    expect(reportDigest({ "0": 1 })).toMatch(/^0x[0-9a-f]{64}$/);
  });
  test("reportDigest turns a stack overflow from deep nesting into the same clear error", () => {
    // In Bun, depth 20,000 passes JSON.stringify and JSON.parse and overflows only in the key sorting; 50,000 overflows in stringify.
    for (const depth of [20_000, 50_000]) {
      let deep: Record<string, unknown> = {};
      for (let i = 0; i < depth; i++) deep = { a: deep };
      expect(() => reportDigest(deep)).toThrow(/cannot be represented as JSON/);
    }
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

  test("a valid request and report pass", async () => {
    const auth = sign(reqText);
    expect(auth.scheme).toBe("ml-dsa-87");
    expect(await check(reqText, auth)).toBe("valid");
    expect(await check(repText, sign(repText))).toBe("valid");
  });
  test("signText stores the signer in lowercase", () => {
    expect(sign(reqText, buyerKey, buyerMixed).signer).toBe(buyer);
  });
  test("the signer and auth.signer match whatever their case, and the key is read for the lowercase expected signer only", async () => {
    const auth = sign(reqText);
    const mixedAuth = { ...auth, signer: buyerMixed };
    expect(await check(reqText, auth, { signer: buyerMixed })).toBe("valid");
    expect(calls).toEqual([buyer]);
    expect(await check(reqText, mixedAuth, { signer: buyer })).toBe("valid");
    expect(calls).toEqual([buyer]);
    expect(await check(reqText, mixedAuth, { signer: buyerMixed })).toBe("valid");
    expect(calls).toEqual([buyer]);
    expect(await check(reqText, auth)).toBe("valid");
    expect(calls).toEqual([buyer]);
  });
  test("a text built from a mixed-case buyer is signed and checked like the lowercase one", async () => {
    const text = requestText({ buyer: buyerMixed, vault, serviceId: 1, input: "Review this contract" });
    expect(await check(text, sign(text, buyerKey, buyerMixed), { signer: buyerMixed })).toBe("valid");
    expect(await check(reqText, sign(text, buyerKey, buyerMixed))).toBe("valid");
  });
  test("the key of another account is not used", async () => {
    // The stub holds the buyer's key only under another address, so reading any other address must not verify.
    expect(await check(reqText, sign(reqText), { keys: { [other]: buyerKey.publicKey } })).toBe("invalid");
    expect(calls).toEqual([buyer]);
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
    expect(await check(reqText, auth, { signer: other, keys: { [other]: buyerKey.publicKey } })).toBe("invalid");
    expect(await check(reqText, auth, { keys: { [buyer]: otherKey.publicKey } })).toBe("invalid");
    expect(await check(reqText, auth, { chain: "qorechain-other" })).toBe("invalid");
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
  test("base64 that a lenient decoder such as atob would accept is refused, and the key is not read", async () => {
    const auth = sign(reqText);
    const sig = auth.signature;
    expect(sig.length).toBe(6172);
    expect(sig.endsWith("==")).toBe(true);
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const last = sig.length - 3; // the last data character: only its top 2 bits are used, the other 4 must be zero
    const dirty = sig.slice(0, last) + alphabet[alphabet.indexOf(sig[last]!) | 1] + sig.slice(last + 1);
    const unpadded = sig.replace(/=+$/, "");
    const variants = { "non-zero trailing bits": dirty, "no padding": unpadded, "unpadded with a space on each side": ` ${unpadded} ` };
    for (const [name, signature] of Object.entries(variants)) {
      expect(signature.length, name).toBeLessThanOrEqual(6172);
      expect(signature, name).not.toBe(sig);
      expect(unb64(signature), `${name}: atob must decode to the same bytes, or the case proves nothing`).toEqual(unb64(sig));
      expect(await check(reqText, { ...auth, signature }), name).toBe("invalid");
      expect(calls, name).toEqual([]);
    }
    expect(await check(reqText, auth)).toBe("valid");
  });
  test("a missing auth gives missing", async () => {
    expect(await check(reqText, undefined)).toBe("missing");
    expect(await check(reqText, null)).toBe("missing");
  });
  test("a key that is not registered or proven gives invalid", async () => {
    expect(await check(reqText, sign(reqText), { keys: { [buyer]: null } })).toBe("invalid");
    expect(await check(reqText, sign(reqText), { keys: {} })).toBe("invalid");
  });
  test("a failed key read throws", async () => {
    const readKey = async (): Promise<Uint8Array | null> => {
      throw new Error("network down");
    };
    await expect(checkAuth({ chainId, text: reqText, signer: buyer, auth: sign(reqText), readKey })).rejects.toThrow("network down");
  });
  test("a key of the wrong size cannot make verification throw", async () => {
    expect(await check(reqText, sign(reqText), { keys: { [buyer]: new Uint8Array(10) } })).toBe("invalid");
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
  test("found:false wins over a proven key in account", async () => {
    expect(await read(reply({ found: false, account: account().account }))).toBeNull();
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
  test("a reply whose headers arrive but whose body stalls is aborted by the timeout", async () => {
    const f = async (_: string, init?: RequestInit) => {
      const body = new ReadableStream({ start: (c) => init?.signal?.addEventListener("abort", () => c.error(new Error("aborted"))) });
      return new Response(body, { status: 200 });
    };
    const hung = new Promise((_, rej) => setTimeout(() => rej(new Error("hung: the stalled body was never cut off")), 1000));
    const run = createKeyReader({ rest: "https://r", fetch: f as unknown as typeof fetch, timeoutMs: 20 })(buyer);
    await expect(Promise.race([run, hung])).rejects.toThrow("aborted");
  });
  test("an invalid address is null without a request", async () => {
    let calls = 0;
    const f = async () => (calls++, reply(account())());
    expect(await createKeyReader({ rest: "https://r", fetch: f as unknown as typeof fetch })("nope")).toBeNull();
    expect(calls).toBe(0);
  });
});
