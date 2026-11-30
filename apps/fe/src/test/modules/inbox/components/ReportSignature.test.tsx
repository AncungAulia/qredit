// The Report page with its real review bar. The queries, the unsealing and the signature check are fakes, so each
// test decides when a check ends and with which result.
import type * as React from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Business, Order } from "@/lib/schemas";
import { useDesktopViewport } from "@/test/helpers/wallet";

const wallet = vi.hoisted(() => ({ session: { kind: "none" } as Record<string, unknown> }));
vi.mock("@/modules/wallet/WalletProvider", () => ({
  useWallet: (select: (s: unknown) => unknown) => select({ session: wallet.session, hydrated: true }),
  useWalletApi: () => ({}),
}));
vi.mock("@/modules/wallet/components/ConnectPrompt", () => ({ ConnectPrompt: () => <button type="button">Connect prompt</button> }));
vi.mock("@/modules/wallet/components/RequireReadyWallet", () => ({ useWalletReadiness: () => ({ state: "ready" }), SetupGate: () => null }));
const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: toastError } }));

type Result = "valid" | "missing" | "invalid" | "unchecked";
const api = vi.hoisted(() => ({ open: vi.fn(), check: vi.fn(), accept: vi.fn(), reject: vi.fn(), refetchRefund: vi.fn() }));
/** Records each order whose review bar (or hidden panel) was rendered. */
const refundFor = vi.hoisted(() => vi.fn<(id: string) => undefined>());
const data = vi.hoisted(() => ({
  orders: {} as Record<string, unknown>,
  deliveries: {} as Record<string, unknown>,
  deliveryError: null as unknown,
  refund: { data: 200_000n as bigint | undefined, isError: false },
}));
vi.mock("@/modules/inbox/api/useInbox", () => ({
  useReportContextQuery: (_v: string, id: string) => ({ data: data.orders[id], isError: false }),
  useDeliveryQuery: (_v: string, id: string) => ({ data: data.deliveries[id], isError: data.deliveryError !== null, error: data.deliveryError }),
  useOpenReport: () => api.open,
  useReportSignature: () => api.check,
  useReviewEndTxQuery: () => ({ data: undefined }),
  useInboxActions: () => ({ accept: api.accept, reject: api.reject }),
  useRejectRefundQuery: (_v: string, id: string) => refundFor(id) ?? ({ ...data.refund, isFetching: false, refetch: api.refetchRefund }),
}));

// The real parser, unless a test replaces it.
const parser = vi.hoisted(() => ({ replace: null as null | (() => never) }));
vi.mock("@/modules/inbox/schemas/report.schema", async (orig) => {
  const real = await orig<typeof import("@/modules/inbox/schemas/report.schema")>();
  return { ...real, parseReport: (raw: unknown) => (parser.replace ? parser.replace() : real.parseReport(raw)) };
});

import { ReportUnreadable } from "@qredit/qore/seal-shared";
import { TxFailed } from "@/modules/wallet/signer";
import { ReportDoesNotMatch } from "@/modules/inbox/api/inbox.api";
import { ReportPage } from "@/modules/inbox/components/ReportPage";

const ME = "0x70997970c51812dc3a010c7d01b50e0d17dc79c8";
const VAULT = "0x37bbb37dd96a973a22ca64bc809a8bc4d54b03d4";
const VAULT_B = "0x1111111111111111111111111111111111111111";
const TX = `0x${"ab".repeat(32)}`;
const hashOf = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as `0x${string}`;
const business = { slug: "counterparty-check", name: "Counterparty Check", vault: VAULT, version: 2, services: [{ id: 1, name: "Counterparty risk grade", priceUnits: 250_000n }] } as unknown as Business;
const SIGNATURE = "SIGNATURETEXT";
const reportOf = (mark: string, extra: object = {}) => ({
  v: 1,
  business: "counterparty-check",
  subject: `subject-${mark}`,
  verdict: { label: "A", rule: "otherwise" },
  facts: { someFact: `fact-${mark}` },
  findings: [`finding-${mark}`],
  summary: `summary-${mark}`,
  notes: [`note-${mark}`],
  notice: `notice-${mark}`,
  generatedBy: `model-${mark}`,
  createdAt: "2026-11-25T14:30:00.000Z",
  laterField: `later-${mark}`,
  auth: { scheme: "ml-dsa-87", signer: ME, signature: SIGNATURE },
  ...extra,
});
const MARKS = /(subject|fact|finding|summary|note|notice|model|later)-(five|six)|SIGNATURETEXT/;

/** The clock of the page is read when it mounts and then every 30 s, so a slow test needs a time that was already past then. */
const LONG_AGO = new Date(Date.now() - 3_600_000);
const setOrder = (id: string, over: Partial<Order> = {}) => {
  data.orders[id] = {
    business,
    order: {
      vault: VAULT, orderId: id, buyer: ME, serviceId: 1, price: 250_000n, status: "in_review", placedBlock: 100, refund: null,
      deadline: new Date(Date.now() + 3_600_000), reviewEnds: new Date(Date.now() + 23 * 3_600_000 + 14.5 * 60_000), ...over,
    },
  };
};
const deliver = (id: string, hash = hashOf(Number(id))) => {
  data.deliveries[id] = { envelopeHash: hash, deliveredTx: TX, blockNumber: 10_671_204, deliveredAt: null, text: "sealed" };
};

/** A check that ends when the test says so. */
function nextCheck() {
  let end!: (r: Result) => void;
  let fail!: (e: Error) => void;
  api.check.mockImplementationOnce(() => new Promise<Result>((ok, no) => ((end = ok), (fail = no))));
  return { end: (r: Result) => act(async () => end(r)), fail: () => act(async () => fail(new Error("chunk"))) };
}

const page = (id = "5", vault = VAULT) => <ReportPage vault={vault as `0x${string}`} orderId={id} />;
const button = (name: string) => screen.getByRole("button", { name });
const openReport = () => userEvent.click(button("Open report"));
const acceptButton = () => button("Accept report");
const rejectButton = () => button("Reject");
const retry = () => button("Try again to check the signature");
/** The whole document, so a dialog, the title or an attribute cannot hold the report either. */
const everything = () => document.documentElement.outerHTML;
const expectNoContent = () => expect(everything()).not.toMatch(MARKS);
const card = (title: string) => screen.getByText(title).closest("li")!;
const dotOf = (title: string) => card(title).querySelector("[data-tone]")!.getAttribute("data-tone");

async function openWith(result: Result) {
  api.check.mockResolvedValueOnce(result);
  const view = render(page());
  await openReport();
  await screen.findByText("Opened with your key");
  return view;
}

beforeEach(() => {
  vi.clearAllMocks();
  api.check.mockReset();
  api.open.mockReset().mockImplementation(async (_v: string, id: string) => ({ report: reportOf(id === "5" ? "five" : "six"), envelopeHash: hashOf(Number(id)), deliveredTx: TX }));
  useDesktopViewport();
  parser.replace = null;
  document.title = "";
  wallet.session = { kind: "test", evm: ME, address: "qor1x", sealKeys: {} };
  data.orders = {};
  data.deliveries = {};
  data.deliveryError = null;
  data.refund = { data: 200_000n, isError: false };
  setOrder("5");
  deliver("5");
});

describe("the fourth card", () => {
  test("valid: signed by the business, the report is shown and both decisions are open", async () => {
    await openWith("valid");
    expect(card("Signed by the business")).toHaveTextContent("ML-DSA-87, checked with its on-chain key");
    expect(dotOf("Signed by the business")).toBe("ok");
    expect(screen.getByText("summary-five")).toBeInTheDocument();
    expect(acceptButton()).toBeEnabled();
    expect(rejectButton()).toBeEnabled();
    expect(button("Download report")).toBeEnabled();
    expect(screen.getByText(/^Review this report · /)).toBeInTheDocument();
    expect(everything()).not.toContain(SIGNATURE);
    expect(screen.queryByText("Auth")).not.toBeInTheDocument();
  });

  test("missing: not signed, and everything else works as before", async () => {
    await openWith("missing");
    expect(card("Not signed")).toHaveTextContent("This report has no signature");
    expect(dotOf("Not signed")).toBe("none");
    expect(screen.getByText("summary-five")).toBeInTheDocument();
    expect(acceptButton()).toBeEnabled();
    expect(rejectButton()).toBeEnabled();
    expect(button("Download report")).toBeEnabled();
  });

  test("an older delivery of a v1 vault opens as not signed, without a review bar", async () => {
    setOrder("5", { status: "delivered", reviewEnds: null });
    data.orders["5"] = { ...(data.orders["5"] as object), business: { ...business, version: 1 } };
    api.open.mockResolvedValueOnce({ report: reportOf("five", { auth: undefined }), envelopeHash: hashOf(5), deliveredTx: TX });
    await openWith("missing");
    expect(screen.getByText("Not signed")).toBeInTheDocument();
    expect(screen.getByText("summary-five")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Accept|Reject/ })).not.toBeInTheDocument();
  });

  test("unchecked: the report is shown with the warning and both decisions stay open", async () => {
    await openWith("unchecked");
    expect(card("Signature not checked")).toHaveTextContent("The chain did not respond");
    expect(dotOf("Signature not checked")).toBe("warning");
    expect(within(card("Signature not checked")).getByRole("button", { name: "Try again to check the signature" })).toHaveTextContent("Try again");
    expect(screen.getByText("summary-five")).toBeInTheDocument();
    expect(acceptButton()).toBeEnabled();
    expect(rejectButton()).toBeEnabled();
  });

  test("sealed, and while the chain is still read: not checked yet", () => {
    const { rerender } = render(page());
    expect(card("Signature not checked yet")).toHaveTextContent("Checked after the report is opened");
    expect(dotOf("Signature not checked yet")).toBe("idle");
    data.deliveries = {};
    rerender(page());
    expect(screen.getByText("Checking the delivery")).toBeInTheDocument();
    expect(card("Signature not checked yet")).toBeInTheDocument();
  });

  test("a mismatched envelope: not checked, because the report was not opened", () => {
    data.deliveryError = new ReportDoesNotMatch(hashOf(1), hashOf(2));
    render(page());
    expect(card("Signature not checked")).toHaveTextContent("The report was not opened");
    expect(dotOf("Signature not checked")).toBe("idle");
    expect(screen.queryByRole("button", { name: /Try again/ })).not.toBeInTheDocument();
  });

  test("the result is in a status region, so it is announced", async () => {
    await openWith("valid");
    expect(screen.getByText("Signed by the business").closest('[role="status"]')).not.toBeNull();
  });
});

describe("invalid", () => {
  test("no part of the report is rendered, and Download is gone", async () => {
    await openWith("invalid");
    expect(card("The signature does not match")).toHaveTextContent("The report cannot be trusted");
    expect(dotOf("The signature does not match")).toBe("failed");
    expect(screen.getByRole("alert")).toHaveTextContent("This report is hidden");
    expectNoContent();
    expect(document.title).toBe("");
    expect(screen.queryByText("Risk grade")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download report" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the inbox" })).toHaveAttribute("href", "/inbox");
  });

  test("while it can be rejected, the panel names the refund, Accept is blocked and Reject works", async () => {
    data.refund.data = 123_400n;
    api.reject.mockResolvedValue(TX);
    await openWith("invalid");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The signature does not match the business's on-chain key, so the report cannot be trusted. Reject it before the review ends to receive your 0.1234 fUSD refund.",
    );
    expect(screen.getByText("Reject this report · 23 h 14 min left")).toBeInTheDocument();
    expect(acceptButton()).toBeDisabled();
    acceptButton().focus();
    await userEvent.keyboard("{Enter} ");
    await userEvent.click(acceptButton());
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await userEvent.click(rejectButton());
    await userEvent.click(await screen.findByRole("button", { name: "Reject and refund" }));
    await waitFor(() => expect(api.reject).toHaveBeenCalledWith(VAULT, "5"));
    expect(api.accept).not.toHaveBeenCalled();
    // The decision is confirmed on chain while the backend still lists the order as in review.
    await waitFor(() => expect(screen.queryByText(/Reject it before/)).not.toBeInTheDocument());
    expect(screen.getByText("This report is hidden")).toBeInTheDocument();
  });

  test("a refund that is not known gives no amount, and its read can be repeated", async () => {
    data.refund = { data: undefined, isError: true };
    await openWith("invalid");
    expect(screen.getByText(/Reject it before the review ends to receive your refund\./)).toBeInTheDocument();
    expect(everything()).not.toMatch(/\d fUSD/);
    expect(rejectButton()).toBeDisabled();
    await userEvent.click(button("Try again to read the refund"));
    expect(api.refetchRefund).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["settled", { status: "settled" }],
    ["rejected", { status: "rejected", refund: 200_000n }],
    ["delivered by a v1 vault", { status: "delivered", reviewEnds: null }],
    ["past its review", { reviewEnds: LONG_AGO }],
    ["placed by another account", { buyer: "0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc" }],
  ] as [string, Partial<Order>][])("an order that is %s gets no advice to reject", async (_name, over) => {
    setOrder("5", over);
    await openWith("invalid");
    expect(screen.getByText("The signature does not match the business's on-chain key, so the report cannot be trusted.")).toBeInTheDocument();
    expect(everything()).not.toMatch(/Reject it|Reject this report/);
    expect(screen.queryByRole("button", { name: /^(Accept|Reject)/ })).not.toBeInTheDocument();
    expectNoContent();
  });
});

describe("while the first check runs", () => {
  test("the page keeps its opening state, shows nothing of the report, blocks Accept and offers Reject", async () => {
    const check = nextCheck();
    const seen: string[] = [];
    const observer = new MutationObserver(() => seen.push(everything()));
    observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
    render(page());
    expect(acceptButton()).toBeDisabled();
    expect(rejectButton()).toBeDisabled();
    await openReport();
    await waitFor(() => expect(api.check).toHaveBeenCalledWith({ vault: VAULT, orderId: "5", report: reportOf("five"), deliveredTx: TX }));
    expect(screen.getByText("Opening your report")).toBeInTheDocument();
    expect(screen.getByText("Opening with your key")).toBeInTheDocument();
    expect(screen.getByText("Signature not checked yet")).toBeInTheDocument();
    expect(acceptButton()).toBeDisabled();
    expect(rejectButton()).toBeEnabled();
    expect(button("Download report")).toBeDisabled();
    expectNoContent();
    await check.end("invalid");
    expect(screen.getByText("This report is hidden")).toBeInTheDocument();
    await act(async () => {});
    observer.disconnect();
    expect(seen.length).toBeGreaterThan(0);
    for (const html of seen) expect(html).not.toMatch(MARKS);
  });

  test("a check that cannot run at all shows no report, and the report can be opened again", async () => {
    const check = nextCheck();
    render(page());
    await openReport();
    await waitFor(() => expect(api.check).toHaveBeenCalled());
    await check.fail();
    // The report was unsealed, so the page does not say that it is still sealed or could not be opened.
    expect(screen.getByRole("alert")).toHaveTextContent("The report could not be checked");
    expect(screen.getByText("Open it again to repeat the check.")).toBeInTheDocument();
    expect(screen.getByText("Opened with your key")).toBeInTheDocument();
    expect(card("Signature not checked")).toHaveTextContent("Open the report again to check it");
    expect(dotOf("Signature not checked")).toBe("idle");
    expect(screen.getByText("Signature not checked").closest('[role="status"]')).toHaveAttribute("tabindex", "-1");
    expect(within(card("Signature not checked")).queryByRole("button")).not.toBeInTheDocument();
    for (const wrong of ["Signature not checked yet", "Checked after the report is opened", "The chain did not respond", "Your report is sealed", "Not opened yet", "The report could not be opened. Please try again."]) {
      expect(screen.queryByText(wrong)).not.toBeInTheDocument();
    }
    expectNoContent();
    expect(acceptButton()).toBeDisabled();
    expect(button("Open report")).toBeEnabled();
  });

  test("after that failure the report was still unsealed: Reject works, also while it is opened again, and Accept stays blocked", async () => {
    api.reject.mockResolvedValue(TX);
    const check = nextCheck();
    render(page());
    await openReport();
    await waitFor(() => expect(api.check).toHaveBeenCalled());
    await check.fail();
    expect(rejectButton()).toBeEnabled();
    expect(acceptButton()).toBeDisabled();
    expect(screen.queryByText(/Open the report below to accept or reject it/)).not.toBeInTheDocument();

    // Opening again is slow: what is known about this report does not change.
    let reopen!: (v: unknown) => void;
    api.open.mockReturnValueOnce(new Promise((resolve) => (reopen = resolve)));
    await openReport();
    await waitFor(() => expect(api.open).toHaveBeenCalledTimes(2));
    expect(card("Signature not checked yet")).toHaveTextContent("Checked after the report is opened");
    expect(screen.queryByText("Open the report again to check it")).not.toBeInTheDocument();
    expect(rejectButton()).toBeEnabled();
    expect(acceptButton()).toBeDisabled();
    api.check.mockResolvedValueOnce("valid");
    await act(async () => reopen({ report: reportOf("five"), envelopeHash: hashOf(5), deliveredTx: TX }));
    expect(screen.getByText("summary-five")).toBeInTheDocument();
    expect(acceptButton()).toBeEnabled();
    await userEvent.click(rejectButton());
    await userEvent.click(await screen.findByRole("button", { name: "Reject and refund" }));
    await waitFor(() => expect(api.reject).toHaveBeenCalledWith(VAULT, "5"));
  });

  test.each([
    ["another order", () => ["6"]],
    ["another wallet", () => ((wallet.session = { kind: "test", evm: ME, address: "qor1x", sealKeys: {} }), ["5"])],
  ] as [string, () => Parameters<typeof page>][])("a report unsealed for one does not enable Reject for %s", async (_name, change) => {
    setOrder("6");
    deliver("6");
    const check = nextCheck();
    const { rerender } = render(page());
    await openReport();
    await waitFor(() => expect(api.check).toHaveBeenCalled());
    await check.fail();
    rerender(page(...change()));
    expect(rejectButton()).toBeDisabled();
    api.open.mockReturnValueOnce(new Promise(() => {}));
    await openReport();
    await waitFor(() => expect(api.open).toHaveBeenCalledTimes(2));
    expect(rejectButton()).toBeDisabled();
  });

  test.each([
    ["cannot be opened with this wallet", () => new ReportUnreadable("no")],
    ["fails to unseal", () => new Error("no")],
  ])("a report that %s keeps both decisions blocked", async (_name, error) => {
    api.open.mockRejectedValueOnce(error());
    render(page());
    await openReport();
    await screen.findByText(/cannot be opened with this wallet|could not be opened/);
    expect(card("Signature not checked yet")).toHaveTextContent("Checked after the report is opened");
    expect(screen.queryByText("Open the report again to check it")).not.toBeInTheDocument();
    expect(acceptButton()).toBeDisabled();
    expect(rejectButton()).toBeDisabled();
    expect(api.check).not.toHaveBeenCalled();
  });
});

describe("Try again", () => {
  test.each([
    ["valid", "Signed by the business"],
    ["missing", "Not signed"],
    ["invalid", "The signature does not match"],
    ["unchecked", "Signature not checked"],
  ] as [Result, string][])("repeats only the check and ends as %s", async (result, title) => {
    await openWith("unchecked");
    const check = nextCheck();
    await userEvent.click(retry());
    const busy = button("Checking the signature");
    expect(busy).toHaveTextContent("Checking");
    expect(busy).toHaveAttribute("aria-disabled", "true");
    expect(busy).toHaveFocus();
    expect(dotOf("Signature not checked")).toBe("working");
    expect(screen.getByText("summary-five")).toBeInTheDocument();
    expect(acceptButton()).toBeDisabled();
    expect(rejectButton()).toBeEnabled();
    await userEvent.click(busy);
    await userEvent.keyboard("{Enter}");
    expect(api.check).toHaveBeenCalledTimes(2);

    await check.end(result);
    expect(screen.getByText(title)).toBeInTheDocument();
    expect(api.open).toHaveBeenCalledTimes(1);
    if (result === "invalid") {
      expectNoContent();
      expect(acceptButton()).toBeDisabled();
    } else {
      expect(screen.getByText("summary-five")).toBeInTheDocument();
      expect(acceptButton()).toBeEnabled();
    }
    if (result === "unchecked") {
      expect(retry()).toBeEnabled();
      const again = nextCheck();
      await userEvent.click(retry());
      await again.end("valid");
      expect(screen.getByText("Signed by the business")).toBeInTheDocument();
    }
  });

  test("two presses in the same moment run one check", async () => {
    await openWith("unchecked");
    nextCheck();
    const target = retry();
    act(() => {
      target.click();
      target.click();
    });
    expect(api.check).toHaveBeenCalledTimes(2);
  });

  test("an error leaves the report unchecked and the button usable again", async () => {
    await openWith("unchecked");
    const check = nextCheck();
    await userEvent.click(retry());
    await check.fail();
    expect(retry()).not.toHaveAttribute("aria-disabled", "true");
    expect(dotOf("Signature not checked")).toBe("warning");
    expect(screen.getByText("summary-five")).toBeInTheDocument();
    const again = nextCheck();
    await userEvent.click(retry());
    await again.end("valid");
    expect(screen.getByText("Signed by the business")).toBeInTheDocument();
  });

  test("nothing is checked again on its own", async () => {
    const { rerender } = await openWith("unchecked");
    for (let i = 0; i < 5; i++) rerender(page());
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(api.check).toHaveBeenCalledTimes(1);
  });
});

describe("a transaction that is running when the review ends", () => {
  const started = {
    accept: { open: "Accept report", confirm: "Accept report" },
    reject: { open: "Reject", confirm: "Reject and refund" },
  };
  const ends: [string, Partial<Order>, RegExp][] = [
    ["its time passes", { reviewEnds: LONG_AGO }, /The review ended without a rejection/],
    ["the backend lists it as settled", { status: "settled" }, /Accepted\. The sale settled/],
    ["the backend lists it as rejected", { status: "rejected", refund: 200_000n }, /You rejected this report/],
  ];
  test.each(["accept", "reject"].flatMap((action) => ends.map((e) => [action, ...e])) as ["accept" | "reject", ...(typeof ends)[number]][])(
    "%s, and %s: the dialog stays and shows a failure that may have moved funds",
    async (action, _why, over, note) => {
      let fail!: (e: Error) => void;
      api[action].mockReturnValueOnce(new Promise((_, no) => (fail = no)));
      const { rerender } = await openWith("valid");
      await userEvent.click(button(started[action].open));
      await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: started[action].confirm }));
      await waitFor(() => expect(api[action]).toHaveBeenCalledTimes(1));

      setOrder("5", over);
      rerender(page());
      expect(screen.getByRole("alertdialog")).toBeInTheDocument();
      await act(async () => fail(new TxFailed(TX as `0x${string}`, "The transaction was sent but was not confirmed in time.")));
      expect(screen.getByRole("alertdialog")).toHaveTextContent("The transaction was sent but was not confirmed in time.");
      expect(screen.getByRole("link", { name: "Open the inbox" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();

      await userEvent.click(button("Close"));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
      expect(screen.getByText(note)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^(Accept|Reject)/ })).not.toBeInTheDocument();
      await waitFor(() => expect(document.activeElement).toHaveAttribute("role", "status"));
    },
  );

  test.each(["accept", "reject"] as const)("%s failed without sending anything after the order was settled: it is not offered again", async (action) => {
    let fail!: (e: Error) => void;
    api[action].mockReturnValueOnce(new Promise((_, no) => (fail = no)));
    const { rerender } = await openWith("valid");
    await userEvent.click(button(started[action].open));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: started[action].confirm }));
    await waitFor(() => expect(api[action]).toHaveBeenCalledTimes(1));
    setOrder("5", { status: "settled" });
    rerender(page());
    await act(async () => fail(new TxFailed(null, "Nothing was sent.")));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Nothing was sent.");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  test.each(["accept", "reject"] as const)("the backend lists the order as not delivered during the %s: the same dialog stays and shows the failure", async (action) => {
    let fail!: (e: Error) => void;
    api[action].mockReturnValueOnce(new Promise((_, no) => (fail = no)));
    const { rerender } = await openWith("valid");
    await userEvent.click(button(started[action].open));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: started[action].confirm }));
    await waitFor(() => expect(api[action]).toHaveBeenCalledTimes(1));
    setOrder("5", { status: "claimed" });
    rerender(page());
    // On this page the bar has another position, so only its key keeps the dialog.
    expect(screen.getByText("Waiting for the agent")).toBeInTheDocument();
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    await act(async () => fail(new TxFailed(TX as `0x${string}`, "Sent, not confirmed.")));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Sent, not confirmed.");
  });

  test("leaving the order while its transaction runs does not keep its bar after the review", async () => {
    setOrder("6");
    deliver("6");
    api.accept.mockReturnValueOnce(new Promise(() => {}));
    const { rerender } = await openWith("valid");
    await userEvent.click(acceptButton());
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Accept report" }));
    await waitFor(() => expect(api.accept).toHaveBeenCalledTimes(1));
    rerender(page("6"));
    setOrder("5", { status: "settled" });
    rerender(page("5"));
    expect(screen.getByText(/Accepted\. The sale settled/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /this report/ })).not.toBeInTheDocument();
  });

  test("a dialog whose transaction has not started does not keep the bar", async () => {
    const { rerender } = await openWith("valid");
    await userEvent.click(rejectButton());
    await screen.findByRole("alertdialog");
    setOrder("5", { status: "settled" });
    rerender(page());
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(api.reject).not.toHaveBeenCalled();
  });
});

describe("decisions on two orders in one page", () => {
  const UNKNOWN = (text: string) => new TxFailed(TX as `0x${string}`, text);
  const slowAccept = () => {
    let ok!: (hash: string) => void;
    let no!: (e: Error) => void;
    api.accept.mockImplementationOnce(() => new Promise((resolve, reject) => ((ok = resolve), (no = reject))));
    return { end: () => act(async () => ok(TX)), fail: (text: string) => act(async () => no(UNKNOWN(text))) };
  };
  const startAccept = async (calls: number) => {
    await userEvent.click(acceptButton());
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Accept report" }));
    await waitFor(() => expect(api.accept).toHaveBeenCalledTimes(calls));
  };
  const goTo = async (rerender: (ui: React.ReactElement) => void, id: string) => {
    rerender(page(id));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    api.check.mockResolvedValueOnce("valid");
    await openReport();
    await screen.findByText(id === "5" ? "summary-five" : "summary-six");
  };
  beforeEach(() => {
    api.accept.mockReset();
    setOrder("6");
    deliver("6");
  });

  test.each(["works", "fails"])("the first order's accept %s while the second runs: the second keeps its dialog and shows its failure", async (how) => {
    const { rerender } = await openWith("valid");
    const five = slowAccept();
    await startAccept(1);
    await goTo(rerender, "6");
    const six = slowAccept();
    await startAccept(2);
    if (how === "works") await five.end();
    else await five.fail("Order five is not confirmed.");
    setOrder("6", { status: "settled" });
    rerender(page("6"));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    await six.fail("Order six is not confirmed.");
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Order six is not confirmed.");
    expect(screen.queryByText("Order five is not confirmed.")).not.toBeInTheDocument();
  });

  test("the second order ends first: closing its result does not touch the first", async () => {
    const { rerender } = await openWith("valid");
    const five = slowAccept();
    await startAccept(1);
    await goTo(rerender, "6");
    const six = slowAccept();
    await startAccept(2);
    await six.fail("Order six is not confirmed.");
    await userEvent.click(button("Close"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    await five.end();
    setOrder("6", { reviewEnds: LONG_AGO });
    rerender(page("6"));
    expect(screen.getByText(/The review ended without a rejection/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /this report/ })).not.toBeInTheDocument();
  });

  test("an order that is opened again keeps its new dialog when its old run ends", async () => {
    const { rerender } = await openWith("valid");
    const old = slowAccept();
    await startAccept(1);
    await goTo(rerender, "6");
    await goTo(rerender, "5");
    const next = slowAccept();
    await startAccept(2);
    await old.end();
    setOrder("5", { status: "settled" });
    rerender(page("5"));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    await next.fail("The new run is not confirmed.");
    expect(screen.getByRole("alertdialog")).toHaveTextContent("The new run is not confirmed.");
  });

  test("a confirmed decision on one order does not bring back a wrong note on the other", async () => {
    const { rerender } = await openWith("valid");
    const five = slowAccept();
    await startAccept(1);
    await goTo(rerender, "6");
    api.reject.mockResolvedValueOnce(TX);
    await userEvent.click(rejectButton());
    await userEvent.click(await screen.findByRole("button", { name: "Reject and refund" }));
    await screen.findByText(/Your decision is confirmed on chain/);
    await five.end();
    setOrder("6", { reviewEnds: LONG_AGO });
    rerender(page("6"));
    expect(screen.queryByText(/The review ended without a rejection/)).not.toBeInTheDocument();
  });
});

describe("a result that is still open on one order never brings up the bar of another", () => {
  const start = async (id: string) => {
    let end!: (hash: string) => void;
    let fail!: (e: Error) => void;
    api.accept.mockReset().mockImplementationOnce(() => new Promise((ok, no) => ((end = ok), (fail = no))));
    api.check.mockResolvedValueOnce("valid");
    const view = render(page(id));
    await openReport();
    await screen.findByText(id === "5" ? "summary-five" : "summary-six");
    await userEvent.click(acceptButton());
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Accept report" }));
    await waitFor(() => expect(api.accept).toHaveBeenCalledTimes(1));
    return { ...view, end: () => act(async () => end(TX)), fail: () => act(async () => fail(new TxFailed(TX as `0x${string}`, "Sent, not confirmed."))) };
  };

  test.each([
    ["5", "6", "ends after the buyer has left it"],
    ["6", "5", "ends after the buyer has left it"],
    ["5", "6", "failed, and its result is open"],
    ["6", "5", "failed, and its result is open"],
  ])("order %s, then the settled order %s: the first run %s", async (first, other, how) => {
    for (const id of ["5", "6"]) {
      setOrder(id, id === other ? { status: "settled" } : {});
      deliver(id);
    }
    const run = await start(first);
    if (how.startsWith("failed")) await run.fail();
    refundFor.mockClear();
    run.rerender(page(other));
    if (!how.startsWith("failed")) await run.end();
    expect(screen.getByText(/Accepted\. The sale settled/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /this report/ })).not.toBeInTheDocument();
    // Not for one render either: the bar of the settled order never existed.
    expect(refundFor.mock.calls.flat()).not.toContain(other);
  });
});

describe("what the page shows changes while a transaction runs", () => {
  const steps = { accept: ["Accept report", "Accept report"], reject: ["Reject", "Reject and refund"] } as const;
  const rerendered = (rerender: (ui: React.ReactElement) => void, change: () => void) => {
    change();
    rerender(page());
  };
  const changes: [string, () => void, () => void][] = [
    ["a delivery error with the checked data", () => void (data.deliveryError = new Error("rpc down")), () => void (data.deliveryError = null)],
    ["a delivery that is read from the start", () => void delete data.deliveries["5"], () => deliver("5")],
    ["a delivery error without data", () => (delete data.deliveries["5"], void (data.deliveryError = new Error("rpc down"))), () => (deliver("5"), void (data.deliveryError = null))],
    ["another hash on chain that does not match", () => void (data.deliveryError = new ReportDoesNotMatch(hashOf(99), hashOf(5))), () => void (data.deliveryError = null)],
  ];
  const orders: [string, Partial<Order>][] = [
    ["stays in review", {}],
    ["is settled meanwhile", { status: "settled" }],
    ["passes its review time meanwhile", { reviewEnds: LONG_AGO }],
  ];

  test.each(
    (["accept", "reject"] as const).flatMap((action) => changes.flatMap(([name, on, off]) => orders.map(([state, over]) => [action, name, state, on, off, over] as const))),
  )("%s, %s, and the order %s: the failure stays through the change and back, and nothing can be sent until it is closed", async (action, _name, _state, on, off, over) => {
    let fail!: (e: Error) => void;
    api.accept.mockReset();
    api.reject.mockReset();
    api[action].mockReturnValueOnce(new Promise((_, no) => (fail = no)));
    const { rerender } = await openWith("valid");
    await userEvent.click(button(steps[action][0]));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: steps[action][1] }));
    await waitFor(() => expect(api[action]).toHaveBeenCalledTimes(1));

    rerendered(rerender, () => (on(), setOrder("5", over)));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    await act(async () => fail(new TxFailed(TX as `0x${string}`, "Sent, not confirmed.")));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Sent, not confirmed.");

    rerendered(rerender, off);
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Sent, not confirmed.");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    // Behind the dialog too: pressing the buttons of the bar neither replaces the result nor sends.
    for (const name of ["Accept report", "Reject"]) {
      const hiddenButton = screen.getByRole("button", { name, hidden: true });
      expect(hiddenButton).toBeDisabled();
      act(() => hiddenButton.click());
    }
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Sent, not confirmed.");
    expect(api.accept.mock.calls.length + api.reject.mock.calls.length).toBe(1);

    await userEvent.click(button("Close"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    if (Object.keys(over).length > 0) expect(screen.queryByRole("region", { name: /this report/ })).not.toBeInTheDocument();
  });
});

describe("after a decision was confirmed here, until the backend lists it", () => {
  test.each([
    ["during", "reject"], ["during", "accept"], ["after", "reject"], ["after", "accept"],
  ] as const)("the review time passes %s the %s: no note says that the review ended without a rejection", async (when, action) => {
    let ok!: (hash: string) => void;
    api[action].mockReturnValueOnce(new Promise((resolve) => (ok = resolve)));
    const { rerender } = await openWith("valid");
    await userEvent.click(button(action === "accept" ? "Accept report" : "Reject"));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: action === "accept" ? "Accept report" : "Reject and refund" }));
    await waitFor(() => expect(api[action]).toHaveBeenCalledTimes(1));
    const pass = () => {
      setOrder("5", { reviewEnds: LONG_AGO });
      rerender(page());
    };
    if (when === "during") pass();
    await act(async () => ok(TX));
    if (when === "after") pass();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(screen.queryByText(/The review ended without a rejection/)).not.toBeInTheDocument();
    // The backend then lists the decision, and its own note shows.
    setOrder("5", action === "accept" ? { status: "settled" } : { status: "rejected", refund: 200_000n });
    rerender(page());
    expect(screen.getByText(action === "accept" ? /Accepted\. The sale settled/ : /You rejected this report/)).toBeInTheDocument();
  });

  test("without a decision the note still shows", async () => {
    const { rerender } = await openWith("valid");
    setOrder("5", { reviewEnds: LONG_AGO });
    rerender(page());
    expect(screen.getByText(/The review ended without a rejection/)).toBeInTheDocument();
  });
});

describe("a refused action and another wallet", () => {
  const OTHER = "0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc";
  const steps = { accept: ["Accept report", "Accept report"], reject: ["Reject", "Reject and refund"] } as const;
  const refuse = async (action: "accept" | "reject") => {
    api[action].mockReset().mockRejectedValue(new TxFailed(null, "Nothing was sent."));
    const view = await openWith("valid");
    await userEvent.click(button(steps[action][0]));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: steps[action][1] }));
    await screen.findByText("Nothing was sent.");
    expect(button("Try again")).toBeInTheDocument();
    return view;
  };

  test.each(
    (["accept", "reject"] as const).flatMap((action) => [
      [action, "another wallet", { kind: "test", evm: OTHER, address: "qor1y", sealKeys: {} }] as const,
      [action, "a locked wallet", { kind: "locked", address: "qor1x" }] as const,
      [action, "no wallet", { kind: "none" }] as const,
    ]),
  )("a refused %s, then %s: the result stays and no retry is offered", async (action, _name, session) => {
    const { rerender } = await refuse(action);
    wallet.session = session;
    rerender(page());
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Nothing was sent.");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    await userEvent.click(button("Close"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(api[action]).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("region", { name: /this report/ })).not.toBeInTheDocument();
  });

  test("the same wallet that is no longer the buyer of the order gets no retry", async () => {
    const { rerender } = await refuse("reject");
    setOrder("5", { buyer: OTHER as `0x${string}` });
    rerender(page());
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Nothing was sent.");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  test("the same wallet can still retry a refused reject", async () => {
    await refuse("reject");
    await userEvent.click(button("Try again"));
    await waitFor(() => expect(api.reject).toHaveBeenCalledTimes(2));
  });

  test("another wallet does not affect an action that has already started", async () => {
    let fail!: (e: Error) => void;
    api.reject.mockReset().mockReturnValueOnce(new Promise((_, no) => (fail = no)));
    const { rerender } = await openWith("valid");
    await userEvent.click(rejectButton());
    await userEvent.click(await screen.findByRole("button", { name: "Reject and refund" }));
    await waitFor(() => expect(api.reject).toHaveBeenCalledTimes(1));
    wallet.session = { kind: "test", evm: OTHER, address: "qor1y", sealKeys: {} };
    rerender(page());
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Rejecting the report");
    await act(async () => fail(new TxFailed(TX as `0x${string}`, "Sent, not confirmed.")));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Sent, not confirmed.");
  });
});

describe("where the keyboard focus goes", () => {
  const focusRetry = async () => {
    const check = nextCheck();
    retry().focus();
    await userEvent.keyboard("{Enter}");
    expect(button("Checking the signature")).toHaveFocus();
    return check;
  };

  test.each([
    ["valid", "Signed by the business"],
    ["missing", "Not signed"],
  ] as [Result, string][])("Try again had focus and ends as %s: the text of the card gets it", async (result, title) => {
    await openWith("unchecked");
    const check = await focusRetry();
    await check.end(result);
    expect(document.activeElement).toHaveAttribute("role", "status");
    expect(document.activeElement).toHaveTextContent(title);
  });

  test("Try again had focus and the report becomes hidden: the heading of the panel gets it", async () => {
    await openWith("unchecked");
    const check = await focusRetry();
    await check.end("invalid");
    expect(screen.getByRole("heading", { name: "This report is hidden" })).toHaveFocus();
  });

  test("Try again had focus and the report stays unchecked, or the check fails: the button keeps it", async () => {
    await openWith("unchecked");
    await (await focusRetry()).end("unchecked");
    expect(retry()).toHaveFocus();
    await (await focusRetry()).fail();
    expect(retry()).toHaveFocus();
  });

  test.each(["valid", "missing", "invalid", "unchecked"] as Result[])("focus elsewhere stays where it is when the check ends as %s", async (result) => {
    await openWith("unchecked");
    const check = await focusRetry();
    const elsewhere = screen.getByRole("link", { name: "Inbox" });
    elsewhere.focus();
    await check.end(result);
    expect(elsewhere).toHaveFocus();
  });

  test("the first result never moves the focus", async () => {
    const check = nextCheck();
    render(page());
    await openReport();
    await waitFor(() => expect(api.check).toHaveBeenCalled());
    const elsewhere = screen.getByRole("link", { name: "Inbox" });
    elsewhere.focus();
    await check.end("invalid");
    expect(elsewhere).toHaveFocus();
  });

  test("the review ends while the Accept dialog is open: focus goes to the signature card, not to the body", async () => {
    const { rerender } = await openWith("valid");
    await userEvent.click(acceptButton());
    await screen.findByRole("alertdialog");
    setOrder("5", { status: "settled" });
    rerender(page());
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toHaveTextContent("Signed by the business"));
    expect(document.activeElement).toHaveAttribute("role", "status");
  });
});

describe("a result belongs to one vault, order, envelope and wallet", () => {
  beforeEach(() => {
    setOrder("6");
    deliver("6");
  });

  const changes: [string, () => Parameters<typeof page>][] = [
    ["order", () => ["6"]],
    ["vault", () => ["5", VAULT_B]],
    ["envelope", () => (deliver("5", hashOf(99)), ["5"])],
    ["wallet", () => ((wallet.session = { kind: "test", evm: ME, address: "qor1x", sealKeys: {} }), ["5"])],
  ];

  test.each(changes)("another %s takes the report off the page in the same render", async (_name, change) => {
    const { rerender } = await openWith("valid");
    // rerender commits in one go; nothing is awaited before looking.
    rerender(page(...change()));
    expectNoContent();
    expect(screen.queryByText("Signed by the business")).not.toBeInTheDocument();
    expect(screen.getByText("Your report is sealed")).toBeInTheDocument();
    expect(acceptButton()).toBeDisabled();
  });

  test.each(changes)("another %s during the check: the late answer is ignored", async (_name, change) => {
    const first = nextCheck();
    const { rerender } = render(page());
    await openReport();
    await waitFor(() => expect(api.check).toHaveBeenCalledTimes(1));
    const next = change();
    rerender(page(...next));
    expect(screen.getByText("Your report is sealed")).toBeInTheDocument();
    const second = nextCheck();
    await openReport();
    await waitFor(() => expect(api.check).toHaveBeenCalledTimes(2));
    await first.end("valid");
    expect(screen.getByText("Opening your report")).toBeInTheDocument();
    expectNoContent();
    expect(acceptButton()).toBeDisabled();
    await second.end("invalid");
    expect(screen.getByText("This report is hidden")).toBeInTheDocument();
    expectNoContent();
  });

  test("a late answer of a repeated check is ignored once another order is open", async () => {
    const { rerender } = await openWith("unchecked");
    const late = nextCheck();
    await userEvent.click(retry());
    rerender(page("6"));
    api.check.mockResolvedValueOnce("valid");
    await openReport();
    await screen.findByText("summary-six");
    await late.end("invalid");
    expect(screen.getByText("summary-six")).toBeInTheDocument();
    expect(screen.getByText("Signed by the business")).toBeInTheDocument();
    expect(everything()).not.toMatch(/-five/);
  });

  test("a repeat that is still running for one order does not block Try again for another", async () => {
    const { rerender } = await openWith("unchecked");
    nextCheck();
    await userEvent.click(retry());
    rerender(page("6"));
    api.check.mockResolvedValueOnce("unchecked");
    await openReport();
    await screen.findByText("summary-six");
    const second = nextCheck();
    await userEvent.click(retry());
    expect(api.check).toHaveBeenCalledTimes(4);
    await second.end("valid");
    expect(screen.getByText("Signed by the business")).toBeInTheDocument();
  });

  test("a decision on one order does not hide the review bar of another", async () => {
    api.accept.mockResolvedValue(TX);
    const { rerender } = await openWith("valid");
    await userEvent.click(acceptButton());
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Accept report" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Review this report" })).not.toBeInTheDocument());
    rerender(page("6"));
    expect(screen.getByRole("region", { name: "Review this report" })).toBeInTheDocument();
  });
});

describe("a report in a format this page cannot show", () => {
  const odd = (report: unknown) => api.open.mockResolvedValueOnce({ report, envelopeHash: hashOf(5), deliveredTx: TX });
  const CANNOT = "This report has a format this page cannot show.";

  test.each(["valid", "missing", "unchecked"] as Result[])("its original value is checked, and %s keeps the current handling", async (result) => {
    const value = { odd: "odd-text", auth: { signature: SIGNATURE } };
    odd(value);
    await openWith(result);
    expect(api.check.mock.calls[0]![0].report).toBe(value);
    expect(screen.getByText(CANNOT)).toBeInTheDocument();
    expect(
      screen.getByText(
        "The report was opened with your key and matches the delivery recorded on chain, but its layout is not one this page knows. Download it to read it elsewhere.",
      ),
    ).toBeInTheDocument();
    expect(button("Download report")).toBeEnabled();
    expect(acceptButton()).toBeEnabled();
    expect(rejectButton()).toBeEnabled();
    expect(everything()).not.toMatch(/odd-text|SIGNATURETEXT/);
  });

  test("invalid: it is hidden, and Accept is blocked", async () => {
    odd({ odd: "odd-text", auth: {} });
    await openWith("invalid");
    expect(screen.queryByText(CANNOT)).not.toBeInTheDocument();
    expect(screen.getByText("This report is hidden")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download report" })).not.toBeInTheDocument();
    expect(acceptButton()).toBeDisabled();
    expect(rejectButton()).toBeEnabled();
  });

  test("a value that is not an object is handled too", async () => {
    odd(null);
    await openWith("missing");
    expect(screen.getByText(CANNOT)).toBeInTheDocument();
  });
});

test("a report with a value of 20,000 levels is shown without an error, and a download that fails says so", async () => {
  let value: unknown = 1;
  for (let i = 0; i < 20_000; i++) value = { a: value };
  api.open.mockResolvedValueOnce({ report: reportOf("five", { deepField: value, auth: undefined }), envelopeHash: hashOf(5), deliveredTx: TX });
  await openWith("missing");
  expect(screen.getByText("summary-five")).toBeInTheDocument();
  expect(screen.getByText("This value has too many levels to show.")).toBeInTheDocument();
  await userEvent.click(button("Download report"));
  expect(toastError).toHaveBeenCalledWith("The report could not be downloaded.");
  expect(screen.getByText("summary-five")).toBeInTheDocument();
});

describe("a report made to break the page", () => {
  const opens = (report: unknown) => api.open.mockResolvedValueOnce({ report, envelopeHash: hashOf(5), deliveredTx: TX });

  test.each(["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"])("business %s: the check still runs, and an invalid report is hidden and can be rejected", async (name) => {
    api.reject.mockResolvedValue(TX);
    const report = reportOf("five", { business: name });
    opens(report);
    await openWith("invalid");
    expect(api.check).toHaveBeenCalledWith({ vault: VAULT, orderId: "5", report, deliveredTx: TX });
    expect(screen.getByText("This report is hidden")).toBeInTheDocument();
    expectNoContent();
    expect(acceptButton()).toBeDisabled();
    await userEvent.click(rejectButton());
    await userEvent.click(await screen.findByRole("button", { name: "Reject and refund" }));
    await waitFor(() => expect(api.reject).toHaveBeenCalledWith(VAULT, "5"));
  });

  test("business constructor and not signed: the normal rules apply", async () => {
    opens(reportOf("five", { business: "constructor", auth: undefined }));
    await openWith("missing");
    expect(screen.getByText("Not signed")).toBeInTheDocument();
    expect(screen.getByText("summary-five")).toBeInTheDocument();
    expect(acceptButton()).toBeEnabled();
    expect(rejectButton()).toBeEnabled();
  });

  test.each(["valid", "invalid"] as Result[])("an error in the parser counts as an unknown format, and the signature is still checked (%s)", async (result) => {
    parser.replace = () => {
      throw new Error("parser bug");
    };
    await openWith(result);
    expect(api.check).toHaveBeenCalledTimes(1);
    expect(rejectButton()).toBeEnabled();
    if (result === "invalid") {
      expect(screen.getByText("This report is hidden")).toBeInTheDocument();
      expect(acceptButton()).toBeDisabled();
    } else {
      expect(screen.getByText("This report has a format this page cannot show.")).toBeInTheDocument();
      expect(acceptButton()).toBeEnabled();
    }
  });

  const odd = "<img src=x onerror=1>\u0000\ud800\u202e" + "x".repeat(20_000);
  test.each([
    ["summary", { summary: odd }],
    ["empty summary", { summary: "" }],
    ["findings", { findings: [odd, "", "__proto__"] }],
    ["notes", { notes: [odd, "constructor"] }],
    ["notice", { notice: odd }],
    ["subject", { subject: odd }],
    ["subject that is an address", { subject: `0x${"fF".repeat(20)}` }],
    ["writer", { generatedBy: odd }],
    ["verdict", { verdict: { label: odd, rule: odd } }],
    ["a grade that is not one letter", { verdict: { label: "A\n", rule: "r" } }],
    ["suppliers", { suppliers: [{ role: odd, amount: "not a number" }, { role: "", amount: "-1e999" }] }],
    ["first date", { createdAt: "0000-01-01T00:00:00Z" }],
    ["last date", { createdAt: `9999-12-31T23:59:59.${"9".repeat(400)}Z` }],
    ["business", { business: odd }],
    ["vault and order id", { vault: "../../x", orderId: "constructor" }],
    ["facts with inherited names", { facts: JSON.parse('{"__proto__":{"toString":1},"constructor":{"prototype":null},"toString":"x","":1,"hasOwnProperty":false}') }],
    ["facts with extreme numbers", { facts: JSON.parse('{"big":1e999,"small":-0,"huge":1e308,"tiny":5e-324}') }],
    ["facts of another shape", { facts: { address: null, txSent: 1e308, listed: "yes", list: [] } }],
    ["top-level inherited names", JSON.parse('{"__proto__":{"v":2},"constructor":1,"toString":[null],"valueOf":{}}')],
  ] as [string, object][])("hostile %s is shown as text and does not stop the buyer", async (_name, over) => {
    opens({ ...reportOf("five", { auth: undefined }), ...over });
    await openWith("missing");
    expect(screen.getByText("All facts")).toBeInTheDocument();
    expect(document.querySelector("img[src=x]")).toBeNull();
    expect(acceptButton()).toBeEnabled();
    expect(rejectButton()).toBeEnabled();
    expect(button("Download report")).toBeEnabled();
  });
});
