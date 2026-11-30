import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";

const accept = vi.fn();
const reject = vi.fn();
const refund = vi.fn();
const refundError = vi.fn();
const refetchRefund = vi.fn();
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/modules/inbox/api/useInbox", () => ({
  useInboxActions: () => ({ accept, reject }),
  useRejectRefundQuery: (_v: string, _o: string, _p: bigint, enabled: boolean) =>
    enabled
      ? { data: refund(), isError: refundError() === true, isFetching: false, refetch: refetchRefund }
      : { data: undefined, isError: false, isFetching: false, refetch: refetchRefund },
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
  render(<ReviewActions actor="0xme" report="readable" order={order} business={business} now={NOW} />);
  expect(screen.getByText("Review this report · 23 h 14 min left")).toBeInTheDocument();
  expect(screen.getByText(/Rejecting refunds 0\.20 fUSD\. The 0\.05 fUSD paid to suppliers stays with the business\. Silence counts as accepted\./)).toBeInTheDocument();
});

test("after the loan ended the kept supplier cost goes to lenders", () => {
  refund.mockReturnValue(200_000n);
  render(<ReviewActions actor="0xme" report="readable" order={order} business={{ ...business, ended: "defaulted" }} now={NOW} />);
  expect(screen.getAllByText(/paid to suppliers goes to lenders\./).length).toBeGreaterThan(0);
  expect(screen.queryByText(/stays with the business/)).not.toBeInTheDocument();
});

test("Reject asks first and lays out the three amounts", async () => {
  refund.mockReturnValue(200_000n);
  render(<ReviewActions actor="0xme" report="readable" order={order} business={business} now={NOW} />);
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
  render(<ReviewActions actor="0xme" report="readable" order={order} business={business} now={NOW} />);
  await userEvent.click(screen.getByRole("button", { name: "Reject" }));
  await userEvent.click(await screen.findByRole("button", { name: "Reject and refund" }));
  expect(reject).toHaveBeenCalledWith("0x1", "7");
});

test("Reject waits until the refund is read", () => {
  refund.mockReturnValue(undefined);
  render(<ReviewActions actor="0xme" report="readable" order={order} business={business} now={NOW} />);
  expect(screen.getByRole("button", { name: "Reject" })).toBeDisabled();
  expect(screen.queryByText(/Rejecting refunds 0/)).not.toBeInTheDocument();
});

test("Accept report asks first and says the sale is final", async () => {
  refund.mockReturnValue(200_000n);
  render(<ReviewActions actor="0xme" report="readable" order={order} business={business} now={NOW} />);
  await userEvent.click(screen.getByRole("button", { name: "Accept report" }));
  expect(await screen.findByText(/This cannot be undone/)).toBeInTheDocument();
  expect(accept).not.toHaveBeenCalled();
});

test("the refund in the Reject dialog stays as it was when the dialog opened", async () => {
  refund.mockReturnValue(200_000n);
  const { rerender } = render(<ReviewActions actor="0xme" report="readable" order={order} business={business} now={NOW} />);
  await userEvent.click(screen.getByRole("button", { name: "Reject" }));
  expect(await screen.findByText(/You get 0\.20 fUSD back/)).toBeInTheDocument();
  refund.mockReturnValue(150_000n);
  rerender(<ReviewActions actor="0xme" report="readable" order={order} business={business} now={NOW + 1000} />);
  expect(screen.getByText(/You get 0\.20 fUSD back/)).toBeInTheDocument();
});

test("Accept and Reject are disabled once the review has ended", () => {
  refund.mockReturnValue(200_000n);
  render(<ReviewActions actor="0xme" report="readable" order={order} business={business} now={+order.reviewEnds + 1} />);
  expect(screen.getByRole("button", { name: "Reject" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Accept report" })).toBeDisabled();
});

test("the bar goes away as soon as the report is accepted, before the backend lists the settlement", async () => {
  refund.mockReturnValue(200_000n);
  accept.mockResolvedValue(`0x${"ab".repeat(32)}`);
  render(<ReviewActions actor="0xme" report="readable" order={order} business={business} now={NOW} />);
  await userEvent.click(screen.getByRole("button", { name: "Accept report" }));
  const dialog = await screen.findByRole("alertdialog");
  await userEvent.click(within(dialog).getByRole("button", { name: "Accept report" }));
  await vi.waitFor(() => expect(accept).toHaveBeenCalledWith("0x1", "7"));
  await vi.waitFor(() => expect(screen.queryByRole("region", { name: "Review this report" })).not.toBeInTheDocument());
  expect(screen.getByText("Your decision is confirmed on chain. This page updates in a few seconds.")).toBeInTheDocument();
});

test("Accept and Reject wait until the report has been opened", () => {
  refund.mockReturnValue(200_000n);
  render(<ReviewActions actor="0xme" report="sealed" order={order} business={business} now={NOW} />);
  expect(screen.getByText("Open the report below to accept or reject it. Silence counts as accepted.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Reject" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Accept report" })).toBeDisabled();
});

const acceptButton = () => screen.getByRole("button", { name: "Accept report" });
const rejectButton = () => screen.getByRole("button", { name: "Reject" });

test("while there is no signature result, Accept is blocked and Reject is available", () => {
  refund.mockReturnValue(200_000n);
  render(<ReviewActions actor="0xme" report="opened" order={order} business={business} now={NOW} />);
  expect(acceptButton()).toBeDisabled();
  expect(rejectButton()).toBeEnabled();
});

test("a hidden report: the bar says to reject, names the refund and the time left, and warns about doing nothing", async () => {
  refund.mockReturnValue(200_000n);
  reject.mockResolvedValue("0xabc");
  render(<ReviewActions actor="0xme" report="hidden" order={order} business={business} now={NOW} />);
  expect(screen.getByRole("region", { name: "Reject this report" })).toBeInTheDocument();
  expect(screen.getByText("Reject this report · 23 h 14 min left")).toBeInTheDocument();
  expect(screen.getByText("Rejecting refunds 0.20 fUSD. If you do nothing before the review ends, the report counts as accepted.")).toBeInTheDocument();
  expect(screen.getByText("Rejecting refunds 0.20 fUSD. Silence counts as accepted.")).toBeInTheDocument();
  expect(acceptButton()).toBeDisabled();
  await userEvent.click(rejectButton());
  await userEvent.click(await screen.findByRole("button", { name: "Reject and refund" }));
  expect(reject).toHaveBeenCalledWith("0x1", "7");
});

test("a hidden report whose refund is not known states no amount, and Reject waits for it", () => {
  refund.mockReturnValue(undefined);
  render(<ReviewActions actor="0xme" report="hidden" order={order} business={business} now={NOW} />);
  const start = "Rejecting refunds the price less what the business already paid its suppliers. ";
  expect(screen.getByText(`${start}If you do nothing before the review ends, the report counts as accepted.`)).toBeInTheDocument();
  expect(screen.getByText(`${start}Silence counts as accepted.`)).toBeInTheDocument();
  expect(screen.queryByText(/fUSD/)).not.toBeInTheDocument();
  expect(rejectButton()).toBeDisabled();
});

test.each(["readable", "hidden"] as const)("a refund that could not be read can be read again (%s report)", async (report) => {
  refund.mockReturnValue(undefined);
  refundError.mockReturnValue(true);
  render(<ReviewActions actor="0xme" report={report} order={order} business={business} now={NOW} />);
  expect(screen.getByRole("alert")).toHaveTextContent("The refund could not be read");
  await userEvent.click(screen.getByRole("button", { name: "Try again to read the refund" }));
  expect(refetchRefund).toHaveBeenCalledTimes(1);
});

test.each(["sealed", "opened", "hidden"] as const)("neither the mouse nor the keyboard opens Accept for a %s report", async (report) => {
  refund.mockReturnValue(200_000n);
  render(<ReviewActions actor="0xme" report={report} order={order} business={business} now={NOW} />);
  await userEvent.click(acceptButton());
  acceptButton().focus();
  await userEvent.keyboard("{Enter} ");
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  expect(accept).not.toHaveBeenCalled();
});

test.each(["opened", "hidden"] as const)("an open Accept dialog closes when the report becomes %s, and does not come back on its own", async (report) => {
  refund.mockReturnValue(200_000n);
  const { rerender } = render(<ReviewActions actor="0xme" report="readable" order={order} business={business} now={NOW} />);
  await userEvent.click(acceptButton());
  await screen.findByRole("alertdialog");
  rerender(<ReviewActions actor="0xme" report={report} order={order} business={business} now={NOW} />);
  await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  rerender(<ReviewActions actor="0xme" report="readable" order={order} business={business} now={NOW} />);
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  expect(accept).not.toHaveBeenCalled();
});

test("a refused Accept is not offered again once the report is hidden", async () => {
  refund.mockReturnValue(200_000n);
  accept.mockRejectedValue(new Error("no"));
  const { rerender } = render(<ReviewActions actor="0xme" report="readable" order={order} business={business} now={NOW} />);
  await userEvent.click(acceptButton());
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Accept report" }));
  expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
  rerender(<ReviewActions actor="0xme" report="hidden" order={order} business={business} now={NOW} />);
  // Its transaction had started, so the dialog keeps the failure until the buyer closes it, without a way to repeat it.
  expect(screen.getByRole("alertdialog")).toHaveTextContent("This transaction was not completed");
  expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(accept).toHaveBeenCalledTimes(1);
});

test("an Accept that fails after it became blocked still shows its failure", async () => {
  refund.mockReturnValue(200_000n);
  let fail!: (e: Error) => void;
  accept.mockReturnValue(new Promise((_, no) => (fail = no)));
  const { rerender } = render(<ReviewActions actor="0xme" report="readable" order={order} business={business} now={NOW} />);
  await userEvent.click(acceptButton());
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Accept report" }));
  rerender(<ReviewActions actor="0xme" report="opened" order={order} business={business} now={NOW} />);
  fail(new Error("no"));
  expect(await screen.findByText("This transaction was not completed")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
});

test.each(["opened", "hidden"] as const)("when the Accept dialog closes by itself because the report becomes %s, focus goes to the page's target", async (report) => {
  refund.mockReturnValue(200_000n);
  const view = (r: "readable" | "opened" | "hidden") => (
    <>
      <h2 id="target" tabIndex={-1}>
        Target
      </h2>
      <ReviewActions actor="0xme" report={r} order={order} business={business} now={NOW} focusTarget={() => document.getElementById("target")} />
    </>
  );
  const { rerender } = render(view("readable"));
  await userEvent.click(acceptButton());
  await screen.findByRole("alertdialog");
  rerender(view(report));
  await vi.waitFor(() => expect(screen.getByText("Target")).toHaveFocus());
});

test("on a phone, the sheet gives the focus back to its button on cancel, and to the page's target when it closes by itself", async () => {
  useDesktopViewport(false);
  refund.mockReturnValue(200_000n);
  const view = (report: "readable" | "opened") => (
    <>
      <h2 id="target" tabIndex={-1}>
        Target
      </h2>
      <ReviewActions actor="0xme" report={report} order={order} business={business} now={NOW} focusTarget={() => document.getElementById("target")} />
    </>
  );
  const { rerender } = render(view("readable"));
  await userEvent.click(acceptButton());
  await screen.findByRole("button", { name: "Keep reviewing" });
  // The sheet, not the dialog of wider screens.
  expect(document.querySelector('[data-slot="drawer-popup"]')).not.toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Keep reviewing" }));
  await vi.waitFor(() => expect(acceptButton()).toHaveFocus());

  await userEvent.click(acceptButton());
  await screen.findByRole("button", { name: "Keep reviewing" });
  rerender(view("opened"));
  await vi.waitFor(() => expect(screen.getByText("Target")).toHaveFocus());
});

test("when the buyer closes the Accept dialog, focus goes back to the Accept button as before", async () => {
  refund.mockReturnValue(200_000n);
  render(
    <>
      <h2 id="target" tabIndex={-1}>
        Target
      </h2>
      <ReviewActions actor="0xme" report="readable" order={order} business={business} now={NOW} focusTarget={() => document.getElementById("target")} />
    </>,
  );
  await userEvent.click(acceptButton());
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Keep reviewing" }));
  await vi.waitFor(() => expect(acceptButton()).toHaveFocus());
});

test("an Accept that has already started keeps its dialog until it ends", async () => {
  refund.mockReturnValue(200_000n);
  let finish!: (hash: string) => void;
  accept.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  const onDecided = vi.fn();
  const { rerender } = render(<ReviewActions actor="0xme" report="readable" order={order} business={business} now={NOW} onDecided={onDecided} />);
  await userEvent.click(acceptButton());
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Accept report" }));
  rerender(<ReviewActions actor="0xme" report="opened" order={order} business={business} now={NOW} onDecided={onDecided} />);
  expect(screen.getByRole("alertdialog")).toHaveTextContent("Accepting the report");
  finish(`0x${"ab".repeat(32)}`);
  await vi.waitFor(() => expect(onDecided).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole("region")).not.toBeInTheDocument();
});

test.each([
  ["Accept report", "Accept report"],
  ["Reject", "Reject and refund"],
])("behind the dialog of %s, both buttons of the bar are disabled while it runs and until its result is closed", async (open, confirm) => {
  refund.mockReturnValue(200_000n);
  let fail!: (e: Error) => void;
  const send = open === "Reject" ? reject : accept;
  send.mockReturnValueOnce(new Promise((_, no) => (fail = no)));
  render(<ReviewActions actor="0xme" report="readable" order={order} business={business} now={NOW} />);
  const bar = screen.getByRole("region", { name: "Review this report" });
  const buttons = () => ["Accept report", "Reject"].map((name) => within(bar).getByRole("button", { name, hidden: true }));
  for (const b of buttons()) expect(b).toBeEnabled();
  await userEvent.click(within(bar).getByRole("button", { name: open }));
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: confirm }));
  for (const b of buttons()) expect(b).toBeDisabled();
  // Nothing was sent, so the dialog offers a retry; the bar still offers nothing.
  fail(new Error("nothing was sent"));
  expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
  for (const b of buttons()) expect(b).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  for (const b of buttons()) expect(b).toBeEnabled();
  expect(within(bar).getByRole("button", { name: open })).toHaveFocus();
});
