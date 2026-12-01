// The Report page with the real queries and a real QueryClient. Only the functions that read and send are fakes, so a
// failed refresh keeps its cached data exactly as it does in the app.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

const api = vi.hoisted(() => ({ context: vi.fn(), delivery: vi.fn(), refund: vi.fn(), open: vi.fn(), check: vi.fn(), accept: vi.fn(), reject: vi.fn() }));
vi.mock("@/modules/inbox/api/inbox.api", async (orig) => ({
  ...(await orig<typeof import("@/modules/inbox/api/inbox.api")>()),
  readReportContext: api.context,
  readDelivery: api.delivery,
  readRejectRefund: api.refund,
  readReviewEndTx: async () => null,
  openDelivery: api.open,
  accept: api.accept,
  reject: api.reject,
}));
vi.mock("@/modules/inbox/api/reportSignature", () => ({ checkReportSignature: api.check }));
const wallet = vi.hoisted(() => ({ session: {} as Record<string, unknown> }));
vi.mock("@/modules/wallet/WalletProvider", () => ({
  useWallet: (select: (s: unknown) => unknown) => select({ session: wallet.session, hydrated: true }),
  useWalletApi: () => ({}),
}));
vi.mock("@/modules/wallet/components/ConnectPrompt", () => ({ ConnectPrompt: () => null }));
vi.mock("@/modules/wallet/components/RequireReadyWallet", () => ({ useWalletReadiness: () => ({ state: "ready" }), SetupGate: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { DeliveryNotFound, ReportDoesNotMatch } from "@/modules/inbox/api/inbox.api";
import { inboxKeys } from "@/modules/inbox/api/inbox.keys";
import { useInboxActions } from "@/modules/inbox/api/useInbox";
import { ReportPage } from "@/modules/inbox/components/ReportPage";
import { useDesktopViewport } from "@/test/helpers/wallet";
import { TxFailed } from "@/modules/wallet/signer";

const ME = "0x70997970c51812dc3a010c7d01b50e0d17dc79c8";
const VAULT = "0x37bbb37dd96a973a22ca64bc809a8bc4d54b03d4";
const TX = `0x${"ab".repeat(32)}` as const;
const hashOf = (n: number) => `0x${n.toString(16).padStart(62, "0")}ab` as `0x${string}`;
const business = { slug: "counterparty-check", name: "Counterparty Check", vault: VAULT, version: 2, services: [{ id: 1, name: "Counterparty risk grade", priceUnits: 250_000n }] };
const contextOf = (orderId: string) => ({
  business,
  order: {
    vault: VAULT, orderId, buyer: ME, serviceId: 1, price: 250_000n, status: "in_review", placedBlock: 100, refund: null,
    deadline: new Date(Date.now() + 3_600_000), reviewEnds: new Date(Date.now() + 3_600_000),
  },
});
const deliveryOf = (orderId: string, hash = hashOf(Number(orderId))) => ({ envelopeHash: hash, deliveredTx: TX, blockNumber: 1, deliveredAt: null, text: `sealed-${orderId}` });
const reportOf = (orderId: string) => ({
  v: 1, business: "other", verdict: { label: "ok", rule: "r" }, facts: {}, findings: [], summary: `summary-${orderId}`, generatedBy: "g", createdAt: "2026-11-25T14:30:00Z",
});

let client: QueryClient;
const page = (orderId = "5") => (
  <QueryClientProvider client={client}>
    <ReportPage vault={VAULT} orderId={orderId} />
  </QueryClientProvider>
);
const button = (name: string) => screen.getByRole("button", { name });

async function openWith(result: "valid" | "invalid") {
  api.check.mockResolvedValueOnce(result);
  const view = render(page());
  await userEvent.click(await screen.findByRole("button", { name: "Open report" }));
  await screen.findByText(result === "valid" ? "summary-5" : "This report is hidden");
  await waitFor(() => expect(button("Reject")).toBeEnabled());
  return view;
}

/** What a decision on any order does: every inbox query is read again. */
async function refresh() {
  const before = api.delivery.mock.calls.length;
  await act(async () => {
    await client.invalidateQueries({ queryKey: inboxKeys.all });
    // The client tells the page in a later task; without this wait a test would look at the page before the refresh reached it.
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(api.delivery.mock.calls.length).toBeGreaterThan(before);
}
const deliveryState = (orderId = "5") => client.getQueryState(inboxKeys.delivery(VAULT, orderId));

beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset();
  useDesktopViewport();
  wallet.session = { kind: "test", evm: ME, address: "qor1x", sealKeys: {} };
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 1 } } });
  api.context.mockImplementation(async (_v: string, id: string) => contextOf(id));
  api.delivery.mockImplementation(async (_v: string, id: string) => deliveryOf(id));
  api.refund.mockResolvedValue(200_000n);
  api.open.mockImplementation(async (_s: unknown, _v: string, id: string) => ({ report: reportOf(id), envelopeHash: hashOf(Number(id)), deliveredTx: TX }));
});

const failures: [string, () => Error][] = [
  ["a failed read", () => new Error("rpc down")],
  ["no delivery record", () => new DeliveryNotFound()],
  ["a stored text that no longer matches the same hash", () => new ReportDoesNotMatch(hashOf(5).toUpperCase().replace("0X", "0x") as `0x${string}`, hashOf(99))],
];

describe("a refresh that fails keeps the delivery that was already checked", () => {
  test.each(failures)("%s: a hidden report stays hidden and can be rejected", async (_name, error) => {
    await openWith("invalid");
    api.delivery.mockRejectedValue(error());
    await refresh();
    expect(deliveryState()).toMatchObject({ status: "error", data: { envelopeHash: hashOf(5) } });
    expect(screen.getByText("This report is hidden")).toBeInTheDocument();
    expect(button("Reject")).toBeEnabled();
    expect(button("Accept report")).toBeDisabled();
    api.reject.mockResolvedValue(TX);
    await userEvent.click(button("Reject"));
    await userEvent.click(await screen.findByRole("button", { name: "Reject and refund" }));
    await waitFor(() => expect(api.reject).toHaveBeenCalledWith(wallet.session, VAULT, "5"));
  });

  test.each(failures)("%s: a valid report stays on the page, and both decisions stay open", async (_name, error) => {
    await openWith("valid");
    api.delivery.mockRejectedValue(error());
    await refresh();
    expect(screen.getByText("summary-5")).toBeInTheDocument();
    expect(screen.getByText("Signed by the business")).toBeInTheDocument();
    expect(button("Reject")).toBeEnabled();
    expect(button("Accept report")).toBeEnabled();
  });
});

describe("a decision on another order makes the delivery be read again", () => {
  function OtherOrder() {
    const actions = useInboxActions();
    return (
      <button type="button" onClick={() => void actions.accept(VAULT, "6")}>
        Accept order six
      </button>
    );
  }

  test.each([
    ["invalid", "This report is hidden"],
    ["valid", "summary-5"],
  ] as const)("that read fails for the open report (%s): it stays, and it can still be rejected", async (result, text) => {
    api.accept.mockResolvedValue(TX);
    api.reject.mockResolvedValue(TX);
    api.check.mockResolvedValueOnce(result);
    render(
      <QueryClientProvider client={client}>
        <OtherOrder />
        <ReportPage vault={VAULT} orderId="5" />
      </QueryClientProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "Open report" }));
    await screen.findByText(text);
    await waitFor(() => expect(button("Reject")).toBeEnabled());

    // Order six is listed as settled at once, so the page reads everything again twice.
    api.context.mockImplementation(async (_v: string, id: string) => (id === "6" ? { ...contextOf(id), order: { ...contextOf(id).order, status: "settled" } } : contextOf(id)));
    api.delivery.mockRejectedValue(new Error("rpc down"));
    const before = api.delivery.mock.calls.length;
    await userEvent.click(button("Accept order six"));
    await waitFor(() => expect(deliveryState()).toMatchObject({ status: "error", fetchStatus: "idle", data: { envelopeHash: hashOf(5) } }));
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
    expect(api.delivery.mock.calls.length).toBeGreaterThan(before);
    expect(api.accept).toHaveBeenCalledWith(wallet.session, VAULT, "6");

    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByText(/Nothing was opened/)).not.toBeInTheDocument();
    await waitFor(() => expect(button("Reject")).toBeEnabled());
    await userEvent.click(button("Reject"));
    await userEvent.click(await screen.findByRole("button", { name: "Reject and refund" }));
    await waitFor(() => expect(api.reject).toHaveBeenCalledWith(wallet.session, VAULT, "5"));
  });
});

describe("a delivery that cannot be trusted still leaves the page", () => {
  test("the refresh finds another hash on chain, and its text matches: the old report is gone at once", async () => {
    await openWith("valid");
    api.delivery.mockResolvedValue(deliveryOf("5", hashOf(77)));
    await refresh();
    expect(screen.queryByText("summary-5")).not.toBeInTheDocument();
    expect(screen.getByText("Your report is sealed")).toBeInTheDocument();
    expect(button("Reject")).toBeDisabled();
  });

  test("the refresh finds another hash on chain, and the text does not match it: the old report is gone and nothing can be accepted", async () => {
    await openWith("valid");
    api.delivery.mockRejectedValue(new ReportDoesNotMatch(hashOf(77), hashOf(5)));
    await refresh();
    expect(screen.queryByText("summary-5")).not.toBeInTheDocument();
    expect(screen.getByText("This report was not opened")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accept report" })).not.toBeInTheDocument();
  });

  test.each(failures)("%s, then another hash: the old report is gone at once", async (_name, error) => {
    await openWith("valid");
    api.delivery.mockRejectedValue(error());
    await refresh();
    expect(screen.getByText("summary-5")).toBeInTheDocument();
    api.delivery.mockRejectedValue(new ReportDoesNotMatch(hashOf(77), hashOf(5)));
    await refresh();
    expect(screen.queryByText("summary-5")).not.toBeInTheDocument();
    expect(screen.getByText("This report was not opened")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Accept|Reject/ })).not.toBeInTheDocument();
  });

  test.each(failures)("another hash, then %s: the old report does not come back, also when the page is opened again", async (_name, error) => {
    const { unmount } = await openWith("valid");
    api.delivery.mockRejectedValue(new ReportDoesNotMatch(hashOf(77), hashOf(5)));
    await refresh();
    api.delivery.mockRejectedValue(error());
    const gone = () => {
      expect(screen.getByText("This report was not opened")).toBeInTheDocument();
      expect(screen.queryByText("summary-5")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Open report|Accept|Reject/ })).not.toBeInTheDocument();
    };
    await refresh();
    gone();
    await refresh();
    gone();
    unmount();
    render(page());
    await refresh();
    gone();

    // Only a read that succeeds shows a delivery again.
    api.delivery.mockResolvedValue(deliveryOf("5"));
    await refresh();
    expect(screen.getByRole("button", { name: "Open report" })).toBeEnabled();
    expect(screen.queryByText("summary-5")).not.toBeInTheDocument();
  });

  test.each([
    ["a failed read", () => new Error("rpc down"), "The delivery could not be checked."],
    ["no delivery record", () => new DeliveryNotFound(), "No delivery record was found on chain yet."],
    ["a mismatch", () => new ReportDoesNotMatch(hashOf(6), hashOf(99)), "This report was not opened"],
  ] as [string, () => Error, string][])("%s on the first read of another order shows its error page, never the data of the first order", async (_name, error, text) => {
    const { rerender } = await openWith("valid");
    api.delivery.mockRejectedValue(error());
    rerender(page("6"));
    expect(await screen.findByText(text, {}, { timeout: 4000 })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/summary-5|sealed-5/);
    expect(screen.queryByRole("button", { name: "Open report" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Accept|Reject/ })).not.toBeInTheDocument();
  });
});

describe("a decision that waits for another one", () => {
  test("its page has gone and the report turned out to be invalid: the waiting Accept is never sent, and Reject still works", async () => {
    let failReject!: (e: Error) => void;
    api.reject.mockReturnValueOnce(new Promise((_, no) => (failReject = no)));
    api.accept.mockResolvedValue(TX);
    const confirm = async (open: string, action: string) => {
      await userEvent.click(button(open));
      await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: action }));
    };
    const first = await openWith("valid");
    await confirm("Reject", "Reject and refund");
    await waitFor(() => expect(api.reject).toHaveBeenCalledTimes(1));
    first.unmount();

    const second = await openWith("valid");
    await confirm("Accept report", "Accept report");
    second.unmount();

    await openWith("invalid");
    expect(button("Accept report")).toBeDisabled();
    await act(async () => {
      failReject(new TxFailed(null, "Nothing was sent."));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(api.accept).not.toHaveBeenCalled();

    api.reject.mockResolvedValueOnce(TX);
    await confirm("Reject", "Reject and refund");
    await waitFor(() => expect(api.reject).toHaveBeenCalledTimes(2));
    expect(api.accept).not.toHaveBeenCalled();
  });
});

describe("a transaction that runs while the delivery is refreshed", () => {
  const changes: [string, () => void][] = [
    ...failures.map(([name, error]): [string, () => void] => [name, () => void api.delivery.mockRejectedValue(error())]),
    ["another hash that does not match", () => void api.delivery.mockRejectedValue(new ReportDoesNotMatch(hashOf(77), hashOf(5)))],
    ["another hash that matches", () => void api.delivery.mockResolvedValue(deliveryOf("5", hashOf(77)))],
  ];
  const actions = { accept: ["Accept report", "Accept report"], reject: ["Reject", "Reject and refund"] } as const;

  test.each((["accept", "reject"] as const).flatMap((action) => changes.map(([name, change]) => [action, name, change] as const)))(
    "%s, then %s: the dialog shows the failure until it is closed, and nothing is sent twice",
    async (action, _name, change) => {
      let fail!: (e: Error) => void;
      api[action].mockReturnValueOnce(new Promise((_, no) => (fail = no)));
      await openWith("valid");
      const [open, confirm] = actions[action];
      await userEvent.click(button(open));
      await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: confirm }));
      await waitFor(() => expect(api[action]).toHaveBeenCalledTimes(1));

      change();
      await refresh();
      expect(screen.getByRole("alertdialog")).toBeInTheDocument();
      await act(async () => fail(new TxFailed(TX, "Sent, not confirmed.")));
      expect(screen.getByRole("alertdialog")).toHaveTextContent("Sent, not confirmed.");
      expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
      await userEvent.click(button("Close"));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
      expect(api[action]).toHaveBeenCalledTimes(1);
    },
  );
});
