import { publicClient, restUrl } from "@/lib/chain";
import { env } from "@/lib/env";

type Hex = `0x${string}`;

/** `unchecked` only means that the delivery transaction or the key could not be read from the chain; it can be tried again. */
export type SignatureResult = "valid" | "missing" | "invalid" | "unchecked";

/** The shared client retries a slow read several times, so the check stops waiting on its own. The key reader has its own limit. */
export const TX_READ_LIMIT_MS = 10_000;

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

function withLimit<T>(read: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error("The read took too long.")), ms);
  });
  return Promise.race([read, limit]).finally(() => clearTimeout(timer));
}

/** An `auth` of its own on a JSON object; null and undefined count as absent, as in checkAuth. */
const isSigned = (report: unknown): report is Record<string, unknown> =>
  typeof report === "object" && report !== null && !Array.isArray(report) && Object.hasOwn(report, "auth") && (report as Record<string, unknown>).auth != null;

/** Who sent the delivery transaction and to which contract. Throws when the chain does not answer with a sender. */
async function readDeliveryTx(hash: Hex): Promise<{ from: string; to: string | null }> {
  const tx = await withLimit(publicClient.getTransaction({ hash }), TX_READ_LIMIT_MS);
  if (!ADDRESS.test(tx?.from)) throw new Error("The transaction could not be read.");
  return { from: tx.from, to: tx.to };
}

/**
 * Checks the signature of an opened report. `report` is the value exactly as it was unsealed, never the parsed one:
 * parsing fills defaults and drops fields, which changes the digest. Only the vault's operator can deliver, so the
 * signer is the sender of the delivery transaction, and never a name in the report or in the backend.
 */
export async function checkReportSignature(o: { vault: Hex; orderId: string; report: unknown; deliveredTx: Hex }): Promise<SignatureResult> {
  const { report } = o;
  if (!isSigned(report)) return "missing";
  // The signing code is large; it loads when a signed report is opened, not with the page.
  const { checkAuth, createKeyReader, reportDigest, reportText } = await import("@qredit/qore/signed");

  let text: string;
  try {
    text = reportText({ vault: o.vault, orderId: o.orderId, reportHash: reportDigest(report) });
  } catch {
    return "invalid";
  }

  let tx: { from: string; to: string | null };
  try {
    tx = await readDeliveryTx(o.deliveredTx);
  } catch {
    return "unchecked";
  }
  if (tx.to?.toLowerCase() !== o.vault.toLowerCase()) return "invalid";

  try {
    return await checkAuth({ chainId: env.chainId, text, signer: tx.from, auth: report.auth, readKey: createKeyReader({ rest: restUrl() }) });
  } catch {
    // checkAuth throws only when the key could not be read.
    return "unchecked";
  }
}
