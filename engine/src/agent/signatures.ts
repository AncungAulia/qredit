import { checkAuth, requestText, type AuthResult, type createKeyReader } from "@qredit/qore";
import { withRetries } from "./bounded.ts";

/** Reads the proven on-chain ML-DSA-87 key of an account; null when it has none, and throws when the chain cannot be read. */
export type KeyReader = ReturnType<typeof createKeyReader>;

export type SignatureTiming = {
  /** Attempts in total for each key read. */
  attempts: number;
  /** Wait between two attempts. */
  waitMs: number;
  /** Time limit of one key read. */
  keyReadMs: number;
};
/** A request check takes at most 3 x 4 s + 2 x 0.5 s = 13 s. */
export const SIGNATURE_TIMING: SignatureTiming = { attempts: 3, waitMs: 500, keyReadMs: 4000 };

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
