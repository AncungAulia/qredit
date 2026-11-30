import { createKeyReader, hexToQor, publicClientFor, TESTNET, VAULT_ABI, VAULT_STATE } from "@qredit/qore";
import { loadEngineConfig, requireAgentConfig, type AgentConfig } from "../config.ts";
import type { Keystore } from "../keystore.ts";
import { healthPort, startHealthServer } from "../health.ts";
import { loadSupplierAddresses, runtimeKeystore } from "../runtime-keys.ts";
import { SERVICES } from "../services/index.ts";
import { agentKey } from "../setup/accounts.ts";
import { loadCatalog } from "../setup/businesses.ts";
import { readDeployments } from "../setup/deployments.ts";
import { chainPayments } from "../suppliers/app.ts";
import { createApi } from "./api.ts";
import { createOperator, createSpenderSigner, createVaultReader } from "./chain.ts";
import { createOpenRouterLlm } from "./llm.ts";
import { handleOrder, type BusinessRuntime, type Outcome, type PipelineDeps } from "./pipeline.ts";
import { createRecipientResolver } from "./recipient.ts";
import { everyMs, settleDue } from "./settle.ts";
import { loadSealKeys } from "./seal.ts";
import { SIGNATURE_TIMING } from "./signatures.ts";
import { createSuppliersClient } from "./suppliers-client.ts";
import type { Order, Prices } from "./types.ts";
import type { Hex } from "viem";

const detail = (e: unknown) => (e instanceof Error ? e.message : String(e));
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Claims one order at a time across all vaults and serves it; one failure never stops the loop. Exits when `signal` aborts. */
export async function runLoop(o: {
  businesses: BusinessRuntime[];
  deps: PipelineDeps;
  pollMs: number;
  signal: AbortSignal;
  claim: (vaults: string[]) => Promise<Order | null>;
  handle?: (order: Order, biz: BusinessRuntime, deps: PipelineDeps) => Promise<Outcome>;
  sleep?: (ms: number) => Promise<void>;
  /** Called at the start of every loop iteration (liveness). */
  onTick?: () => void;
  /** Called when no order was claimed, before sleeping (background work such as settling reviews). */
  onIdle?: () => Promise<void>;
}): Promise<void> {
  const handle = o.handle ?? handleOrder;
  const sleep = o.sleep ?? defaultSleep;
  const byVault = new Map(o.businesses.map((b) => [b.vault.toLowerCase(), b]));
  const vaults = o.businesses.map((b) => b.vault);
  while (!o.signal.aborted) {
    o.onTick?.();
    let order: Order | null = null;
    try {
      order = await o.claim(vaults);
    } catch (e) {
      o.deps.log(`claim failed: ${detail(e)}`);
    }
    if (!order) {
      if (o.signal.aborted) break;
      try {
        await o.onIdle?.();
      } catch (e) {
        o.deps.log(`idle work failed: ${detail(e)}`);
      }
      await sleep(o.pollMs);
      continue;
    }
    const biz = byVault.get(order.vault.toLowerCase());
    if (!biz) {
      o.deps.log(`order ${order.orderId}: unknown vault ${order.vault}; skipped`);
      continue;
    }
    o.deps.log(`order ${order.orderId} (${biz.slug}): claimed`);
    try {
      const out = await handle(order, biz, o.deps);
      o.deps.log(`order ${order.orderId} (${biz.slug}): ${out.status}${out.code ? ` code ${out.code}` : ""}${out.tx ? ` tx ${out.tx}` : ""}${out.reason ? ` (${out.reason})` : ""}`);
    } catch (e) {
      o.deps.log(`order ${order.orderId} (${biz.slug}): handler threw: ${detail(e)}`);
    }
  }
}

const SETTLE_EVERY_MS = 60_000;
/** Ended vaults are served too, so their open orders finish and their reviews settle (a settlement after the end pays lenders). */
const SERVING = new Set<number>([VAULT_STATE.Active, VAULT_STATE.Trapped, VAULT_STATE.Repaid, VAULT_STATE.Defaulted, VAULT_STATE.Closed]);

const defaultLog = (line: string) => console.log(`[agent ${new Date().toISOString()}] ${line}`);

/** One operator per vault. `sender` uses the same lookup as `deliver`, so it is always the account that delivers. */
export function routeOperators(operators: ReadonlyMap<string, PipelineDeps["operator"]>): PipelineDeps["operator"] {
  const of = (vault: string) => operators.get(vault.toLowerCase())!;
  return {
    sender: (vault) => of(vault).sender(vault),
    deliver: (vault, ...rest) => of(vault).deliver(vault, ...rest),
    decline: (vault, ...rest) => of(vault).decline(vault, ...rest),
    settle: (vault, ...rest) => of(vault).settle(vault, ...rest),
  };
}

/** What the pipeline needs to check signatures; logs whether requests must be signed. */
export function signatureDeps(
  cfg: Pick<AgentConfig, "REQUIRE_SIGNED_REQUESTS">, log: (line: string) => void, keyReader: typeof createKeyReader = createKeyReader,
): Pick<PipelineDeps, "readKey" | "requireSignedRequests"> {
  log(`signed requests: ${cfg.REQUIRE_SIGNED_REQUESTS ? "required" : "optional"}`);
  return {
    readKey: keyReader({ rest: TESTNET.rest, timeoutMs: SIGNATURE_TIMING.keyReadMs }),
    requireSignedRequests: cfg.REQUIRE_SIGNED_REQUESTS,
  };
}

/** Builds everything the loop needs (keys, vaults, clients) without starting it; keys come from `ks` only. */
export async function buildRuntime(cfg: AgentConfig, ks: Keystore, log: (line: string) => void = defaultLog): Promise<{ runtimes: BusinessRuntime[]; deps: PipelineDeps; api: ReturnType<typeof createApi> }> {
  const client = publicClientFor(TESTNET.evm);
  const api = createApi({ url: cfg.API_URL, token: cfg.ENGINE_TOKEN });
  const relayer = await api.relayer();
  const { suppliers: catalog, businesses: businessParams } = loadCatalog();
  const prices = Object.fromEntries(Object.entries(catalog).map(([r, s]) => [r, BigInt(s.priceUnits)])) as Prices;
  const supplierAddress = loadSupplierAddresses();

  const deployments = readDeployments();
  const runtimes: BusinessRuntime[] = [];
  const signers = new Map<string, ReturnType<typeof createSpenderSigner>>();
  const operators = new Map<string, ReturnType<typeof createOperator>>();
  for (const d of Object.values(deployments)) {
    const service = SERVICES[d.slug];
    if (!service) { log(`${d.slug}: no service module; skipped`); continue; }
    const state = Number(await client.readContract({ address: d.vault as Hex, abi: VAULT_ABI, functionName: "state" }));
    if (!SERVING.has(state)) { log(`${d.slug}: vault state ${state} is not serving orders; skipped`); continue; }
    const spenderQor = hexToQor(d.spender);
    const ag = agentKey(ks, d.slug);
    signers.set(d.vault.toLowerCase(), createSpenderSigner({ agentSecret: ag.secret, spenderQor, relayer, net: TESTNET }));
    operators.set(d.vault.toLowerCase(), createOperator({ privateKey: ks.read(`${d.slug}-operator`).privateKey as Hex, evm: TESTNET.evm }));
    runtimes.push({
      slug: d.slug, vault: d.vault, spenderQor, service,
      servicePrices: businessParams.find((b) => b.slug === d.slug)!.services.map((x) => BigInt(x.priceUnits)), sealKeys: loadSealKeys(ks, d.slug), supplierAddress,
    });
    log(`${d.slug}: serving vault ${d.vault}`);
  }
  if (runtimes.length === 0) throw new Error("no business vault is serving orders");

  const startBlockOf = new Map(Object.values(deployments).map((d) => [d.vault.toLowerCase(), d.startBlock]));
  const payments = chainPayments(client, { rest: TESTNET.rest, relayer });
  const base = {
    api, vaults: createVaultReader(client), suppliers: createSuppliersClient({ url: cfg.SUPPLIERS_URL }), llm: createOpenRouterLlm(cfg),
    prices, chainId: TESTNET.chainId, log, ...signatureDeps(cfg, log),
    resolveBuyer: createRecipientResolver({ rest: TESTNET.rest, chainId: TESTNET.chainId, card: (qor) => api.card(qor) }),
    paidOnChain: (vault: string, orderId: string, supplier: string) => payments.paid(vault, orderId, supplier, startBlockOf.get(vault.toLowerCase()) ?? 0),
  };
  // Signer and operator belong to one business each; the pipeline gets them through per-vault routing.
  const deps: PipelineDeps = {
    ...base,
    signer: { payRequest: (vault, ...rest) => signers.get(vault.toLowerCase())!.payRequest(vault, ...rest) },
    operator: routeOperators(operators),
  };
  return { runtimes, deps, api };
}

async function main(): Promise<void> {
  const cfg = requireAgentConfig(loadEngineConfig());
  const log = defaultLog;
  const { runtimes, deps, api } = await buildRuntime(cfg, runtimeKeystore(process.env, cfg.KEYS_DIR), log);

  let lastLoopAt: Date | null = null;
  const port = healthPort();
  if (port !== undefined) log(`health on :${startHealthServer({ port, lastLoopAt: () => lastLoopAt }).port}`);

  const ctl = new AbortController();
  for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => { log(`${sig}: stopping after the current step`); ctl.abort(); });
  log(`running for ${runtimes.length} business(es)`);
  const vaults = runtimes.map((r) => r.vault);
  const settleTick = everyMs(async () => {
    await settleDue(vaults, {
      inReview: (v) => api.inReview(v), settle: (v, id) => deps.operator.settle(v, id),
      now: () => Math.floor(Date.now() / 1000), log,
    });
  }, SETTLE_EVERY_MS);
  await runLoop({
    businesses: runtimes, deps, pollMs: cfg.AGENT_POLL_MS, signal: ctl.signal, claim: (v) => api.claim(v),
    onTick: () => { lastLoopAt = new Date(); }, onIdle: settleTick,
  });
  log("stopped");
}

if (import.meta.main) {
  main().catch((e) => { console.error(detail(e)); process.exit(1); });
}
