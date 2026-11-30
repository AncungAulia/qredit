import type { PublicClient } from "viem";
import { checkAuth, LOAN_VAULT_ABI, reportText, signText, type MessageAuth } from "@qredit/qore";
import type { Business } from "../db/store/businesses.ts";
import type { Order } from "../db/store/orders.ts";
import { findLiveVault } from "./live-vaults.ts";

/** The request is refused for a reason the caller can act on. The message is fixed and carries no internal detail. */
export class ReportSignRejected extends Error {}
/** The chain could not be read. Temporary: the caller may try again. */
export class ReportSignUnavailable extends Error {}
/** An internal failure that has already been logged (one line, no detail). The route answers a generic 500 without the app-wide handler. */
export class ReportSignInternal extends Error {}

export type ReportSignRequest = { vault: string; orderId: string; reportHash: string };
export type SignReport = (r: ReportSignRequest) => Promise<MessageAuth>;

/** The part of an account the signer uses: its address and its ML-DSA-87 key pair. */
export type HeldAccount = { evm: string; pqc: { publicKey: Uint8Array; secretKey: Uint8Array } };

/** The agent makes a few attempts with a short timeout, so the chain read must end well under 5 s. */
export const OPERATOR_READ_TIMEOUT_MS = 3000;

const MESSAGES = {
  "unknown-vault": "unknown or retired vault",
  "order-not-open": "the order is not open",
  "operator-not-held": "this business cannot be signed for",
  "chain-unavailable": "the vault could not be read; try again",
} as const;

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const lc = (s: string) => s.toLowerCase();

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Signs the report of an order with the ML-DSA-87 key of the vault's operator. The caller names the vault, the order and
 * the hash of the report; the text that is signed is built here and nothing else can be signed.
 *
 * The operator is read from the vault on chain, never from the database, so a rotation the watcher has not seen yet cannot
 * make the wrong key sign. The database only says which orders exist and whether they are still open. It can lag, so an
 * order that has just been settled may still look claimed. That is harmless: the contract refuses a second delivery, and
 * this call has no side effects, so it can be repeated.
 */
export function createReportSigner(deps: {
  chainId: string;
  vaults: () => Promise<Business[]>;
  order: (vault: string, orderId: string) => Promise<Order | null>;
  /** The vault's `operator()` read from the chain. */
  readOperator: (vault: string) => Promise<string>;
  /** The operator accounts the backend holds. */
  operators: HeldAccount[];
  /** Addresses that must never sign (the relayer and the treasury), even if they appear in `operators`. Required, so it cannot be forgotten. */
  neverSign: string[];
  timeoutMs?: number;
  log?: (line: string) => void;
}): SignReport {
  const never = new Set(deps.neverSign.map(lc));
  const held = new Map(deps.operators.filter((a) => !never.has(lc(a.evm))).map((a) => [lc(a.evm), a] as const));
  const log = deps.log ?? ((line: string) => console.log(line));
  const timeoutMs = deps.timeoutMs ?? OPERATOR_READ_TIMEOUT_MS;

  return async (req) => {
    const vault = lc(req.vault);
    const reportHash = lc(req.reportHash) as `0x${string}`;
    // One line per request: the vault, the order and the result. Never the hash, the text, a signature or a key.
    const result = (r: string) => log(`[report-sign] vault=${vault} order=${req.orderId} result=${r}`);
    const refuse = (reason: keyof typeof MESSAGES): never => {
      result(reason);
      throw reason === "chain-unavailable" ? new ReportSignUnavailable(MESSAGES[reason]) : new ReportSignRejected(MESSAGES[reason]);
    };

    let order: Order | null;
    try {
      if (!findLiveVault(await deps.vaults(), vault)) return refuse("unknown-vault");
      order = await deps.order(vault, req.orderId);
    } catch (e) {
      if (e instanceof ReportSignRejected) throw e;
      result("db-unavailable"); // the database error may hold a connection string, so it is not kept
      throw new ReportSignInternal("report signing failed");
    }
    if (!order || (order.status !== "open" && order.status !== "claimed")) return refuse("order-not-open");

    let operator: string;
    try {
      operator = await withTimeout(deps.readOperator(vault), timeoutMs);
    } catch {
      return refuse("chain-unavailable"); // the error text may hold the rpc address, so it is not kept
    }
    if (!ADDRESS.test(operator)) return refuse("chain-unavailable");
    const account = held.get(lc(operator));
    if (!account) return refuse("operator-not-held");

    const text = reportText({ vault, orderId: req.orderId, reportHash });
    let auth: MessageAuth;
    try {
      auth = signText({ chainId: deps.chainId, secretKey: account.pqc.secretKey, signer: account.evm, text });
    } catch {
      result("sign-failed"); // the error may describe the key, so it is not kept
      throw new ReportSignInternal("report signing failed");
    }
    // A signature that does not verify with the account's own public key (local, no network) is never returned.
    const own = await checkAuth({ chainId: deps.chainId, text, signer: account.evm, auth, readKey: async () => account.pqc.publicKey });
    if (own !== "valid") {
      result("own-check-failed");
      throw new ReportSignInternal("report signature failed its own check");
    }
    result("signed");
    return auth;
  };
}

/** Reads `operator()` of a vault through a viem client. The client decides retries and timeout (see server.ts). */
export function viemOperatorReader(client: Pick<PublicClient, "readContract">): (vault: string) => Promise<string> {
  return async (vault) => {
    const operator = await client.readContract({ address: vault as `0x${string}`, abi: LOAN_VAULT_ABI, functionName: "operator" });
    return String(operator);
  };
}

/**
 * The signer as the server uses it. The relayer and treasury accounts are required and can never sign, even if one of them
 * appears in `operators`. Such an account is left out and one warning gives only how many were left out.
 */
export function reportSignerFor(deps: Omit<Parameters<typeof createReportSigner>[0], "neverSign"> & {
  relayer: { evm: string };
  treasury: { evm: string };
  warn?: (line: string) => void;
}): SignReport {
  const neverSign = [deps.relayer.evm, deps.treasury.evm];
  const never = new Set(neverSign.map(lc));
  const excluded = deps.operators.filter((a) => never.has(lc(a.evm))).length;
  if (excluded > 0) (deps.warn ?? ((line: string) => console.warn(line)))(`[report-sign] ${excluded} operator account(s) excluded from signing: same as the relayer or treasury`);
  return createReportSigner({ ...deps, neverSign });
}
