// ML-DSA-87 signatures over the two private messages of an order (the request and the report).
// Browser-safe: no node: imports and no Buffer. The signed bytes are the QoreSign message format, so a signature
// cannot be replayed as a transaction. Public keys always come from the chain, never from the message.
import { messagePqSignBytes, pqSign, pqVerify } from "@qorechain/qoresign";
import { base64 } from "@scure/base";
import { keccak256 } from "viem";
import { z } from "zod";
import { hexToQor } from "./address.ts";
import { AUTH_SCHEME, AUTH_SIGNATURE_BYTES, authSchema, type MessageAuth } from "./auth-shape.ts";

export type { MessageAuth };
export type AuthResult = "valid" | "missing" | "invalid";

export const ML_DSA_87_PUBLIC_KEY_BYTES = 2592;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const utf8 = (s: string) => new TextEncoder().encode(s);
const lower = (s: string) => s.toLowerCase();

/** Strict base64: standard alphabet, correct padding, nothing else. Returns null when the text is not exactly that. */
function decodeBase64(text: string): Uint8Array | null {
  try {
    const bytes = base64.decode(text);
    return base64.encode(bytes) === text ? bytes : null;
  } catch {
    return null;
  }
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === "object") {
    const o = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(o).sort().map((k) => [k, sortKeys(o[k])]));
  }
  return value;
}

/** The JSON text of a value with object keys sorted at every level. The value goes through JSON first, so both sides hash the same data. */
function canonicalJson(value: unknown): string {
  const fail = (why: string) => new Error(`value cannot be represented as JSON: ${why}`);
  try {
    const text = JSON.stringify(value);
    if (text === undefined) throw fail("no JSON form");
    return JSON.stringify(sortKeys(JSON.parse(text)));
  } catch (e) {
    throw e instanceof Error && e.message.startsWith("value cannot be represented as JSON") ? e : fail(e instanceof Error ? e.message : String(e));
  }
}

const digest = (value: unknown): `0x${string}` => keccak256(utf8(canonicalJson(value)));

export function requestText(o: { buyer: string; vault: string; serviceId: number; input: string }): string {
  return `qredit-request-v1:${digest({ buyer: lower(o.buyer), vault: lower(o.vault), serviceId: o.serviceId, input: o.input })}`;
}

export function reportText(o: { vault: string; orderId: string; reportHash: `0x${string}` }): string {
  return `qredit-report-v1:${digest({ vault: lower(o.vault), orderId: o.orderId, reportHash: lower(o.reportHash) })}`;
}

/** Hash of a report without its `auth` field. */
export function reportDigest(report: Record<string, unknown>): `0x${string}` {
  // A report is a JSON object. Without this check [1] and {"0":1} would share a digest, and null would throw a raw TypeError.
  if (report === null || typeof report !== "object" || Array.isArray(report)) throw new Error("report must be a JSON object");
  const { auth: _auth, ...rest } = report;
  return digest(rest);
}

/** Signs `text` in the QoreSign message format. The signer is recorded in lowercase. */
export function signText(o: { chainId: string; secretKey: Uint8Array; signer: string; text: string }): MessageAuth {
  const signature = pqSign(o.secretKey, messagePqSignBytes(o.chainId, o.text));
  return { scheme: AUTH_SCHEME, signer: lower(o.signer), signature: base64.encode(signature) };
}

/**
 * Checks `auth` against `text`. A missing `auth` is "missing". A malformed `auth`, a wrong signer, a bad signature or a
 * key that is not registered and proven is "invalid". `readKey` returns the proven on-chain key, or null when there is
 * none; its errors (a network failure) are not caught, so the caller can retry.
 */
export async function checkAuth(o: {
  chainId: string;
  text: string;
  signer: string;
  auth: unknown;
  readKey: (address: string) => Promise<Uint8Array | null>;
}): Promise<AuthResult> {
  if (o.auth === undefined || o.auth === null) return "missing";
  const parsed = authSchema.safeParse(o.auth);
  if (!parsed.success) return "invalid";
  if (lower(parsed.data.signer) !== lower(o.signer)) return "invalid";
  const signature = decodeBase64(parsed.data.signature);
  if (!signature || signature.length !== AUTH_SIGNATURE_BYTES) return "invalid";
  const key = await o.readKey(lower(o.signer));
  if (!key) return "invalid";
  try {
    return pqVerify(key, messagePqSignBytes(o.chainId, o.text), signature) ? "valid" : "invalid";
  } catch {
    return "invalid";
  }
}

const accountReply = z.object({
  found: z.boolean(),
  account: z.object({ public_key: z.string().optional(), possession_proven: z.unknown().optional() }).passthrough().nullish(), // the chain sends null for an unknown account
});

/**
 * Reads the ML-DSA key of an account from `GET {rest}/qorechain/pqc/v1/account/{qor1...}`. Returns the key only when it is
 * registered, has proof of possession and has the right length. Nothing is cached, so a key registered or rotated later is
 * seen at once. A network or HTTP failure, or a reply that cannot be read, is thrown; an account the chain does not know is null.
 */
export function createKeyReader(o: { rest: string; fetch?: typeof fetch; timeoutMs?: number }): (address: string) => Promise<Uint8Array | null> {
  const base = o.rest.replace(/\/+$/, "");
  return async (address) => {
    if (!ADDRESS.test(address)) return null;
    const url = `${base}/qorechain/pqc/v1/account/${encodeURIComponent(hexToQor(address))}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), o.timeoutMs ?? 8000);
    try {
      const res = await (o.fetch ?? fetch)(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`key read failed: HTTP ${res.status}`);
      const reply = accountReply.safeParse(await res.json());
      if (!reply.success) throw new Error("key read failed: unreadable reply");
      if (!reply.data.found) return null;
      const account = reply.data.account;
      if (!account) throw new Error("key read failed: unreadable reply");
      if (account.possession_proven !== true || typeof account.public_key !== "string") return null;
      const key = decodeBase64(account.public_key);
      return key && key.length === ML_DSA_87_PUBLIC_KEY_BYTES ? key : null;
    } finally {
      clearTimeout(timer);
    }
  };
}

