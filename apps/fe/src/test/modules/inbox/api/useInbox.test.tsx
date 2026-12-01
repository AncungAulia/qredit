import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const readDelivery = vi.hoisted(() => vi.fn());
const readReportContext = vi.hoisted(() => vi.fn());
const readReviewEndTx = vi.hoisted(() => vi.fn());
const send = vi.hoisted(() => vi.fn());
vi.mock("@/modules/inbox/api/inbox.api", async (orig) => ({
  ...(await orig<typeof import("@/modules/inbox/api/inbox.api")>()),
  readDelivery: (...a: unknown[]) => readDelivery(...a),
  readReportContext: (...a: unknown[]) => readReportContext(...a),
  readReviewEndTx: (...a: unknown[]) => readReviewEndTx(...a),
  accept: (...a: unknown[]) => send("accept", ...a),
  reject: (...a: unknown[]) => send("reject", ...a),
  reclaim: (...a: unknown[]) => send("reclaim", ...a),
}));
const session = vi.hoisted(() => ({ kind: "none" }));
vi.mock("@/modules/wallet/WalletProvider", () => ({ useWallet: () => session }));

import { DeliveryNotFound, ReportDoesNotMatch } from "@/modules/inbox/api/inbox.api";
import { inboxKeys } from "@/modules/inbox/api/inbox.keys";
import { useDeliveryQuery, useInboxActions, useReviewEndTxQuery } from "@/modules/inbox/api/useInbox";
import { marketKeys } from "@/modules/market";
import { TxFailed } from "@/modules/wallet/signer";
import { walletKeys } from "@/modules/wallet/api/useWalletStatus";

const VAULT = "0x37bbb37dd96a973a22ca64bc809a8bc4d54b03d4" as const;
const DEADLINE = new Date("2026-11-25T15:00:00Z");

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;

beforeEach(() => {
  readDelivery.mockReset();
  readReportContext.mockReset();
  readReviewEndTx.mockReset();
  send.mockReset().mockResolvedValue("0xabc");
  client = new QueryClient();
});

afterEach(() => vi.useRealTimers());

const withStatus = (status: string) => ({ order: { status } });

test.each([
  ["accept", "in_review", "settled"],
  ["reject", "in_review", "rejected"],
  ["reclaim", "open", "reclaimed"],
] as const)("after %s the order is asked for every 3 seconds until the backend lists it, then everything is read again", async (name, before, after) => {
  vi.useFakeTimers();
  readReportContext.mockResolvedValueOnce(withStatus(before)).mockRejectedValueOnce(new Error("offline")).mockResolvedValue(withStatus(after));
  const { result } = renderHook(() => useInboxActions(), { wrapper });
  // The action resolves at once; it does not wait for the backend.
  await act(async () => expect(await result.current[name](VAULT, "5")).toBe("0xabc"));
  expect(readReportContext).toHaveBeenCalledTimes(1);

  const refresh = vi.spyOn(client, "invalidateQueries");
  await act(() => vi.advanceTimersByTimeAsync(3_000));
  expect(readReportContext).toHaveBeenCalledTimes(2);
  expect(refresh).not.toHaveBeenCalled();

  await act(() => vi.advanceTimersByTimeAsync(3_000));
  expect(readReportContext).toHaveBeenCalledTimes(3);
  for (const queryKey of [inboxKeys.all, marketKeys.all, walletKeys.all]) expect(refresh).toHaveBeenCalledWith({ queryKey });

  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(readReportContext).toHaveBeenCalledTimes(3);
});

test("the order is not asked for without end when the backend never lists the decision", async () => {
  vi.useFakeTimers();
  readReportContext.mockResolvedValue(withStatus("in_review"));
  const { result } = renderHook(() => useInboxActions(), { wrapper });
  await act(async () => void (await result.current.accept(VAULT, "5")));
  await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
  expect(readReportContext).toHaveBeenCalledTimes(20);
});

test("nothing is asked for when the transaction fails", async () => {
  send.mockRejectedValue(new Error("reverted"));
  const { result } = renderHook(() => useInboxActions(), { wrapper });
  await expect(result.current.accept(VAULT, "5")).rejects.toThrow("reverted");
  expect(readReportContext).not.toHaveBeenCalled();
});

test("the delivery is read from the placement block up to the deadline", async () => {
  readDelivery.mockResolvedValue({ ok: true });
  const { result } = renderHook(() => useDeliveryQuery(VAULT, "5", 100, DEADLINE, true, 2), { wrapper });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(readDelivery).toHaveBeenCalledWith(VAULT, "5", 100, DEADLINE, 2);
});

test("nothing is read until the order is delivered", () => {
  renderHook(() => useDeliveryQuery(VAULT, "5", 100, DEADLINE, false, 2), { wrapper });
  expect(readDelivery).not.toHaveBeenCalled();
});

test("a missing delivery record is not asked for again on its own", async () => {
  readDelivery.mockImplementation(async () => { throw new DeliveryNotFound(); });
  const { result } = renderHook(() => useDeliveryQuery(VAULT, "5", 100, DEADLINE, true, 2), { wrapper });
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(readDelivery).toHaveBeenCalledTimes(1);
});

test("a hash mismatch is final and is not asked for again", async () => {
  readDelivery.mockImplementation(async () => { throw new ReportDoesNotMatch(`0x${"11".repeat(32)}`, `0x${"22".repeat(32)}`); });
  const { result } = renderHook(() => useDeliveryQuery(VAULT, "5", 100, DEADLINE, true, 2), { wrapper });
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(readDelivery).toHaveBeenCalledTimes(1);
});

const END_TX = `0x${"cd".repeat(32)}`;
const reviewEnd = () => renderHook(() => useReviewEndTxQuery(VAULT, "5", "settled", 100, true), { wrapper });

test("the transaction that ended the review is asked for again until the chain shows it, then never again", async () => {
  vi.useFakeTimers();
  readReviewEndTx.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValue(END_TX);
  const { result } = reviewEnd();
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(result.current.data).toBeNull();
  // The third read runs at 6 s; its result reaches the page just after that.
  await act(() => vi.advanceTimersByTimeAsync(6_100));
  expect(result.current.data).toBe(END_TX);
  expect(readReviewEndTx).toHaveBeenCalledTimes(3);
  await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
  expect(readReviewEndTx).toHaveBeenCalledTimes(3);
});

test("a transaction that the chain never shows is not asked for without end", async () => {
  vi.useFakeTimers();
  readReviewEndTx.mockResolvedValue(null);
  reviewEnd();
  await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
  expect(readReviewEndTx).toHaveBeenCalledTimes(20);
});

test("a page that is opened again asks for a transaction that was not found, but not for one that was", async () => {
  readReviewEndTx.mockResolvedValueOnce(null).mockResolvedValue(END_TX);
  const first = reviewEnd();
  await waitFor(() => expect(first.result.current.data).toBeNull());
  first.unmount();
  const second = reviewEnd();
  await waitFor(() => expect(second.result.current.data).toBe(END_TX));
  second.unmount();
  const third = reviewEnd();
  expect(third.result.current.data).toBe(END_TX);
  expect(third.result.current.isFetching).toBe(false);
  expect(readReviewEndTx).toHaveBeenCalledTimes(2);
});

test("a page that comes back joins the accept that is still running, instead of sending a second one", async () => {
  let end!: (hash: string) => void;
  send.mockReturnValueOnce(new Promise((resolve) => (end = resolve)));
  readReportContext.mockResolvedValue(withStatus("settled"));
  const first = renderHook(() => useInboxActions(), { wrapper });
  const a = first.result.current.accept(VAULT, "5");
  first.unmount();
  const second = renderHook(() => useInboxActions(), { wrapper });
  const b = second.result.current.accept(VAULT, "5");
  await act(async () => end("0xfirst"));
  expect(await a).toBe("0xfirst");
  expect(await b).toBe("0xfirst");
  expect(send).toHaveBeenCalledTimes(1);
});

test.each(["accept", "reject"] as const)("after a page left during an accept whose outcome is unknown, the next %s shows that failure and sends nothing", async (next) => {
  const unknown = new TxFailed(`0x${"ab".repeat(32)}`, "Sent, not confirmed.");
  let fail!: (e: Error) => void;
  send.mockReturnValueOnce(new Promise((_, no) => (fail = no)));
  readReportContext.mockResolvedValue(withStatus("settled"));
  const first = renderHook(() => useInboxActions(), { wrapper });
  const a = first.result.current.accept(VAULT, "5").catch((e: unknown) => e);
  first.unmount();
  fail(unknown);
  expect(await a).toBe(unknown);
  const second = renderHook(() => useInboxActions(), { wrapper });
  await expect(second.result.current[next](VAULT, "5")).rejects.toBe(unknown);
  expect(send).toHaveBeenCalledTimes(1);
  // Seen once, without a retry: the buyer decides from here, as with any failure that has a hash.
  await act(async () => void (await second.result.current[next](VAULT, "5")));
  expect(send).toHaveBeenCalledTimes(2);
});

test("reclaim and other orders are not held back by a running accept", async () => {
  send.mockReturnValueOnce(new Promise(() => {}));
  readReportContext.mockResolvedValue(withStatus("settled"));
  const { result } = renderHook(() => useInboxActions(), { wrapper });
  void result.current.accept(VAULT, "5");
  await act(async () => expect(await result.current.accept(VAULT, "6")).toBe("0xabc"));
  await act(async () => expect(await result.current.reclaim(VAULT, "5")).toBe("0xabc"));
});
