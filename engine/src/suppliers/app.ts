import { Hono } from "hono";
import type { PublicClient } from "viem";
import { LOG_CHUNK_BLOCKS, relayedPayments, scanChunked, SUPPLIER_PAID_EVENT, VAULT_ABI } from "@qredit/qore";
import { withRetries, withTimeout } from "../agent/bounded.ts";
import type { SupplierRole } from "../setup/businesses.ts";

export interface PaymentSource {
  paid(vault: string, orderId: string, supplier: string, startBlock: number): Promise<bigint>;
}

type Entry = { name: string; priceUnits: string; address: string };
/** Qredit vaults the supplier serves, keyed by lowercase address. */
export type VaultAllowList = Map<string, { startBlock: number }>;

/** uint256 has at most 78 decimal digits. */
const ORDER_ID = /^[0-9]{1,78}$/;
const HEX_ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export function createSupplierApp(deps: {
  payments: PaymentSource;
  vaults: VaultAllowList;
  catalog: Record<SupplierRole, Entry>;
  data: Record<SupplierRole, (query: Record<string, string>) => Promise<unknown>>;
}): Hono {
  const app = new Hono();
  app.get("/health", (c) => c.json({ ok: true }));
  app.get("/v1/:role", async (c) => {
    const role = c.req.param("role");
    if (!Object.hasOwn(deps.catalog, role)) return c.json({ error: "unknown supplier" }, 404);
    const entry = deps.catalog[role as SupplierRole];
    const q = c.req.query();
    if (!HEX_ADDRESS.test(q.vault ?? "") || !ORDER_ID.test(q.orderId ?? "")) return c.json({ error: "vault and orderId are required" }, 400);
    const vault = deps.vaults.get(q.vault.toLowerCase());
    if (!vault) return c.json({ error: "unknown vault" }, 404);
    let paid: bigint;
    try {
      paid = await deps.payments.paid(q.vault.toLowerCase(), q.orderId, entry.address.toLowerCase(), vault.startBlock);
    } catch (e) {
      console.error(`[suppliers] payment check failed: ${(e as Error).message}`);
      return c.json({ error: "payment check unavailable" }, 503);
    }
    if (paid < BigInt(entry.priceUnits)) return c.json({ error: "payment required", priceUnits: entry.priceUnits, payTo: entry.address }, 402);
    try {
      return c.json({ supplier: entry.name, data: await deps.data[role as SupplierRole](q) });
    } catch (e) {
      const message = (e as Error).message;
      if (message.startsWith("invalid") || message.endsWith("required")) return c.json({ error: message }, 400);
      console.error(`[suppliers] ${role} data failed: ${message}`);
      return c.json({ error: "data source unavailable" }, 503);
    }
  });
  return app;
}

export type PaymentTiming = {
  /** Attempts of one chain read, the first one included. */
  attempts: number;
  /** Time limit of one attempt. */
  attemptMs: number;
  /** Wait between two attempts of a read. */
  waitMs: number;
  /** Time limit of the whole check. */
  totalMs: number;
};

/** The whole check ends well before the 120 s after which the suppliers' server closes an idle connection. */
export const PAYMENT_TIMING: PaymentTiming = { attempts: 3, attemptMs: 15_000, waitMs: 1_000, totalMs: 60_000 };

type Read = <T>(work: () => Promise<T>) => Promise<T>;

/** The time of the block an order was placed in: `buy` sets the deadline to that time plus `orderTtl`, which never changes. */
async function placedAt(client: PublicClient, read: Read, vault: `0x${string}`, orderId: bigint): Promise<bigint> {
  const contract = { address: vault, abi: VAULT_ABI } as const;
  const deadline = await read(async () => {
    const [, , value] = await client.readContract({ ...contract, functionName: "orders", args: [orderId] });
    if (value === 0n) throw new Error("the node does not know this order");
    return value;
  });
  return deadline - (await read(() => client.readContract({ ...contract, functionName: "orderTtl" })));
}

/**
 * The blocks that can hold a payment of an order: `paySupplier` needs the order to be open, so none comes before the
 * order. The search steps back from the head, each step twice as long, to a block that is strictly earlier than the
 * order (blocks can share a second). The cost depends on the age of the order, not on the age of the vault.
 */
async function paymentBlocks(client: PublicClient, read: Read, placed: bigint, startBlock: number): Promise<[from: number, head: number]> {
  const latest = await read(async () => {
    const block = await client.getBlock();
    if (block.timestamp < placed) throw new Error("the node is behind this order");
    return block;
  });
  const head = Number(latest.number);
  let from = head;
  let time = latest.timestamp;
  for (let step = LOG_CHUNK_BLOCKS; from > startBlock && time >= placed; step *= 2) {
    from = Math.max(startBlock, from - step);
    const blockNumber = BigInt(from);
    time = (await read(() => client.getBlock({ blockNumber }))).timestamp;
  }
  return [from, head];
}

/**
 * Sum of what the vault paid this supplier for this order: SupplierPaid logs (direct EVM calls) plus payments the relayer
 * forwarded as abstract-account executions, which emit no EVM logs and are read from the tx index. Only blocks that can
 * hold a payment of this order are read. Each read is tried again on its own; when one keeps failing, or the whole check
 * takes too long, it throws: an unreadable chain never means unpaid.
 */
export function chainPayments(
  client: PublicClient, relayed?: { rest: string; relayer: string; fetch?: typeof fetch }, timing: PaymentTiming = PAYMENT_TIMING,
): PaymentSource {
  async function sum(read: Read, vault: `0x${string}`, orderId: bigint, supplier: `0x${string}`, startBlock: number): Promise<bigint> {
    const [from, head] = await paymentBlocks(client, read, await placedAt(client, read, vault, orderId), startBlock);
    const logs = await scanChunked(from, head, (fromBlock, toBlock) =>
      read(() => client.getLogs({ address: vault, event: SUPPLIER_PAID_EVENT[0], args: { supplier, orderId }, fromBlock, toBlock })),
    );
    const fromLogs = logs.reduce((total, l) => total + (l.args.amount ?? 0n), 0n);
    if (!relayed) return fromLogs;
    const viaRelay = await read(() => relayedPayments({ ...relayed, vault, orderId, supplier, minHeight: from }));
    return viaRelay.reduce((total, p) => total + p.amount, fromLogs);
  }
  return {
    async paid(vault, orderId, supplier, startBlock) {
      const stop = new AbortController();
      const read: Read = (work) => withRetries(work, { ...timing, signal: stop.signal });
      try {
        return await withTimeout(() => sum(read, vault as `0x${string}`, BigInt(orderId), supplier as `0x${string}`, startBlock), timing.totalMs);
      } finally {
        stop.abort(); // After the total limit, no further read starts.
      }
    },
  };
}
