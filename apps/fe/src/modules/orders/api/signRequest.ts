import type { MessageAuth } from "@qredit/qore/signed";
import { restUrl } from "@/lib/chain";
import { env } from "@/lib/env";
import type { WalletSession } from "@/modules/wallet/session";
import { testWalletOf, TxFailed } from "@/modules/wallet/signer";

type Hex = `0x${string}`;

export const NOT_SIGNED_SENTENCE =
  "The request could not be signed with this wallet's registered key. Nothing was paid; please check the wallet setup and try again.";
export const KEY_UNREADABLE_SENTENCE = "The wallet's registered key could not be checked. Nothing was paid; please try again.";

/** One key read ends within this time even when the network ignores the abort of the key reader (which has its own limit). */
export const KEY_READ_LIMIT_MS = 10_000;

class KeyReadFailed extends Error {}

function withLimit<T>(read: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error("The read took too long.")), ms);
  });
  return Promise.race([read, limit]).finally(() => clearTimeout(timer));
}

/**
 * Signs the request of one order with the ML-DSA-87 key of the test wallet that will send the buy, and checks the
 * signature with the key that account has on chain, exactly as the agent will. It returns only a valid signature.
 * The key never leaves this function. Every failure is thrown before anything is posted or paid: a sentence for a
 * key that is missing or does not match, a sentence for a chain that could not be read, and a plain error for the rest
 * (the caller words it). The signing code is large; it loads here, when an order is placed, not with the page.
 */
export async function signRequest(o: { session: WalletSession; buyer: Hex; vault: Hex; serviceId: number; input: string }): Promise<MessageAuth> {
  const wallet = testWalletOf(o.session);
  // The key that signs must belong to the account that sends the buy; QoreX is never asked to sign.
  if (!wallet || wallet.account?.evm?.toLowerCase() !== o.buyer.toLowerCase()) throw new TxFailed(null, NOT_SIGNED_SENTENCE);
  const { checkAuth, createKeyReader, requestText, signText } = await import("@qredit/qore/signed");
  const text = requestText({ buyer: o.buyer, vault: o.vault, serviceId: o.serviceId, input: o.input });
  const auth = signText({ chainId: env.chainId, secretKey: wallet.account.pqc.secretKey, signer: o.buyer, text });
  const read = createKeyReader({ rest: restUrl() });
  let result: Awaited<ReturnType<typeof checkAuth>>;
  try {
    result = await checkAuth({
      chainId: env.chainId,
      text,
      signer: o.buyer,
      auth,
      readKey: async (address) => {
        try {
          return await withLimit(read(address), KEY_READ_LIMIT_MS);
        } catch {
          throw new KeyReadFailed();
        }
      },
    });
  } catch (e) {
    throw e instanceof KeyReadFailed ? new TxFailed(null, KEY_UNREADABLE_SENTENCE) : new Error("The request could not be checked.");
  }
  if (result !== "valid") throw new TxFailed(null, NOT_SIGNED_SENTENCE);
  return auth;
}
