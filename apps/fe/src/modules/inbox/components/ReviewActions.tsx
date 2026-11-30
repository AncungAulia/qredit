"use client";

import { useEffect, useRef, useState } from "react";
import { Hourglass } from "lucide-react";
import { ChainAction, mayHaveSpent } from "@/components/shared/ChainAction";
import { Notice } from "@/components/shared/Notice";
import { Button } from "@/components/ui/button";
import { useFocusHandoff } from "@/hooks/useFocusHandoff";
import { formatFusd, formatTimeLeft } from "@/lib/format";
import type { Business, Order } from "@/lib/schemas";
import { cn, focusRing } from "@/lib/utils";
import { useInboxActions, useRejectRefundQuery } from "@/modules/inbox/api/useInbox";

/**
 * What the buyer may decide on: `sealed` (nothing yet), `opened` (unsealed, with no signature result: the check runs,
 * runs again or failed), `readable`, or `hidden` (its signature does not match). Reject needs an unsealed report;
 * Accept needs a readable one.
 */
export type ReviewedReport = "sealed" | "opened" | "readable" | "hidden";

/** A started transaction, until its dialog closes: what it decides, the wallet that started it, and whether it failed and may have moved funds. */
type Started = { decision: "accept" | "reject"; by: string; mayHaveSpent: boolean };

type Props = {
  order: Pick<Order, "vault" | "orderId" | "price"> & { reviewEnds: Date };
  business: Pick<Business, "name"> & Partial<Pick<Business, "ended">>;
  /** The current time in milliseconds, from the page's ticking clock. */
  now: number;
  report: ReviewedReport;
  /** The wallet that may act: the buyer's, when it is ready, in lowercase. Null when there is none. */
  actor: string | null;
  /** Called once the decision is confirmed on chain, before the backend lists it. */
  onDecided?: () => void;
  /** True once the order has left its review; the bar then stays only for a transaction that had already started. */
  over?: boolean;
  /** True from the start of a transaction until the buyer has seen its result: the bar must stay on the page for it. Pass a stable function. */
  onActing?: (acting: boolean) => void;
  /** Where the focus goes when a dialog closes and the button that opened it cannot take it back. */
  focusTarget?: () => HTMLElement | null;
};

const NEXT = { text: "Check your inbox before trying again.", label: "Open the inbox", href: "/inbox" };

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex items-center justify-between gap-4 text-[15px] tabular-nums", strong ? "font-medium text-text-primary" : "text-text-secondary")}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/** The sentence of the bar. The amounts show only once the refund was read from the vault. */
function BarText({ report, refund, kept, keeper }: { report: ReviewedReport; refund: string | null; kept: string | null; keeper: string }) {
  if (report === "sealed") return "Open the report below to accept or reject it. Silence counts as accepted.";
  const unknown = "Rejecting refunds the price less what the business already paid its suppliers.";
  if (report === "hidden") {
    const start = refund === null ? unknown : `Rejecting refunds ${refund}.`;
    return (
      <>
        <span className="max-md:hidden">{`${start} If you do nothing before the review ends, the report counts as accepted.`}</span>
        <span className="md:hidden">{`${start} Silence counts as accepted.`}</span>
      </>
    );
  }
  if (refund === null) return `${unknown} Silence counts as accepted.`;
  return (
    <>
      <span className="max-md:hidden">{`Rejecting refunds ${refund}. The ${kept} paid to suppliers ${keeper}. Silence counts as accepted.`}</span>
      <span className="md:hidden">{`Rejecting refunds ${refund}; ${kept} paid to suppliers ${keeper}.`}</span>
    </>
  );
}

/**
 * The sticky review bar of a delivered v2 report (glass pill from tablet up, glass card on a phone) with Accept and
 * Reject. Both ask first through ChainAction; Reject shows the refund read from the vault before anything is sent.
 */
export function ReviewActions({ order, business, now, report, actor, onDecided, over = false, onActing, focusTarget }: Props) {
  const [open, setOpen] = useState<"accept" | "reject" | null>(null);
  // The backend lists the Settled or Rejected event a few seconds after the transaction, so the order still reads
  // as in review for a moment; once the buyer has decided, the bar goes away at once.
  const [decided, setDecided] = useState(false);
  // The refund shown in the Reject dialog is the one read when it opened, so a refetch cannot change it under the buyer.
  const [frozen, setFrozen] = useState<bigint | null>(null);
  const actions = useInboxActions();
  const refund = useRejectRefundQuery(order.vault, order.orderId, order.price, true);
  const live = refund.data;
  const back = open === "reject" && frozen !== null ? frozen : live;
  const price = formatFusd(order.price);
  const kept = back === undefined ? null : formatFusd(order.price - back);
  const ended = over || now > +order.reviewEnds;
  // After the loan ended the kept supplier cost goes to lenders, not back to the business.
  const keeper = business.ended ? "goes to lenders" : "stays with the business";
  const title = report === "hidden" ? "Reject this report" : "Review this report";
  // Kept until its dialog closes, so a failure that may have moved funds is always seen.
  const [started, setStarted] = useState<Started | null>(null);
  // Until the buyer closes the result of a started transaction, only a retry of the same decision can be sent: by the
  // wallet that started it, while it is still the buyer's, and never after a failure that may have moved funds.
  const canSend = (decision: Started["decision"]) =>
    actor !== null && !ended && (started === null || (started.decision === decision && started.by === actor && !started.mayHaveSpent));
  // One rule for each decision: it guards the retry and the action that sends, and for Accept also the open dialog.
  const canAccept = report === "readable" && canSend("accept");
  const canReject = canSend("reject");
  // A run may end after its bar has left the page; it must not change the state of the bar that replaced it.
  const onPage = useRef(false);
  const markStarted = (next: Started | null) => {
    if (!onPage.current) return;
    setStarted(next);
    onActing?.(next !== null);
  };
  // Once the bar leaves the page there is no result to show, so nothing keeps it there when it comes back.
  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
      onActing?.(false);
    };
  }, [onActing]);
  // An open dialog closes when accepting becomes blocked, unless its transaction has already started.
  if (open === "accept" && !canAccept && !started) setOpen(null);
  const send = async (decision: Started["decision"], by: string) => {
    markStarted({ decision, by, mayHaveSpent: false });
    try {
      return await actions[decision](order.vault, order.orderId);
    } catch (e) {
      if (mayHaveSpent(e)) markStarted({ decision, by, mayHaveSpent: true });
      throw e;
    }
  };
  const runAccept = async () => {
    if (!canAccept || actor === null) throw new Error("This report cannot be accepted.");
    return send("accept", actor);
  };
  const runReject = async () => {
    if (!canReject || actor === null) throw new Error("This report cannot be rejected.");
    return send("reject", actor);
  };
  const done = () => {
    setDecided(true);
    onDecided?.();
  };
  const acceptButton = useRef<HTMLButtonElement>(null);
  const rejectButton = useRef<HTMLButtonElement>(null);
  // Null lets the dialog return the focus to its button, as usual.
  const afterDialog = (opener: HTMLButtonElement | null) => {
    const usable = opener?.isConnected && !opener.disabled;
    return usable ? null : (focusTarget?.() ?? null);
  };
  // Only while no refund is known: with an older one, Reject works. A repeat of a failed first read is "pending" again,
  // so the notice stays until the refund is known.
  const refundFailed = live === undefined && (refund.isError || refund.errorUpdateCount > 0);
  const barText = useRef<HTMLDivElement>(null);
  const watchRefundRetry = useFocusHandoff(() => barText.current);
  const change = (which: "accept" | "reject", next: boolean) => {
    setOpen(next ? which : null);
    if (!next) markStarted(null);
  };
  return (
    <>
      {!decided && (
      <section
        aria-label={title}
        className="fixed inset-x-4 bottom-4 z-30 mx-auto flex max-w-[960px] flex-col gap-3 rounded-3xl bg-glass-strong p-4 shadow-[0_12px_40px_var(--shadow)] ring-1 ring-glass-edge backdrop-blur-xl md:flex-row md:items-center md:gap-4 md:rounded-full md:py-3 md:pr-3 md:pl-4"
      >
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-strong">
            <Hourglass className="size-[18px]" aria-hidden />
          </span>
          <div ref={barText} tabIndex={-1} className={cn("flex min-w-0 flex-col gap-0.5 rounded-md", focusRing)}>
            <p className="text-[15px] font-medium text-text-primary tabular-nums">{`${title} · ${formatTimeLeft(order.reviewEnds, now)}`}</p>
            <p className="text-[13px] leading-snug text-text-secondary">
              <BarText report={report} refund={back === undefined ? null : formatFusd(back)} kept={kept} keeper={keeper} />
            </p>
          </div>
        </div>
        <div className="flex gap-2 max-md:[&>button]:flex-1">
          <Button ref={rejectButton} type="button" size="lg" variant="secondary" className="h-11" onClick={() => {
              setFrozen(live ?? null);
              setOpen("reject");
            }}
            disabled={report === "sealed" || live === undefined || !canReject || started !== null}>
            Reject
          </Button>
          <Button ref={acceptButton} type="button" size="lg" className="h-11" onClick={() => setOpen("accept")} disabled={!canAccept || started !== null}>
            Accept report
          </Button>
        </div>
      </section>
      )}
      {decided && <Notice tone="info">Your decision is confirmed on chain. This page updates in a few seconds.</Notice>}
      {!decided && refundFailed && (
        <Notice tone="danger">
          <span className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <span>The refund could not be read, so rejecting is not offered right now. Nothing was sent. Please try again shortly.</span>
            <Button
              ref={watchRefundRetry}
              type="button"
              size="lg"
              variant="secondary"
              className="h-11 data-disabled:opacity-50"
              aria-label="Try again to read the refund"
              disabled={refund.isFetching}
              // Keeps the keyboard focus on the button while the refund is read.
              focusableWhenDisabled
              onClick={() => void refund.refetch()}
            >
              Try again
            </Button>
          </span>
        </Notice>
      )}
      <ChainAction
        open={open === "accept"}
        onOpenChange={(next) => change("accept", next)}
        title={`Accept the report of order ${order.orderId}`}
        body={`The ${price} you paid is released to ${business.name}, and lenders are repaid first. This cannot be undone.`}
        confirmLabel="Accept report"
        cancelLabel="Keep reviewing"
        pendingLabel="Accepting the report"
        successTitle="Report accepted"
        successText={`${business.name} has been paid for this report.`}
        nextStep={NEXT}
        onDone={done}
        run={runAccept}
        retryable={canAccept}
        finalFocus={() => afterDialog(acceptButton.current)}
      />
      {back !== undefined && kept !== null && (
        <ChainAction
          open={open === "reject"}
          onOpenChange={(next) => change("reject", next)}
          title="Reject this report?"
          body={`You get ${formatFusd(back)} back. ${business.ended ? `The ${kept} it already paid its suppliers for this order goes to lenders, because the loan ended.` : `The business keeps the ${kept} it already paid its suppliers for this order.`} This cannot be undone.`}
          confirmLabel="Reject and refund"
          cancelLabel="Keep the report"
          destructive
          pendingLabel="Rejecting the report"
          successTitle={`Rejected, ${formatFusd(back)} returned`}
          successText="The refund has been paid to your wallet."
          nextStep={NEXT}
          summary={
            <dl className="flex flex-col gap-2 rounded-2xl bg-surface-muted p-4">
              <Line label="You paid" value={price} />
              <Line label="Kept for supplier costs" value={kept} />
              <Line label="Refund to you" value={formatFusd(back)} strong />
            </dl>
          }
          onDone={done}
          run={runReject}
          retryable={canReject}
          finalFocus={() => afterDialog(rejectButton.current)}
        />
      )}
    </>
  );
}
