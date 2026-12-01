import { useCallback, useEffect, useMemo, useRef } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { Business, Order } from "@/lib/schemas";
import { inboxKeys } from "@/modules/inbox/api/inbox.keys";
import {
  getBlockTimes,
  openDelivery,
  readDelivery,
  readMyOrders,
  OrderNotListedYet,
  readReportContext,
  readReviewEndTx,
  reclaim,
  accept,
  reject,
  readRejectRefund,
  DeliveryNotFound,
  ReportDoesNotMatch,
  type Delivery,
} from "@/modules/inbox/api/inbox.api";
import { checkReportSignature } from "@/modules/inbox/api/reportSignature";
import { isReplaced } from "@/modules/inbox/lib/checkedDelivery";
import { createDecisionGuard } from "@/modules/inbox/lib/decisionGuard";
import { marketKeys } from "@/modules/market";
import { walletKeys } from "@/modules/wallet/api/useWalletStatus";
import { useWallet } from "@/modules/wallet/WalletProvider";

type Hex = `0x${string}`;
const REFRESH_MS = 15_000;
const PENDING_REFRESH_MS = 3_000;
/** One minute of asking; after that the normal refresh takes over. */
const CATCH_UP_TRIES = 20;

/** The orders of one buyer in every listed business; waits for the address and the business list. */
export const useMyOrdersQuery = (evm: Hex | null, businesses: Business[] | undefined) =>
  useQuery({
    queryKey: inboxKeys.orders(evm ?? "", (businesses ?? []).map((b) => b.vault)),
    queryFn: () => readMyOrders(evm as Hex, businesses as Business[]),
    enabled: evm !== null && businesses !== undefined,
    refetchInterval: REFRESH_MS,
  });

/** The time of each block of the orders. A block never changes, so this is cached for good. */
export const useOrderTimesQuery = (blocks: number[]) =>
  useQuery({
    queryKey: inboxKeys.times(blocks),
    queryFn: () => getBlockTimes(blocks),
    enabled: blocks.length > 0,
    staleTime: Infinity,
  });

/**
 * One order and its business for the report page. With `follow`, a just-placed order is read every few seconds,
 * also while the tab is in the background, until its report is delivered.
 */
export const useReportContextQuery = (vault: Hex, orderId: string, follow = false) =>
  useQuery({
    queryKey: inboxKeys.context(vault, orderId),
    queryFn: () => readReportContext(vault, orderId),
    // A just-placed order shows up in the backend within seconds, so it is asked for again sooner.
    refetchInterval: (q) => {
      if (q.state.error instanceof OrderNotListedYet) return PENDING_REFRESH_MS;
      const status = q.state.data?.order.status;
      return follow && (status === undefined || status === "open" || status === "claimed") ? PENDING_REFRESH_MS : REFRESH_MS;
    },
    refetchIntervalInBackground: follow,
  });

/**
 * The delivery of an order: the Delivered log, the stored envelope and the hash check. A delivery never changes,
 * and a mismatch is final, so neither is read again on its own. Once another hash was found on chain, that error stays
 * when a later read fails, so only a read that succeeds shows a delivery again.
 */
export const useDeliveryQuery = (vault: Hex, orderId: string, fromBlock: number, deadline: Date, enabled: boolean, version: 1 | 2) =>
  useQuery({
    queryKey: inboxKeys.delivery(vault, orderId),
    queryFn: async ({ client, queryKey }) => {
      try {
        return await readDelivery(vault, orderId, fromBlock, deadline, version);
      } catch (e) {
        // While cached data is read again, the query keeps its last error.
        const last = client.getQueryState<Delivery>(queryKey);
        throw isReplaced(last?.data, last?.error) ? last?.error : e;
      }
    },
    enabled,
    staleTime: Infinity,
    // A mismatch is final and a missing record is an answer, not a failure; only a failed read is tried again.
    retry: (count, error) => !(error instanceof ReportDoesNotMatch || error instanceof DeliveryNotFound) && count < 2,
  });

/**
 * The transaction that settled or rejected a v2 order. It never changes once found. The node can show its log later than
 * the backend lists the status, so null is not final: it is asked for again every few seconds for about a minute, and
 * when the page is opened again.
 */
export const useReviewEndTxQuery = (vault: Hex, orderId: string, status: "settled" | "rejected", fromBlock: number, enabled: boolean) =>
  useQuery({
    queryKey: inboxKeys.reviewEnd(vault, orderId),
    queryFn: () => readReviewEndTx(vault, orderId, status, fromBlock),
    enabled,
    staleTime: (q) => (q.state.data ? Infinity : 0),
    refetchInterval: (q) => (q.state.data === null && q.state.dataUpdateCount < CATCH_UP_TRIES ? PENDING_REFRESH_MS : false),
  });

/** The refund a rejection would give now (price less the supplier cost), read while the review is open. */
export const useRejectRefundQuery = (vault: Hex, orderId: string, price: bigint, enabled: boolean) =>
  useQuery({ queryKey: inboxKeys.refund(vault, orderId), queryFn: () => readRejectRefund(vault, orderId, price), enabled, staleTime: 0 });

/** Opens a checked delivery with the keys of the current session. The keys never leave the session. */
export function useOpenReport() {
  const session = useWallet((s) => s.session);
  return useCallback(
    (vault: Hex, orderId: string, delivery: Delivery) => openDelivery(session, vault, orderId, delivery),
    [session],
  );
}

/** Checks the signature of an opened report. It is not a cached query: an unchecked result must never be kept as final. */
export const useReportSignature = () => checkReportSignature;

const refreshAll = (client: QueryClient) => {
  for (const queryKey of [inboxKeys.all, marketKeys.all, walletKeys.all]) void client.invalidateQueries({ queryKey });
};

const isUndecided = (s: Order["status"]) => s === "open" || s === "claimed" || s === "in_review";

/**
 * The backend lists a vault event a few seconds after its transaction, so a read right after it still gives the old
 * status. This asks for the order every few seconds until the new status is listed, then reads everything again.
 */
async function catchUp(client: QueryClient, vault: Hex, orderId: string): Promise<void> {
  for (let i = 0; i < CATCH_UP_TRIES; i++) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, PENDING_REFRESH_MS));
    // A failed read is only asked for again: the transaction itself is already confirmed.
    const status = await readReportContext(vault, orderId).then((c) => c.order.status, () => null);
    if (status !== null && !isUndecided(status)) return refreshAll(client);
  }
}

// One guard per query client, which lives as long as the tab: it outlasts every page, and tests and server requests do not share it.
const guards = new WeakMap<QueryClient, ReturnType<typeof createDecisionGuard>>();
const orderKey = (vault: Hex, orderId: string) => `${vault.toLowerCase()}:${orderId}`;
function guardOf(client: QueryClient) {
  const guard = guards.get(client) ?? createDecisionGuard();
  guards.set(client, guard);
  return guard;
}

/**
 * Accept, reject and reclaim for the current wallet. After a confirmed transaction the page follows the order until its
 * new status is listed. Accept and reject go through the decision guard, also when the page is opened again.
 */
export function useInboxActions() {
  const session = useWallet((s) => s.session);
  const client = useQueryClient();
  const onPage = useRef(false);
  useEffect(() => {
    onPage.current = true;
    return () => void (onPage.current = false);
  }, []);
  const isShown = useCallback(() => onPage.current, []);
  return useMemo(() => {
    const followed = (action: typeof accept) => async (vault: Hex, orderId: string) => {
      const hash = await action(session, vault, orderId);
      refreshAll(client);
      void catchUp(client, vault, orderId);
      return hash;
    };
    const send = { accept: followed(accept), reject: followed(reject) };
    return {
      accept: (vault: Hex, orderId: string) => guardOf(client)(orderKey(vault, orderId), "accept", isShown, () => send.accept(vault, orderId)),
      reject: (vault: Hex, orderId: string) => guardOf(client)(orderKey(vault, orderId), "reject", isShown, () => send.reject(vault, orderId)),
      reclaim: followed(reclaim),
    };
  }, [session, client, isShown]);
}
