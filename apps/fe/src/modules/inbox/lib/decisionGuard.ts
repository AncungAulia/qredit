import { mayHaveSpent } from "@/components/shared/ChainAction";
import { TxFailed } from "@/modules/wallet/signer";

type Hex = `0x${string}`;
export type Decision = "accept" | "reject";

type Entry = {
  decision: Decision;
  result: Promise<Hex>;
  /** One per page that waits for the result; each says whether its page is still there to show it. */
  shown: (() => boolean)[];
  /** A failure that may have moved funds and that no page was there to show. */
  unseen?: unknown;
};

/**
 * Keeps at most one accept or reject per order in this browser tab. The page of an order is created again when the
 * buyer leaves it and comes back, so its own state cannot know about a transaction that is still running.
 * - The same decision joins the one that runs.
 * - The other decision waits. It is sent only when the outcome of the first is known and its page is still there; when
 *   the first was confirmed, the dry run before the send refuses it.
 * - A failure that may have moved funds and that no page showed is given to the next decision, which sends nothing.
 *   Once it was shown, the buyer may decide again, as after any failure with a hash.
 */
export function createDecisionGuard() {
  const orders = new Map<string, Entry>();

  const run = async (order: string, entry: Entry, send: () => Promise<Hex>): Promise<Hex> => {
    try {
      const hash = await send();
      orders.delete(order);
      return hash;
    } catch (e) {
      if (mayHaveSpent(e) && !entry.shown.some((isShown) => isShown())) entry.unseen = e;
      else orders.delete(order);
      throw e;
    }
  };

  return async (order: string, decision: Decision, isShown: () => boolean, send: () => Promise<Hex>): Promise<Hex> => {
    for (let running = orders.get(order); running; running = orders.get(order)) {
      if (running.unseen !== undefined) {
        if (isShown()) orders.delete(order);
        throw running.unseen;
      }
      running.shown.push(isShown);
      if (running.decision === decision) return running.result;
      try {
        await running.result;
      } catch (e) {
        if (mayHaveSpent(e)) throw e;
      }
      // What was allowed when the wait began may not be allowed now, and a page that has gone cannot check it again.
      if (!isShown()) throw new TxFailed(null, "The page of this decision was closed, so it was not sent.");
    }
    // The entry is stored before `send` starts, so nothing can start in between.
    const entry = { decision, shown: [isShown] } as unknown as Entry;
    orders.set(order, entry);
    entry.result = run(order, entry, send);
    return entry.result;
  };
}
