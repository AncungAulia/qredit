import { deriveSealKeys, type SealKeyPair, type SealRecipient } from "@qorechain/qoreseal";
import { generateMnemonic, type UnifiedAccount } from "@qorechain/sdk";
import {
  BUYER_WINDOW, checkAuth, createKeyReader, createRecipientResolver, ERC20_ABI, envelopeHash, FUSD_ADDRESS, openReport, publicClientFor, requestText,
  sealRequest, signText, TESTNET, VAULT_ABI, VAULT_EVENTS, walletFor, type RequestBody,
} from "@qredit/qore";
import { decodeEventLog, encodeFunctionData, type Hex } from "viem";
import { KeyUnreadable, type KeyReader } from "../agent/signatures.ts";
import type { Order } from "../agent/types.ts";
import type { Keystore } from "../keystore.ts";
import { loadAccount } from "./accounts.ts";
import { convertFusd, ensureWindow, registerKey, sendQor } from "./chain.ts";
import { publishCard, registerSealKey } from "./seal.ts";

export const DEMO_BUYER = "demo-buyer";
const INIT_UQOR = 3_000_000n;
const INIT_FUSD = 10_000_000n;

/** The buyer seal keys come from its mnemonic, so they are reproducible and need no seed file. */
export function buyerSealKeys(ks: Keystore): SealKeyPair {
  return deriveSealKeys({ mnemonic: ks.read(DEMO_BUYER).mnemonic! });
}

const bankBalance = async (address: string, denomPrefix: string): Promise<bigint> => {
  const r = await fetch(`${TESTNET.rest}/cosmos/bank/v1beta1/balances/${address}`);
  const b = r.ok ? ((await r.json()) as { balances: { denom: string; amount: string }[] }).balances : [];
  return BigInt(b.find((x) => x.denom.startsWith(denomPrefix))?.amount ?? 0);
};

/** Creates the buyer key, funds it from the treasury, registers its keys and publishes its card. Re-running skips finished steps. */
export async function initDemoBuyer(ks: Keystore, apiUrl: string, log: (line: string) => void): Promise<void> {
  if (!ks.has(DEMO_BUYER)) {
    ks.write(DEMO_BUYER, { mnemonic: generateMnemonic(256) });
    log("created keystore entry demo-buyer");
  }
  const buyer = await loadAccount(ks, DEMO_BUYER);
  const pub = publicClientFor(TESTNET.evm);
  const haveErc20 = (await pub.readContract({ address: FUSD_ADDRESS, abi: ERC20_ABI, functionName: "balanceOf", args: [buyer.evm as Hex] })) as bigint;
  const haveBank = await bankBalance(buyer.cosmos, "erc20:0x97143");
  const haveQor = await bankBalance(buyer.cosmos, "uqor");
  log(`buyer ${buyer.cosmos} (${buyer.evm})`);
  if (haveQor === 0n && haveBank === 0n && haveErc20 === 0n) {
    log(`funding tx ${await sendQor(await loadAccount(ks, "treasury"), [buyer.cosmos], INIT_UQOR, INIT_FUSD)}`);
  }
  log(`ML-DSA key: ${(await registerKey(buyer)) ?? "already registered"}`);
  const bank = await bankBalance(buyer.cosmos, "erc20:0x97143");
  if (bank > 0n) log(`convert tx ${await convertFusd(buyer, bank)}`);
  const keys = buyerSealKeys(ks);
  const kemTx = await registerSealKey(buyer, keys.mlkemPublicKey);
  log(`KEM key: ${kemTx ?? "already registered"}`);
  if (kemTx) await Bun.sleep(10_000);
  await publishCard(apiUrl, buyer, keys);
  log("recipient card uploaded");
}

async function fetchCard(apiUrl: string, qor: string): Promise<unknown | null> {
  const r = await fetch(`${apiUrl}/v1/cards/${qor}`, { signal: AbortSignal.timeout(20_000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`card lookup failed: HTTP ${r.status}`);
  return ((await r.json()) as { card: unknown }).card;
}

const DEMO_ORDER_USAGE = 'usage: demo-order <slug> "<input>" [--unsigned]';

/**
 * `demo-order <slug> "<input>" [--unsigned]`; an unknown option is refused, so a typo cannot place another kind of order.
 * Requests are signed by default. An agent from before signed requests (release step 3) declines a signed request, so
 * use `--unsigned` with it. `--unsigned` is also for the recorded unsigned order of release step 5, which the agent declines.
 */
export function parseDemoOrderArgs(args: string[]): { slug: string; input: string; unsigned: boolean } {
  const flags = args.filter((a) => a.startsWith("--"));
  const [slug, input, ...extra] = args.filter((a) => !a.startsWith("--"));
  if (!slug || !input || extra.length > 0 || flags.some((f) => f !== "--unsigned")) throw new Error(DEMO_ORDER_USAGE);
  return { slug, input, unsigned: flags.includes("--unsigned") };
}

export type DemoOrder = { vault: string; spender: string; input: string; serviceId?: number; unsigned?: boolean };
/** Everything an order does outside this process. Only `pay` sends transactions. */
export type DemoOrderSteps = {
  chainId: string;
  readKey: KeyReader;
  price(serviceId: number): Promise<bigint>;
  recipient(address: string): Promise<SealRecipient | null>;
  /** Posts the sealed request and returns the hash the backend stored it under. */
  post(text: string): Promise<string>;
  pay(o: { serviceId: number; price: bigint; hash: Hex }): Promise<{ orderId: string }>;
};

/** The request, signed with the account that buys and checked with its on-chain key, as the agent will check it. */
async function requestBody(
  buyer: Pick<UnifiedAccount, "evm" | "pqc">, o: DemoOrder, steps: Pick<DemoOrderSteps, "chainId" | "readKey">, log: (line: string) => void,
): Promise<RequestBody> {
  const body = { v: 1 as const, serviceId: o.serviceId ?? 0, input: o.input };
  if (o.unsigned) {
    log("request: unsigned (--unsigned)");
    return body;
  }
  const text = requestText({ buyer: buyer.evm, vault: o.vault, serviceId: body.serviceId, input: body.input });
  const auth = signText({ chainId: steps.chainId, secretKey: buyer.pqc.secretKey, signer: buyer.evm, text });
  const readKey: KeyReader = (address) => steps.readKey(address).catch(() => { throw new KeyUnreadable(); });
  const result = await checkAuth({ chainId: steps.chainId, text, signer: buyer.evm, auth, readKey }).catch((e: Error) => {
    throw new Error(`${e.message}; nothing was sent or paid`);
  });
  if (result !== "valid") throw new Error("the signature does not match the buyer's on-chain ML-DSA-87 key; nothing was sent or paid");
  log("request: signed, and checked with the buyer's on-chain ML-DSA-87 key");
  return { ...body, auth };
}

/** Builds and checks the request first, then seals it to the business spender, posts it and pays. A failure stops before payment. */
export async function placeOrder(
  buyer: Pick<UnifiedAccount, "evm" | "pqc">, o: DemoOrder, steps: DemoOrderSteps, log: (line: string) => void,
): Promise<{ orderId: string }> {
  const body = await requestBody(buyer, o, steps, log);
  const price = await steps.price(body.serviceId);
  const recipient = await steps.recipient(o.spender);
  if (!recipient) throw new Error("the business spender has no ML-KEM key on chain; run seal-keys first");
  const text = sealRequest({ body, vault: o.vault, recipient, chainId: steps.chainId });
  const hash = await steps.post(text);
  if (hash.toLowerCase() !== envelopeHash(text).toLowerCase()) throw new Error("the backend hash differs from the local envelope hash");
  return steps.pay({ serviceId: body.serviceId, price, hash: hash as Hex });
}

/** The live steps: the testnet and the backend. `pay` opens a window, approves the price and buys. */
function liveSteps(buyer: UnifiedAccount, apiUrl: string, vaultAddress: string, log: (line: string) => void): DemoOrderSteps {
  const vault = vaultAddress as Hex;
  const pub = publicClientFor(TESTNET.evm);
  return {
    chainId: TESTNET.chainId,
    readKey: createKeyReader({ rest: TESTNET.rest }),
    price: async (serviceId) =>
      (await pub.readContract({ address: vault, abi: VAULT_ABI, functionName: "servicePrice", args: [BigInt(serviceId)] })) as bigint,
    recipient: createRecipientResolver({ rest: TESTNET.rest, chainId: TESTNET.chainId, card: (qor) => fetchCard(apiUrl, qor) }),
    async post(text) {
      const res = await fetch(`${apiUrl}/v1/envelopes`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "request", body: text }), signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`posting the request failed: HTTP ${res.status} ${await res.text()}`);
      return ((await res.json()) as { hash: string }).hash;
    },
    async pay({ serviceId, price, hash }) {
      const windowTx = await ensureWindow(buyer, [FUSD_ADDRESS, vault], BUYER_WINDOW);
      if (windowTx) log(`window tx ${windowTx}`);
      const wallet = walletFor(buyer.privateKey as Hex, TESTNET.evm);
      const send = async (to: Hex, data: Hex) => {
        const tx = await wallet.sendTransaction({ account: wallet.account!, chain: wallet.chain, to, data });
        const receipt = await pub.waitForTransactionReceipt({ hash: tx });
        if (receipt.status !== "success") throw new Error(`reverted: ${tx}`);
        return { hash: tx, logs: receipt.logs };
      };
      const allowance = (await pub.readContract({ address: FUSD_ADDRESS, abi: ERC20_ABI, functionName: "allowance", args: [buyer.evm as Hex, vault] })) as bigint;
      if (allowance < price) {
        const approve = await send(FUSD_ADDRESS, encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [vault, price] }));
        log(`approve tx ${approve.hash}`);
      }
      const bought = await send(vault, encodeFunctionData({ abi: VAULT_ABI, functionName: "buy", args: [BigInt(serviceId), hash] }));
      log(`buy tx ${bought.hash}`);
      for (const l of bought.logs) {
        if (l.address.toLowerCase() !== vault.toLowerCase()) continue;
        try {
          const ev = decodeEventLog({ abi: VAULT_EVENTS, data: l.data, topics: l.topics });
          if (ev.eventName === "OrderPlaced") return { orderId: ev.args.orderId.toString() };
        } catch {
          // another event
        }
      }
      throw new Error(`no OrderPlaced event in ${bought.hash}`);
    },
  };
}

/** Places a live order as the demo buyer, the account whose ML-DSA key `demo-buyer init` registers. */
export async function placeDemoOrder(ks: Keystore, apiUrl: string, o: DemoOrder, log: (line: string) => void): Promise<{ orderId: string }> {
  const buyer = await loadAccount(ks, DEMO_BUYER);
  return placeOrder(buyer, o, liveSteps(buyer, apiUrl, o.vault, log), log);
}

/** Reads the order from the backend, fetches the delivered envelope and opens it with the buyer keys. */
export async function readDemoReport(ks: Keystore, apiUrl: string, o: { vault: string; orderId: string }): Promise<unknown> {
  const r = await fetch(`${apiUrl}/v1/orders?vault=${o.vault}`, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`order lookup failed: HTTP ${r.status}`);
  const order = ((await r.json()) as (Order & { status: string; envelopeHash: string | null })[]).find((x) => x.orderId === o.orderId);
  if (!order) throw new Error(`order ${o.orderId} not found`);
  if (!order.envelopeHash) throw new Error(`order ${o.orderId} has no report yet (status ${order.status})`);
  const e = await fetch(`${apiUrl}/v1/envelopes/${order.envelopeHash}`, { signal: AbortSignal.timeout(20_000) });
  if (!e.ok) throw new Error(`report fetch failed: HTTP ${e.status}`);
  const { body } = (await e.json()) as { body: string };
  if (envelopeHash(body).toLowerCase() !== order.envelopeHash.toLowerCase()) throw new Error("the report does not match the delivered hash");
  return openReport({ text: body, vault: o.vault, orderId: o.orderId, keys: buyerSealKeys(ks), chainId: TESTNET.chainId });
}
