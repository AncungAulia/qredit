import { decodeFunctionData, encodeFunctionData, type Hex } from "viem";
import { LOAN_VAULT_ABI, ORDER_STATUS } from "@qredit/qore";
import type { Run } from "./smoke-run.ts";

/** LoanVault.Kind values used by the attacks. */
export const KIND = { LowerDailyCap: 2, Close: 8 } as const;
const ZERO = "0x0000000000000000000000000000000000000000" as const;

export type PolicyOrder = { kind: number; target: Hex; value: bigint; nonce: bigint; expiry: bigint };

/** A 65-byte ECDSA-style signature (r, s, v) of fixed junk: what a leaked classical owner key would produce, never an ML-DSA-87 signature. */
export const junkEcdsaSignature = (): Hex => `0x${"11".repeat(32)}${"22".repeat(32)}1b`;

/** An order with no target, for the kinds the attacks use; it expires `ttlSeconds` after `now`. */
export const policyOrder = (kind: number, nonce: bigint, now: bigint, ttlSeconds = 600n, value = 0n): PolicyOrder => ({
  kind, target: ZERO, value, nonce, expiry: now + ttlSeconds,
});

export const applyOrderCalldata = (order: PolicyOrder, sig: Hex): Hex =>
  encodeFunctionData({ abi: LOAN_VAULT_ABI, functionName: "applyOrder", args: [order, sig] } as never);

/** The order and signature inside the calldata of an earlier applyOrder; null when the input is another call. */
export function decodeApplyInput(input: Hex): { order: PolicyOrder; sig: Hex } | null {
  try {
    const d = decodeFunctionData({ abi: LOAN_VAULT_ABI, data: input });
    if (d.functionName !== "applyOrder") return null;
    const [order, sig] = d.args as unknown as [PolicyOrder, Hex];
    return { order, sig };
  } catch {
    return null;
  }
}

export type OrderRow = { id: bigint; status: number; reviewEnds: bigint };

/** The first order still in review (reviewEnds after `now`), so settling it must be refused; null when none. */
export const pickInReview = (rows: readonly OrderRow[], now: bigint): bigint | null =>
  rows.find((r) => r.status === ORDER_STATUS.InReview && r.reviewEnds > now)?.id ?? null;

export type AppliedLog = { blockNumber: bigint; logIndex: number; transactionHash: Hex };

/** The newest PolicyApplied log (by block, then log index); null when none exists. */
export const lastApplied = (logs: readonly AppliedLog[]): AppliedLog | null =>
  logs.reduce<AppliedLog | null>((best, l) =>
    !best || l.blockNumber > best.blockNumber || (l.blockNumber === best.blockNumber && l.logIndex > best.logIndex) ? l : best, null);

/** The status prefixes of a recorded outcome; only a REFUSED outcome (or a recorded hash) ends a step for good. */
export const outcome = {
  refused: (what: string) => `REFUSED ${what}`,
  skipped: (why: string) => `SKIPPED ${why}`,
  unexpected: (what: string) => `UNEXPECTED ${what}`,
};

/** Whether a step is finished in the record: a hash, or a refusal that really happened. Skips and surprises run again. */
export const isRecorded = (run: Run, key: string): boolean => !!run.txs[key] || !!run.refusals[key]?.startsWith("REFUSED ");

/** What a mined, reverted attack records next to its hash. */
export const revertedText = (errorName: string, status: string, block: bigint): string =>
  outcome.refused(`${errorName}; tx mined with status ${status === "reverted" ? 0 : 1} (${status}) in block ${block}`);

/** Offline proofs of the two attacks that need no chain step: the tests that already prove them. */
export const OFFLINE_EVIDENCE = [
  { attack: "outsider-reads-report (another key cannot open a sealed report)", tests: [
    "packages/qore/test/seal.test.ts: only the buyer opens the report, bound to vault and order",
    "apps/fe/src/test/modules/inbox/api/inbox.api.test.ts: openMyReport with the keys of another wallet is ReportUnreadable",
  ] },
  { attack: "swapped-envelope (an envelope whose hash is not the delivered one is refused)", tests: [
    "apps/fe/src/test/modules/inbox/api/inbox.api.test.ts: readDelivery refuses an envelope whose hash is not the one delivered on chain",
    "apps/fe/src/test/modules/inbox/api/inbox.api.test.ts: openMyReport with a hash mismatch is ReportDoesNotMatch and never opens the envelope",
  ] },
] as const;
