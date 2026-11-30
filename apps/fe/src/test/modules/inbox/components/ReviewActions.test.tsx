import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";

const accept = vi.fn();
const reject = vi.fn();
const refund = vi.fn();
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/modules/inbox/api/useInbox", () => ({
  useInboxActions: () => ({ accept, reject }),
  useRejectRefundQuery: (_v: string, _o: string, _p: bigint, enabled: boolean) =>
    enabled ? { data: refund(), isError: false, isFetching: false } : { data: undefined, isError: false, isFetching: false },
}));

import { ReviewActions } from "@/modules/inbox/components/ReviewActions";
import { useDesktopViewport } from "@/test/helpers/wallet";

beforeEach(() => {
  vi.resetAllMocks();
  useDesktopViewport();
});

const NOW = Date.parse("2026-11-26T12:00:00Z");
const order = { vault: "0x1" as const, orderId: "7", price: 250_000n, reviewEnds: new Date(NOW + (23 * 60 + 14) * 60_000) };
const business = { name: "Counterparty Check" };

test("the review bar names the time left and what a rejection returns", () => {
  refund.mockReturnValue(200_000n);
  render(<ReviewActions opened order={order} business={business} now={NOW} />);
  expect(screen.getByText("Review this report · 23 h 14 min left")).toBeInTheDocument();
  expect(screen.getByText(/Rejecting refunds 0\.20 fUSD\. The 0\.05 fUSD paid to suppliers stays with the business\. Silence counts as accepted\./)).toBeInTheDocument();
});

test("after the loan ended the kept supplier cost goes to lenders", () => {
  refund.mockReturnValue(200_000n);
  render(<ReviewActions opened order={order} business={{ ...business, ended: "defaulted" }} now={NOW} />);
  expect(screen.getAllByText(/paid to suppliers goes to lenders\./).length).toBeGreaterThan(0);
  expect(screen.queryByText(/stays with the business/)).not.toBeInTheDocument();
});

test("Reject asks first and lays out the three amounts", async () => {
  refund.mockReturnValue(200_000n);
  render(<ReviewActions opened order={order} business={business} now={NOW} />);
  await userEvent.click(screen.getByRole("button", { name: "Reject" }));
  expect(await screen.findByText("Reject this report?")).toBeInTheDocument();
  expect(screen.getByText(/The business keeps the 0\.05 fUSD it already paid its suppliers for this order\. This cannot be undone\./)).toBeInTheDocument();
  expect(screen.getByText("You paid")).toBeInTheDocument();
  expect(screen.getByText("Kept for supplier costs")).toBeInTheDocument();
  expect(screen.getByText("Refund to you")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Keep the report" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Reject and refund" })).toBeInTheDocument();
  expect(reject).not.toHaveBeenCalled();
});

test("Reject and refund sends the rejection", async () => {
  refund.mockReturnValue(200_000n);
  reject.mockResolvedValue("0xabc");
  render(<ReviewActions opened order={order} business={business} now={NOW} />);
  await userEvent.click(screen.getByRole("button", { name: "Reject" }));
  await userEvent.click(await screen.findByRole("button", { name: "Reject and refund" }));
  expect(reject).toHaveBeenCalledWith("0x1", "7");
});

test("Reject waits until the refund is read", () => {
  refund.mockReturnValue(undefined);
  render(<ReviewActions opened order={order} business={business} now={NOW} />);
  expect(screen.getByRole("button", { name: "Reject" })).toBeDisabled();
  expect(screen.queryByText(/Rejecting refunds 0/)).not.toBeInTheDocument();
});

test("Accept report asks first and says the sale is final", async () => {
  refund.mockReturnValue(200_000n);
  render(<ReviewActions opened order={order} business={business} now={NOW} />);
  await userEvent.click(screen.getByRole("button", { name: "Accept report" }));
  expect(await screen.findByText(/This cannot be undone/)).toBeInTheDocument();
  expect(accept).not.toHaveBeenCalled();
});

test("the refund in the Reject dialog stays as it was when the dialog opened", async () => {
  refund.mockReturnValue(200_000n);
  const { rerender } = render(<ReviewActions opened order={order} business={business} now={NOW} />);
  await userEvent.click(screen.getByRole("button", { name: "Reject" }));
  expect(await screen.findByText(/You get 0\.20 fUSD back/)).toBeInTheDocument();
  refund.mockReturnValue(150_000n);
  rerender(<ReviewActions opened order={order} business={business} now={NOW + 1000} />);
  expect(screen.getByText(/You get 0\.20 fUSD back/)).toBeInTheDocument();
});

test("Accept and Reject are disabled once the review has ended", () => {
  refund.mockReturnValue(200_000n);
  render(<ReviewActions opened order={order} business={business} now={+order.reviewEnds + 1} />);
  expect(screen.getByRole("button", { name: "Reject" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Accept report" })).toBeDisabled();
});

test("the bar goes away as soon as the report is accepted, before the backend lists the settlement", async () => {
  refund.mockReturnValue(200_000n);
  accept.mockResolvedValue(`0x${"ab".repeat(32)}`);
  render(<ReviewActions opened order={order} business={business} now={NOW} />);
  await userEvent.click(screen.getByRole("button", { name: "Accept report" }));
  const dialog = await screen.findByRole("alertdialog");
  await userEvent.click(within(dialog).getByRole("button", { name: "Accept report" }));
  await vi.waitFor(() => expect(accept).toHaveBeenCalledWith("0x1", "7"));
  await vi.waitFor(() => expect(screen.queryByRole("region", { name: "Review this report" })).not.toBeInTheDocument());
  expect(screen.getByText("Your decision is confirmed on chain. This page updates in a few seconds.")).toBeInTheDocument();
});

test("Accept and Reject wait until the report has been opened", () => {
  refund.mockReturnValue(200_000n);
  render(<ReviewActions opened={false} order={order} business={business} now={NOW} />);
  expect(screen.getByText("Open the report below to accept or reject it. Silence counts as accepted.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Reject" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Accept report" })).toBeDisabled();
});
