import { render } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

// The dialog is replaced by a recorder, so these tests call what its confirm and "Try again" buttons call, with no
// disabled button in the way.
const dialogs = vi.hoisted(() => ({ run: {} as Record<string, () => Promise<unknown>> }));
vi.mock("@/components/shared/ChainAction", () => ({
  ChainAction: ({ confirmLabel, run }: { confirmLabel: string; run: () => Promise<unknown> }) => {
    dialogs.run[confirmLabel] = run;
    return null;
  },
}));
const accept = vi.fn(async () => "0xaccept");
const reject = vi.fn(async () => "0xreject");
vi.mock("@/modules/inbox/api/useInbox", () => ({
  useInboxActions: () => ({ accept, reject }),
  useRejectRefundQuery: () => ({ data: 200_000n, isError: false, isFetching: false, refetch: vi.fn() }),
}));

import { ReviewActions } from "@/modules/inbox/components/ReviewActions";

const NOW = Date.parse("2026-11-26T12:00:00Z");
const order = { vault: "0x1" as const, orderId: "7", price: 250_000n, reviewEnds: new Date(NOW + 3_600_000) };
const show = (report: "sealed" | "checking" | "readable" | "hidden", now = NOW) =>
  render(<ReviewActions report={report} order={order} business={{ name: "Counterparty Check" }} now={now} />);

beforeEach(() => vi.clearAllMocks());

test.each(["sealed", "checking", "hidden"] as const)("the accept action itself refuses to run for a %s report; reject still runs", async (report) => {
  show(report);
  await expect((async () => dialogs.run["Accept report"]!())()).rejects.toThrow();
  expect(accept).not.toHaveBeenCalled();
  expect(await dialogs.run["Reject and refund"]!()).toBe("0xreject");
});

test("the accept action refuses to run once the review has ended", async () => {
  show("readable", +order.reviewEnds + 1);
  await expect((async () => dialogs.run["Accept report"]!())()).rejects.toThrow();
  expect(accept).not.toHaveBeenCalled();
});

test("the accept action runs for a readable report", async () => {
  show("readable");
  expect(await dialogs.run["Accept report"]!()).toBe("0xaccept");
});
