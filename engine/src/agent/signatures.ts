import { checkAuth, reportDigest, reportText, requestText, type AuthResult, type createKeyReader, type MessageAuth } from "@qredit/qore";
import { ApiError, SIGN_TIMEOUT_MS, UnreadableReply, type SignReportRequest } from "./api.ts";
import { TimedOut, withRetries, withTimeout } from "./bounded.ts";

/** Reads the proven on-chain ML-DSA-87 key of an account; null when it has none, and throws when the chain cannot be read. */
export type KeyReader = ReturnType<typeof createKeyReader>;

export type SignatureTiming = {
  /** Attempts in total for each key read and for signing. */
  attempts: number;
  /** Wait between two attempts. */
  waitMs: number;
  /** Time limit of one key read. */
  keyReadMs: number;
  /** Time limit of one signing call to the API. */
  signMs: number;
  /** Limit of the whole report signing step: the calls, the waits and the key reads. */
  budgetMs: number;
  /** Limit of the whole cost probe before a decline for the request's signature. */
  costProbeMs: number;
};
/** A request check takes at most 3 x 4 s + 2 x 0.5 s = 13 s; report signing ends with its budget. */
export const SIGNATURE_TIMING: SignatureTiming = { attempts: 3, waitMs: 500, keyReadMs: 4000, signMs: SIGN_TIMEOUT_MS, budgetMs: 15_000, costProbeMs: 10_000 };
/**
 * Time that must be left for sealing, storing and delivering after a signing step that used its whole budget. It equals
 * the pipeline's expiry margin: storing can take 30 s (the API timeout), and the rest covers the delivery transaction,
 * its block and the difference between this clock and the chain's. The vault refuses a delivery after the deadline.
 */
export const DELIVERY_MARGIN_S = 60;

/** The key could not be read. The message is fixed, because the cause can hold a URL or an address. */
export class KeyUnreadable extends Error {
  constructor() {
    super("the on-chain key could not be read");
  }
}

/** The reader with a time limit for each attempt and a few attempts in total. It throws only `KeyUnreadable`. */
function patientReader(readKey: KeyReader, t: SignatureTiming, signal?: AbortSignal): KeyReader {
  return async (address) => {
    try {
      return await withRetries(() => readKey(address), { attempts: t.attempts, waitMs: t.waitMs, attemptMs: t.keyReadMs, signal });
    } catch {
      throw new KeyUnreadable();
    }
  };
}

/**
 * Checks the signature of an opened request. The buyer and the vault are the ones the vault's order gives; only the
 * service and the input come from the request. Throws `KeyUnreadable` when there is a signature but no key to check it with.
 */
export function checkRequestSignature(o: {
  chainId: string; order: { buyer: string; vault: string }; request: { serviceId: number; input: string; auth?: unknown };
  readKey: KeyReader; timing?: Partial<SignatureTiming>;
}): Promise<AuthResult> {
  const { buyer, vault } = o.order;
  const { serviceId, input, auth } = o.request;
  return checkAuth({
    chainId: o.chainId, text: requestText({ buyer, vault, serviceId, input }), signer: buyer, auth,
    readKey: patientReader(o.readKey, { ...SIGNATURE_TIMING, ...o.timing }),
  });
}

/** Why a report goes out without a signature. These fixed texts are the only detail that is logged. */
export type UnsignedReason =
  | "too little time" | "signing refused" | "signing unavailable" | "unreadable reply" | "signature not valid"
  | "operator key unreadable" | "out of time" | "unexpected error";
export type SignedReport = { auth: MessageAuth } | { auth: null; reason: UnsignedReason };

class Unsigned extends Error {
  constructor(readonly reason: UnsignedReason) {
    super(reason);
  }
}

/** Network errors, timeouts and 5xx are tried again. A 4xx or an unreadable reply would only repeat itself. */
const isTemporary = (e: unknown): boolean => !(e instanceof UnreadableReply) && !(e instanceof ApiError && e.status < 500);

function whyNotSigned(e: unknown): UnsignedReason {
  if (e instanceof UnreadableReply) return "unreadable reply";
  return isTemporary(e) ? "signing unavailable" : "signing refused";
}

type ReportToSign = {
  chainId: string; order: { vault: string; orderId: string; deadline: number };
  /** The complete report, without `auth`: exactly the object that is sealed. */
  report: Record<string, unknown>;
  requestSignature: (r: SignReportRequest) => Promise<MessageAuth>;
  /** The account that will send the delivery, taken from its signer; the API's answer never decides it. */
  sender: () => string;
  readKey: KeyReader;
  /** Unix seconds: the clock that the order's deadline is checked with. */
  now: () => number;
  timing?: Partial<SignatureTiming>;
};

async function signAndVerify(o: ReportToSign, t: SignatureTiming, signal: AbortSignal): Promise<MessageAuth> {
  const { vault, orderId } = o.order;
  const signer = o.sender();
  const asked: SignReportRequest = { vault, orderId, reportHash: reportDigest(o.report) };
  const auth = await withRetries(() => o.requestSignature(asked), {
    attempts: t.attempts, waitMs: t.waitMs, attemptMs: t.signMs, retryable: isTemporary, signal,
  }).catch((e) => { throw new Unsigned(whyNotSigned(e)); });
  const result = await checkAuth({ chainId: o.chainId, text: reportText(asked), signer, auth, readKey: patientReader(o.readKey, t, signal) });
  if (result !== "valid") throw new Unsigned("signature not valid");
  return auth;
}

/**
 * Asks the API to sign a report and returns the signature only after checking it against the on-chain key of the account
 * that will deliver. It never throws. It ends within `budgetMs` even if a call never settles, but a timer cannot interrupt
 * synchronous work: hashing, or checking a signature, can run a little past the limit. After the
 * limit nothing new starts and late results are ignored. It does not start when a full budget could leave less than `DELIVERY_MARGIN_S`.
 */
export async function signReport(o: ReportToSign): Promise<SignedReport> {
  const t = { ...SIGNATURE_TIMING, ...o.timing };
  const budget = new AbortController();
  try {
    // `now` is in whole seconds, so up to one more second may have passed: an exact fit is already too late.
    if (o.order.deadline - o.now() <= DELIVERY_MARGIN_S + t.budgetMs / 1000) return { auth: null, reason: "too little time" };
    return { auth: await withTimeout(() => signAndVerify(o, t, budget.signal), t.budgetMs) };
  } catch (e) {
    return { auth: null, reason: e instanceof Unsigned ? e.reason : e instanceof KeyUnreadable ? "operator key unreadable" : e instanceof TimedOut ? "out of time" : "unexpected error" };
  } finally {
    budget.abort();
  }
}
