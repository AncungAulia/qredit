// The refund notice with a real QueryClient and the real query: a repeat of a failed first read puts the query back
// in "pending", which a fake query would hide.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";

const readRejectRefund = vi.hoisted(() => vi.fn());
vi.mock("@/modules/inbox/api/inbox.api", async (orig) => ({
  ...(await orig<typeof import("@/modules/inbox/api/inbox.api")>()),
  readRejectRefund: (...a: unknown[]) => readRejectRefund(...a),
}));
vi.mock("@/modules/wallet/WalletProvider", () => ({ useWallet: () => ({ kind: "none" }) }));

import { ReviewActions } from "@/modules/inbox/components/ReviewActions";
import { useDesktopViewport } from "@/test/helpers/wallet";

const NOW = Date.parse("2026-11-26T12:00:00Z");
const order = { vault: "0x1" as const, orderId: "7", price: 250_000n, reviewEnds: new Date(NOW + 3_600_000) };
const NAME = "Try again to read the refund";
const retry = () => screen.getByRole("button", { name: NAME });

/** Renders the bar after a failed first read and returns the end of the next read. */
async function failedOnce(report: "readable" | "hidden") {
  readRejectRefund.mockRejectedValueOnce(new Error("offline"));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <a href="#elsewhere">Elsewhere</a>
      <ReviewActions actor="0xme" report={report} order={order} business={{ name: "Counterparty Check" }} now={NOW} />
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: NAME });
  let end!: (refund: bigint | null) => void;
  readRejectRefund.mockImplementationOnce(
    () => new Promise((ok, no) => (end = (refund) => (refund === null ? no(new Error("offline")) : ok(refund)))),
  );
  return (refund: bigint | null) => act(async () => end(refund));
}

async function expectBusy() {
  await waitFor(() => expect(readRejectRefund).toHaveBeenCalledTimes(2));
  expect(screen.getByRole("alert")).toHaveTextContent("The refund could not be read");
  expect(retry()).toHaveAttribute("aria-disabled", "true");
  await userEvent.click(retry());
  expect(readRejectRefund).toHaveBeenCalledTimes(2);
}

beforeEach(() => {
  readRejectRefund.mockReset();
  useDesktopViewport();
});

test.each(["readable", "hidden"] as const)("the notice stays while the refund of a %s report is read again; it leaves when that works, and focus goes to the bar's text", async (report) => {
  const end = await failedOnce(report);
  retry().focus();
  await userEvent.keyboard("{Enter}");
  await expectBusy();
  expect(retry()).toHaveFocus();
  await end(200_000n);
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  // The exact element: the body holds the same text, so checking only the text would also pass when the focus is lost.
  const barText = screen.getByText(/^(Review|Reject) this report · /).parentElement!;
  expect(barText).toHaveFocus();
  expect(barText).toHaveTextContent(/Rejecting refunds 0\.20 fUSD/);
  expect(screen.getByRole("button", { name: "Reject" })).toBeEnabled();
});

test("when the second read fails too, the notice stays, its button works again and keeps focus", async () => {
  const end = await failedOnce("hidden");
  retry().focus();
  await userEvent.keyboard("{Enter}");
  await expectBusy();
  await end(null);
  await waitFor(() => expect(retry()).not.toHaveAttribute("aria-disabled", "true"));
  expect(screen.getByRole("alert")).toHaveTextContent("The refund could not be read");
  expect(retry()).toHaveFocus();
  readRejectRefund.mockResolvedValueOnce(200_000n);
  await userEvent.click(retry());
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
});

test("focus elsewhere stays there when the refund is read", async () => {
  const end = await failedOnce("readable");
  await userEvent.click(retry());
  await expectBusy();
  screen.getByRole("link", { name: "Elsewhere" }).focus();
  await end(200_000n);
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  expect(screen.getByRole("link", { name: "Elsewhere" })).toHaveFocus();
});

test("a failed read while a refund is known shows no notice, because Reject works, also while it is read again", async () => {
  readRejectRefund.mockResolvedValueOnce(200_000n);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ReviewActions actor="0xme" report="readable" order={order} business={{ name: "Counterparty Check" }} now={NOW} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(screen.getByRole("button", { name: "Reject" })).toBeEnabled());
  const readAgain = () =>
    act(async () => {
      await client.invalidateQueries();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  readRejectRefund.mockRejectedValueOnce(new Error("offline"));
  await readAgain();
  expect(client.getQueryCache().getAll()[0]!.state).toMatchObject({ status: "error", data: 200_000n });
  expect(screen.queryByText(/The refund could not be read/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Reject" })).toBeEnabled();

  readRejectRefund.mockReturnValueOnce(new Promise(() => {}));
  void client.invalidateQueries();
  await waitFor(() => expect(readRejectRefund).toHaveBeenCalledTimes(3));
  expect(screen.queryByText(/The refund could not be read/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Reject" })).toBeEnabled();
});
