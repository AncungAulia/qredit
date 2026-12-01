import { envelopeFromText, generateSealKeys, open, recipientOf } from "@qorechain/qoreseal";
import { generatePqcKeypair } from "@qorechain/sdk";
import { envelopeHash, reportText, requestText, signText, type MessageAuth } from "@qredit/qore";
import type { Llm } from "../../src/agent/llm.ts";
import type { BusinessRuntime, PipelineDeps } from "../../src/agent/pipeline.ts";
import { sealRequest } from "../../src/agent/seal.ts";
import type { ChainOrder, Order, Prices } from "../../src/agent/types.ts";
import { SERVICES } from "../../src/services/index.ts";
import type { SupplierRole } from "../../src/setup/businesses.ts";

export const chainId = "qorechain-diana";
export const vault = "0x37bbb37dd96a973a22ca64bc809a8bc4d54b03d4";
export const ADDR = "0x487f449c21a48eaf9d2eb3804f511dfb7715eea9";
const agentKeys = generateSealKeys();
const buyerKeys = generateSealKeys();
export const NOW = 1_000_000;
// Throwaway ML-DSA-87 keys from fixed seeds. The buyer's and the operator's are the ones "on chain"; `otherPq` belongs to nobody.
export const buyerPq = generatePqcKeypair(new Uint8Array(32).fill(1));
export const operatorPq = generatePqcKeypair(new Uint8Array(32).fill(2));
export const otherPq = generatePqcKeypair(new Uint8Array(32).fill(3));
export const BUYER = "0x" + "ab".repeat(20);
export const OPERATOR = "0x" + "0e".repeat(20);
export const OTHER = "0x" + "cd".repeat(20);

/** The buyer's signature over the default request; `over` changes what is signed, `key`, `signer` and `chain` how. */
export const signRequest = (
  over: Partial<Parameters<typeof requestText>[0]> = {}, key = buyerPq, signer = BUYER, chain = chainId,
): MessageAuth => signText({ chainId: chain, secretKey: key.secretKey, signer, text: requestText({ buyer: BUYER, vault, serviceId: 0, input: ADDR, ...over }) });

export type SignRequest = { vault: string; orderId: string; reportHash: `0x${string}` };
export const signReportWith = (r: SignRequest, key = operatorPq, signer = OPERATOR): MessageAuth =>
  signText({ chainId, secretKey: key.secretKey, signer, text: reportText(r) });

export const keysOnChain: Record<string, Uint8Array | null> = { [BUYER]: buyerPq.publicKey, [OPERATOR]: operatorPq.publicKey };
export const prices: Prices = { dataIndexer: 50000n, listOracle: 20000n, computeBasic: 30000n, computeDeep: 100000n };
const address = Object.fromEntries(Object.keys(prices).map((r, i) => [r, "0x" + String(i + 1).repeat(40)])) as Record<SupplierRole, string>;

const indexer = {
  address: { bech32: "qor1x", hex: ADDR }, exists: true, sequence: 3, publicKeyType: "eth_secp256k1", isContract: false,
  pq: { registered: true, possessionProven: true, keyType: "hybrid", window: { live: false, allowedTargets: [] } },
  flagged: { listed: false, entry: null, list: "l" },
};
const bytecode = { address: ADDR, isContract: true, codeSize: 100, erc20Selectors: [], usesPqcVerify: true, usesPqcKeyStatus: false, ecrecoverHint: false };
const roleData: Partial<Record<SupplierRole, unknown>> = {
  dataIndexer: indexer,
  computeBasic: bytecode,
  computeDeep: { ...bytecode, token: { name: "T", symbol: "T", decimals: 18, totalSupply: "1" }, owner: null },
};

export type Opts = {
  service?: string; serviceId?: number; input?: string; price?: string; envelope?: "ok" | "missing" | "junk";
  opex?: bigint; buyer?: boolean; prepaid?: SupplierRole[]; relayFail?: boolean | "not_broadcast" | "refused" | "unconfirmed" | "execution_failed"; closed?: boolean; now?: number | (() => number);
  llm?: Partial<Llm>; wrongHash?: boolean;
  relayThrow?: boolean; payThrow?: boolean; waitForFail?: boolean; getError?: Error; deliverThrow?: boolean; shared?: Set<SupplierRole>;
  chain?: Set<SupplierRole>; slowRelay?: boolean;
  onChain?: Partial<ChainOrder>; chainFail?: boolean;
  auth?: unknown; required?: boolean; copy?: Partial<Order>;
  readKey?: PipelineDeps["readKey"]; signReport?: (r: SignRequest) => Promise<MessageAuth>; sender?: () => string;
  timing?: PipelineDeps["signatureTiming"];
};

export function setup(o: Opts = {}) {
  const slug = o.service ?? "counterparty-check";
  const serviceId = o.serviceId ?? 0;
  const text = sealRequest({ body: { v: 1, serviceId, input: o.input ?? ADDR, ...(o.auth === undefined ? {} : { auth: o.auth as MessageAuth }) }, vault, recipient: recipientOf(agentKeys), chainId });
  const order: Order = { vault, orderId: "7", buyer: BUYER, serviceId: 0, price: o.price ?? "200000", requestRef: envelopeHash(text), deadline: NOW + 3600 };
  const calls = {
    relay: [] as string[], deliver: [] as unknown[][], decline: [] as unknown[][],
    decisions: [] as Record<string, any>[], planCalls: 0, writeCalls: 0, resolved: [] as string[],
    suppliers: [] as string[], keyReads: [] as string[], signed: [] as SignRequest[], probes: 0,
  };
  const logs: string[] = [];
  const chain = o.chain ?? new Set<SupplierRole>();
  const paid = o.shared ?? new Set<SupplierRole>(o.prepaid ?? []);
  let stored = "";
  const roleOf = (to: string) => (Object.keys(address) as SupplierRole[]).find((r) => address[r] === to)!;
  const llm: Llm = {
    async plan() { calls.planCalls++; return { model: null }; },
    async write() { calls.writeCalls++; return null; },
    ...o.llm,
  };
  const deps: PipelineDeps = {
    api: {
      envelope: async () => (o.envelope === "missing" ? null : o.envelope === "junk" ? "not an envelope" : text),
      putReport: async (b) => { stored = b; return o.wrongHash ? "0x" + "00".repeat(32) : envelopeHash(b); },
      decision: async (d) => { calls.decisions.push(d); },
      relay: async (r) => {
        const role = roleOf(r.value.to);
        calls.relay.push(role);
        chain.add(role);
        if (o.slowRelay) await new Promise((r) => setTimeout(r, 30));
        if (o.relayThrow) throw new Error(`fetch failed for ${ADDR}`);
        if (o.relayFail) return { txHash: "0xdead", success: false, code: o.relayFail === true ? "refused" : o.relayFail, reason: "nope" };
        paid.add(role);
        return { txHash: "0xbeef", success: true };
      },
      signReport: async (r) => { calls.signed.push(r); return o.signReport ? o.signReport(r) : signReportWith(r); },
    },
    signer: { payRequest: async (_v, supplier) => { if (o.payThrow) throw new Error(`rpc down ${ADDR}`); return { typeUrl: "t", value: { to: supplier } as never }; } },
    operator: {
      deliver: async (...a: unknown[]) => { calls.deliver.push(a); if (o.deliverThrow) throw new Error("rpc down"); return o.closed ? { tx: null, alreadyClosed: true } : { tx: "0xdel", alreadyClosed: false }; },
      decline: async (...a: unknown[]) => { calls.decline.push(a); return { tx: "0xdec", alreadyClosed: false }; },
      sender: () => (o.sender ? o.sender() : OPERATOR),
    } as never,
    vaults: {
      funds: async () => ({ opex: o.opex ?? 100000n, dailyCap: 10_000_000n, spentToday: 0n, dayIndex: 1n, nowDay: 1n, paused: false }),
      supplierCap: async () => 1_000_000n,
      order: async () => {
        if (o.chainFail) throw new Error("rpc down");
        return {
          buyer: order.buyer, serviceId: order.serviceId, deadline: order.deadline, status: 1, price: BigInt(order.price),
          requestRef: order.requestRef, reviewEnds: 0, ...o.onChain,
        };
      },
    },
    suppliers: {
      get: async (role) => { calls.suppliers.push(`get ${role}`); if (o.getError) throw o.getError; return paid.has(role) ? roleData[role] : null; },
      waitFor: async (role) => { calls.suppliers.push(`wait ${role}`); if (o.waitForFail || !(paid.has(role) || chain.has(role))) throw new Error(`timeout for ${ADDR}`); return roleData[role]; },
    },
    paidOnChain: async (_v, _o, supplier) => (calls.probes++, chain.has(roleOf(supplier)) ? prices[roleOf(supplier)] : 0n),
    llm, prices, chainId, log: (l) => { logs.push(l); },
    resolveBuyer: async (b) => { calls.resolved.push(b); return o.buyer === false ? null : recipientOf(buyerKeys); },
    now: () => (typeof o.now === "function" ? o.now() : o.now ?? NOW),
    readKey: async (a) => { calls.keyReads.push(a); return o.readKey ? o.readKey(a) : keysOnChain[a] ?? null; },
    requireSignedRequests: o.required ?? false,
    signatureTiming: { waitMs: 1, ...o.timing },
  };
  const biz: BusinessRuntime = { slug, vault, spenderQor: "qor1s", service: SERVICES[slug]!, servicePrices: [200000n], sealKeys: agentKeys, supplierAddress: address };
  const report = () =>
    JSON.parse(new TextDecoder().decode(open({ chainId, purpose: "qredit/report/v1", envelope: envelopeFromText(stored), keys: buyerKeys, aad: new TextEncoder().encode(`${vault}:7`) })));
  return { order: { ...order, ...o.copy }, biz, deps, calls, logs, report, text, stored: () => stored };
}
