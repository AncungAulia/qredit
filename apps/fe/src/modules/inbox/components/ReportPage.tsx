"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode, type Ref, type RefCallback } from "react";
import Link from "next/link";
import { ArrowLeft, Box, Check, Hash, KeyRound, Lock, LoaderCircle, Mail, MailCheck, MailOpen, MailX, Minus, ShieldAlert, Signature, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { EmptyState, ErrorState } from "@/components/shared/PageStates";
import { Notice } from "@/components/shared/Notice";
import { TxLink } from "@/components/shared/TxLink";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useFocusHandoff } from "@/hooks/useFocusHandoff";
import { useNow } from "@/hooks/useNow";
import { ApiError } from "@/lib/apiClient";
import { formatCount, formatDateTime, formatFusd, shortHash } from "@/lib/format";
import { hasReport } from "@/lib/orderStatus";
import type { Business, Order } from "@/lib/schemas";
import { serviceName } from "@/lib/serviceName";
import { cn, focusRing } from "@/lib/utils";
import { DeliveryNotFound, OrderNotListedYet, ReportDoesNotMatch, type Delivery } from "@/modules/inbox/api/inbox.api";
import { useDeliveryQuery, useRejectRefundQuery, useReportContextQuery, useReviewEndTxQuery } from "@/modules/inbox/api/useInbox";
import { ReclaimButton } from "@/modules/inbox/components/ReclaimButton";
import { ReviewActions, type ReviewedReport } from "@/modules/inbox/components/ReviewActions";
import { ReportView } from "@/modules/inbox/components/ReportView";
import { useReportSession, type ReportPhase } from "@/modules/inbox/hooks/useReportSession";
import { downloadReport } from "@/modules/inbox/lib/download";
import { inReview, isLate } from "@/modules/inbox/lib/inboxOrders";
import { ConnectPrompt } from "@/modules/wallet/components/ConnectPrompt";
import { useWalletReadiness } from "@/modules/wallet/components/RequireReadyWallet";
import { useWallet } from "@/modules/wallet/WalletProvider";

type Hex = `0x${string}`;
type Tone = "ok" | "working" | "failed" | "warning" | "none" | "idle";

const FRAME = "mx-auto flex w-full max-w-[960px] flex-1 flex-col gap-5 md:gap-7";
const DOT: Record<Tone, { box: string; Icon: LucideIcon }> = {
  ok: { box: "bg-success", Icon: Check },
  working: { box: "bg-accent-strong", Icon: LoaderCircle },
  failed: { box: "bg-danger", Icon: X },
  warning: { box: "bg-warning", Icon: TriangleAlert },
  none: { box: "bg-text-tertiary", Icon: Minus },
  idle: { box: "bg-text-tertiary", Icon: Lock },
};

type CheckCardProps = {
  icon: LucideIcon;
  tone: Tone;
  title: string;
  detail: string;
  /** Announces the card when its text changes or its `busy` work ends. */
  live?: boolean;
  /** Said to screen readers while the card works again; the visible text stays. */
  busy?: string;
  /** A button at the right of the card. */
  action?: ReactNode;
  /** The text of the card, when the focus may be moved to it. */
  textRef?: Ref<HTMLSpanElement>;
};

function CheckCard({ icon: Icon, tone, title, detail, live, busy, action, textRef }: CheckCardProps) {
  const dot = DOT[tone];
  return (
    <li className="flex min-w-0 items-center gap-3 rounded-2xl bg-surface p-4">
      <span className="relative grid size-9 shrink-0 place-items-center rounded-[10px] bg-surface-muted text-text-primary">
        <Icon className="size-[17px]" aria-hidden />
        <span data-tone={tone} className={cn("absolute -right-1 -bottom-1 grid size-[18px] place-items-center rounded-full text-surface", dot.box)}>
          <dot.Icon className={cn("size-2.5", tone === "working" && "animate-spin motion-reduce:animate-none")} aria-hidden />
        </span>
      </span>
      <span ref={textRef} tabIndex={textRef ? -1 : undefined} role={live ? "status" : undefined} className={cn("min-w-0 flex-1 rounded-md", focusRing)}>
        {busy && <span className="sr-only">{busy}</span>}
        {/* The key adds the text again when the work ends, so an unchanged result is announced too. */}
        <span key={busy ? "busy" : "result"} aria-hidden={busy ? true : undefined} className="flex flex-col gap-0.5">
          <span className="text-[15px] leading-[18px] font-medium text-text-primary">{title}</span>
          <span className="text-[13px] leading-4 break-words text-text-tertiary">{detail}</span>
        </span>
      </span>
      {action}
    </li>
  );
}

type CheckSet = { delivered: ReactNode; envelope: ReactNode; opened: ReactNode; signature: ReactNode };

/** The four checks: one column on a phone, two rows of two from tablet up. */
function Checks({ checks }: { checks: CheckSet }) {
  return (
    <ul className="grid gap-2 md:grid-cols-2 md:gap-3">
      {checks.delivered}
      {checks.envelope}
      {checks.opened}
      {checks.signature}
    </ul>
  );
}

const SIGNATURE_WAITING = { tone: "idle", title: "Signature not checked yet", detail: "Checked after the report is opened" } as const;
const SIGNATURE_CHECK_FAILED = { tone: "idle", title: "Signature not checked", detail: "Open the report again to check it" } as const;
const SIGNATURE_NOT_OPENED = { tone: "idle", title: "Signature not checked", detail: "The report was not opened" } as const;
const SIGNATURE_INVALID = { tone: "failed", title: "The signature does not match", detail: "The report cannot be trusted" } as const;
const SIGNATURE_RESULTS = {
  valid: { tone: "ok", title: "Signed by the business", detail: "ML-DSA-87, checked with its on-chain key" },
  missing: { tone: "none", title: "Not signed", detail: "This report has no signature" },
  unchecked: { tone: "warning", title: "Signature not checked", detail: "The chain did not respond" },
} as const;

type SignatureCardProps = { phase: ReportPhase; unsealed: boolean; onRetry: () => void; textRef: Ref<HTMLSpanElement>; retryRef: RefCallback<HTMLElement> };

/** The report was unsealed, so what failed is its check. */
const checkFailed = (phase: ReportPhase, unsealed: boolean) => phase.kind === "failed" && unsealed;

/** The signature check of an order whose envelope matches. Only an unchecked report offers Try again. */
function SignatureCard({ phase, unsealed, onRetry, textRef, retryRef }: SignatureCardProps) {
  if (phase.kind === "hidden") return <CheckCard icon={Signature} live textRef={textRef} {...SIGNATURE_INVALID} />;
  if (phase.kind !== "shown") return <CheckCard icon={Signature} live textRef={textRef} {...(checkFailed(phase, unsealed) ? SIGNATURE_CHECK_FAILED : SIGNATURE_WAITING)} />;
  const { signature, rechecking } = phase;
  const look = SIGNATURE_RESULTS[signature];
  return (
    <CheckCard
      icon={Signature}
      live
      textRef={textRef}
      {...look}
      tone={rechecking ? "working" : look.tone}
      busy={rechecking ? "Checking the signature" : undefined}
      action={
        signature === "unchecked" && (
          <Button
            ref={retryRef}
            type="button"
            variant="outline"
            size="lg"
            // 36 px high like the design, so the card keeps its height; the area around it makes the touch target 44 px.
            className="relative h-9 min-w-[88px] px-3.5 after:absolute after:inset-x-0 after:-inset-y-[5px] after:content-[''] data-disabled:opacity-50 pointer-coarse:min-h-9"
            aria-label={rechecking ? "Checking the signature" : "Try again to check the signature"}
            disabled={rechecking}
            // Keeps the keyboard focus on the button while it works.
            focusableWhenDisabled
            onClick={onRetry}
          >
            {rechecking ? "Checking" : "Try again"}
          </Button>
        )
      }
    />
  );
}

function Breadcrumb() {
  return (
    <Link href="/inbox" className={cn("inline-flex w-fit items-center gap-1.5 rounded-md text-sm font-medium text-text-secondary hover:text-text-primary pointer-coarse:min-h-11", focusRing)}>
      <ArrowLeft className="size-4" aria-hidden />
      Inbox
    </Link>
  );
}

function Head({ title, description, icon: Icon, tone, action }: { title: string; description: string; icon: LucideIcon; tone: "accent" | "danger"; action?: ReactNode }) {
  return (
    <header className="flex flex-col gap-3 md:flex-row md:items-center md:gap-4">
      <div className="flex min-w-0 flex-1 items-center gap-3 md:gap-4">
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl md:size-14", tone === "danger" ? "bg-danger-soft text-danger" : "bg-accent-soft text-accent-strong")}>
          <Icon className="size-6" aria-hidden />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-[24px] font-medium tracking-[-0.6px] text-text-primary md:text-[28px] md:tracking-[-0.8px]">{title}</h1>
          <p className="text-sm leading-normal text-text-secondary md:text-[15px]">{description}</p>
        </div>
      </div>
      {action}
    </header>
  );
}

/** The card under the checks: a seal, a title, a sentence and the one thing to do next. */
function StateCard({ icon: Icon, tone = "accent", title, children, role, headingRef }: { icon: LucideIcon; tone?: "accent" | "danger"; title: string; children: ReactNode; role?: "alert"; headingRef?: Ref<HTMLHeadingElement> }) {
  return (
    <section role={role} className="flex flex-col items-center gap-4 rounded-3xl bg-surface px-5 py-10 text-center md:px-10 md:py-16">
      <span className={cn("grid size-[88px] place-items-center rounded-full", tone === "danger" ? "bg-danger-soft text-danger" : "bg-accent-soft text-accent-strong")}>
        <Icon className="size-9" aria-hidden />
      </span>
      <h2 ref={headingRef} tabIndex={headingRef ? -1 : undefined} className={cn("rounded-md text-xl font-medium text-text-primary", focusRing)}>
        {title}
      </h2>
      {children}
    </section>
  );
}

const lead = "max-w-prose text-[15px] leading-normal text-text-secondary";

function BackToInbox() {
  return (
    <Button variant="secondary" size="lg" className="h-11" render={<Link href="/inbox" />} nativeButton={false} role="link">
      Back to the inbox
    </Button>
  );
}

function ReportSkeleton({ label }: { label?: string }) {
  return (
    <div role="status" aria-busy="true" className={FRAME}>
      {label ? <p className="text-sm text-text-secondary">{label}</p> : <span className="sr-only">Loading</span>}
      <Skeleton className="h-5 w-20 rounded-lg" />
      <Skeleton className="h-14 w-full max-w-md rounded-2xl" />
      <div className="grid gap-2 md:grid-cols-2 md:gap-3">
        <Skeleton className="h-[68px] rounded-2xl" />
        <Skeleton className="h-[68px] rounded-2xl" />
        <Skeleton className="h-[68px] rounded-2xl" />
        <Skeleton className="h-[68px] rounded-2xl" />
      </div>
      <Skeleton className="h-80 w-full rounded-3xl" />
    </div>
  );
}

/** What stands in place of the open button when the session holds no seal keys. */
function OpenGate({ kind }: { kind: string }) {
  const text =
    kind === "qorex"
      ? "QoreX cannot open sealed reports. Use the test wallet that holds the key this report was sealed to."
      : kind === "locked"
        ? "Unlock your test wallet to open this report. Its key stays in this browser."
        : "Connect the test wallet that holds the key this report was sealed to.";
  return (
    <div className="flex flex-col items-center gap-3">
      <p className="max-w-prose text-sm text-text-secondary">{text}</p>
      <ConnectPrompt size="lg" className="h-11" />
    </div>
  );
}

type Loaded = { business: Business; order: Order };

function WaitingOrder({ ctx }: { ctx: Loaded }) {
  const { order, business } = ctx;
  const readiness = useWalletReadiness();
  const late = isLate(order, useNow());
  const base = { business, order };
  let card: ReactNode;
  if (hasReport(order.status)) card = null;
  else if (late) {
    card = (
      <EmptyState
        art="waiting"
        layout="section"
        title="This order is late"
        message="The deadline has passed without a delivery. You can take your payment back."
        action={readiness.state === "ready" ? <ReclaimButton order={base.order} business={business} withAmount size="lg" className="h-11" /> : undefined}
      />
    );
  } else if (order.status === "open" || order.status === "claimed") {
    card = (
      <EmptyState
        art="waiting"
        layout="section"
        title="Waiting for the agent"
        message={`The agent has not delivered this report yet. It appears here once it is delivered, and this page checks again on its own. The deadline is ${formatDateTime(order.deadline)}.`}
      />
    );
  } else if (order.status === "declined") {
    card = <EmptyState art="search" layout="section" title="The agent declined this order" message={`The business did not take order ${order.orderId}, and ${formatFusd(order.refund ?? order.price)} was returned to your wallet.`} />;
  } else {
    card = <EmptyState art="lending" layout="section" title="You reclaimed this order" message={`${formatFusd(order.price)} was returned to your wallet.`} />;
  }
  return <>{card}</>;
}

type ReviewPanelProps = Loaded & {
  now: number;
  report: ReviewedReport;
  /** The wallet of the buyer, which may act on the order. */
  actor: string | null;
  /** A decision was confirmed here, and the backend may not list it yet. */
  decided: boolean;
  /** A transaction of this order has started and the buyer has not closed its result yet. */
  acting: boolean;
  onActing: (acting: boolean) => void;
  onDecided: () => void;
  focusTarget: () => HTMLElement | null;
};

/** The review of a v2 delivery: the sticky bar until its end (or the result of a started transaction), then a note on how the sale ended. */
function ReviewPanel({ order, business, now, report, actor, decided, acting, onActing, onDecided, focusTarget }: ReviewPanelProps) {
  const ended = order.status === "settled" || order.status === "rejected";
  const endTx = useReviewEndTxQuery(order.vault, order.orderId, order.status === "rejected" ? "rejected" : "settled", order.placedBlock, ended);
  const tx = endTx.data ? <TxLink hash={endTx.data} /> : null;
  // The key keeps the dialogs and the decision of one order from carrying over to the next.
  const bar = (reviewEnds: Date) => (
    <ReviewActions
      key={`${order.vault}:${order.orderId}`}
      order={{ ...order, reviewEnds }}
      business={business}
      now={now}
      report={report}
      actor={actor}
      over={order.status !== "in_review"}
      onActing={onActing}
      onDecided={onDecided}
      focusTarget={focusTarget}
    />
  );
  if (acting) return bar(order.reviewEnds ?? new Date(now));
  if (order.status === "rejected") {
    return (
      <Notice tone="info">
        <span className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <span>You rejected this report{order.refund !== null ? `, and ${formatFusd(order.refund)} was returned to your wallet` : ""}.</span>
          {tx}
        </span>
      </Notice>
    );
  }
  if (order.status === "settled") {
    return (
      <Notice tone="success">
        <span className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <span>Accepted. The sale settled and {business.name} was paid, lenders first.</span>
          {tx}
        </span>
      </Notice>
    );
  }
  if (order.status !== "in_review" || order.reviewEnds === null) return null;
  if (!inReview(order, now)) {
    // The note would contradict the decision, so nothing shows until the backend lists it.
    if (decided) return null;
    return <Notice tone="info">The review ended without a rejection, so the sale settles and {business.name} is paid.</Notice>;
  }
  if (actor === null) return null;
  return bar(order.reviewEnds);
}

/** What stands in place of a report whose signature does not match. It advises to reject only while that is possible. */
function HiddenReport({ order, canReject, headingRef }: { order: Order; canReject: boolean; headingRef: Ref<HTMLHeadingElement> }) {
  const refund = useRejectRefundQuery(order.vault, order.orderId, order.price, canReject).data;
  const advice = canReject ? ` Reject it before the review ends to receive your ${refund === undefined ? "" : `${formatFusd(refund)} `}refund.` : "";
  return (
    <StateCard icon={ShieldAlert} tone="danger" title="This report is hidden" role="alert" headingRef={headingRef}>
      <p className={lead}>{`The signature does not match the business's on-chain key, so the report cannot be trusted.${advice}`}</p>
      <BackToInbox />
    </StateCard>
  );
}

/**
 * What the buyer may decide on. Accept needs a shown report whose check is not running. Reject needs only that the
 * report was unsealed, so a later failure never takes it away.
 */
function reviewedReport(phase: ReportPhase, unsealed: boolean): ReviewedReport {
  if (phase.kind === "hidden") return "hidden";
  if (phase.kind === "shown" && !phase.rechecking) return "readable";
  return unsealed ? "opened" : "sealed";
}

function OpenedHeadAction({ opened, vault, orderId }: { opened: { report: unknown } | null; vault: Hex; orderId: string }) {
  return (
    <Button
      variant="secondary"
      size="lg"
      className="h-11 max-md:w-full"
      disabled={!opened}
      onClick={() => opened && downloadReport(opened.report, `qredit-report-${vault.slice(0, 8)}-${orderId}.json`)}
    >
      Download report
    </Button>
  );
}

const withKey = (keys: ReadonlySet<string>, key: string, present: boolean): ReadonlySet<string> => {
  if (keys.has(key) === present) return keys;
  const next = new Set(keys);
  if (present) next.add(key);
  else next.delete(key);
  return next;
};

/**
 * The delivery to use. One that was read and checked against the chain stays valid when a later read fails. Only a hash
 * on chain that is not the hash of this delivery takes it away.
 */
function checkedDelivery(data: Delivery | undefined, error: Error | null): Delivery | undefined {
  const replaced = data && error instanceof ReportDoesNotMatch && error.expected.toLowerCase() !== data.envelopeHash.toLowerCase();
  return replaced ? undefined : data;
}

/** The report page (/inbox/[vault]/[orderId]): the checks, then the sealed report that opens in this browser. */
export function ReportPage({ vault, orderId }: { vault: Hex; orderId: string }) {
  const ctx = useReportContextQuery(vault, orderId);
  const loaded = ctx.data as Loaded | undefined;
  const order = loaded?.order;
  const delivered = order ? hasReport(order.status) : false;
  const delivery = useDeliveryQuery(vault, orderId, order?.placedBlock ?? 0, order?.deadline ?? new Date(0), Boolean(delivered), loaded?.business.version ?? 2);
  const ready = checkedDelivery(delivery.data, delivery.error);
  const { phase, unsealed, wallet, openReport, recheck } = useReportSession(vault, orderId, ready);
  const kind = useWallet((s) => s.session.kind);
  const now = useNow();
  const readiness = useWalletReadiness();
  // Where the focus goes when what had it disappears: the panel of a hidden report, else the signature card.
  const hiddenHeading = useRef<HTMLHeadingElement>(null);
  const signatureText = useRef<HTMLSpanElement>(null);
  const focusTarget = () => hiddenHeading.current ?? signatureText.current;
  const watchRetry = useFocusHandoff(focusTarget);
  // The orders decided here: the backend lists a decision a few seconds later. Sets, so one order never changes another.
  const [decidedOrders, setDecidedOrders] = useState<ReadonlySet<string>>(new Set());
  // The orders with a started transaction whose result the buyer has not closed yet.
  const [actingOrders, setActingOrders] = useState<ReadonlySet<string>>(new Set());
  const orderKey = `${vault}:${orderId}`;
  const onActing = useCallback((next: boolean) => setActingOrders((keys) => withKey(keys, orderKey, next)), [orderKey]);
  // Unlocking the wallet from this page is a request to open the report, so it opens without a second press.
  const [lastKind, setLastKind] = useState(kind);
  const [openAfterUnlock, setOpenAfterUnlock] = useState(false);
  if (kind !== lastKind) {
    setLastKind(kind);
    if (lastKind === "locked" && kind !== "locked" && kind !== "none") setOpenAfterUnlock(true);
  }
  useEffect(() => {
    if (!openAfterUnlock || !wallet || !ready || phase.kind !== "sealed") return;
    void Promise.resolve().then(() => {
      setOpenAfterUnlock(false);
      return openReport();
    });
  });

  if (!loaded || !order) {
    // A just-placed order: it is on chain and reaches the backend within seconds, so the page waits for it.
    if (ctx.isError && ctx.error instanceof OrderNotListedYet) return <ReportSkeleton label="Recording your order. This takes a few seconds." />;
    if (ctx.isError) {
      return ctx.error instanceof ApiError && ctx.error.kind === "notFound" ? (
        <EmptyState art="notfound" title="This order does not exist." titleAs="h1" />
      ) : (
        <ErrorState title="This order could not be loaded." message="The service did not respond. Please try again shortly." onRetry={() => void ctx.refetch()} />
      );
    }
    return <ReportSkeleton />;
  }

  const { business } = loaded;
  const title = serviceName(business, order.serviceId);
  const from = `Order ${order.orderId} from ${business.name}`;

  // Only the buyer who placed the order may accept or reject it; order.buyer is an EVM address, like the session's.
  const isBuyer = wallet !== null && wallet.evm.toLowerCase() === order.buyer.toLowerCase();
  const canAct = readiness.state === "ready" && isBuyer;
  const reviewing = order.status === "in_review" && inReview(order, now);
  const acting = actingOrders.has(orderKey);
  const decided = decidedOrders.has(orderKey);
  // Its key keeps the bar, and the dialog of a started transaction, when the rest of the page changes around it.
  const review = (
    <ReviewPanel
      key="review"
      order={order}
      business={business}
      now={now}
      report={reviewedReport(phase, unsealed)}
      actor={canAct ? wallet.evm.toLowerCase() : null}
      decided={decided}
      acting={acting}
      onActing={onActing}
      onDecided={() => setDecidedOrders((keys) => withKey(keys, orderKey, true))}
      focusTarget={focusTarget}
    />
  );
  // A page without a usable delivery keeps the bar only for the result of a started transaction.
  const startedOnly = acting ? review : null;

  if (!delivered) {
    return (
      <div className={FRAME}>
        <Breadcrumb />
        <Head title={title} description={`${from}.`} icon={Mail} tone="accent" action={<OpenedHeadAction opened={null} vault={vault} orderId={orderId} />} />
        {startedOnly}
        <WaitingOrder ctx={loaded} />
      </div>
    );
  }

  const failure = delivery.isError && !ready ? delivery.error : null;
  if (failure instanceof ReportDoesNotMatch) {
    return (
      <div className={FRAME}>
        <Breadcrumb />
        <Head title={title} description={`${from}.`} icon={MailX} tone="danger" action={<OpenedHeadAction opened={null} vault={vault} orderId={orderId} />} />
        <Checks
          checks={{
            delivered: <CheckCard icon={Box} tone="ok" title="Delivered on chain" detail="The delivery is recorded on chain" />,
            envelope: <CheckCard icon={Hash} tone="failed" title="Envelope does not match" detail={`Expected ${shortHash(failure.expected)}`} />,
            opened: <CheckCard icon={KeyRound} tone="idle" title="Not opened" detail="Blocked for your safety" />,
            signature: <CheckCard icon={Signature} {...SIGNATURE_NOT_OPENED} />,
          }}
        />
        {startedOnly}
        <StateCard icon={ShieldAlert} tone="danger" title="This report was not opened" role="alert">
          <p className={lead}>The envelope does not match the one delivered on chain, so its contents cannot be trusted. This page did not open it.</p>
          <BackToInbox />
        </StateCard>
      </div>
    );
  }
  if (failure) {
    const notFound = failure instanceof DeliveryNotFound;
    return (
      <div className={FRAME}>
        <Breadcrumb />
        <Head title={title} description={`${from}.`} icon={Mail} tone="accent" action={<OpenedHeadAction opened={null} vault={vault} orderId={orderId} />} />
        {startedOnly}
        <ErrorState
          layout="section"
          title={notFound ? "No delivery record was found on chain yet." : "The delivery could not be checked."}
          message={
            notFound
              ? "The order is marked as delivered, but the chain shows no delivery record for it yet. Nothing was opened. Please try again shortly."
              : "The chain or the service did not respond. Nothing was opened. Please try again shortly."
          }
          onRetry={() => void delivery.refetch()}
        />
      </div>
    );
  }

  const d = ready;
  const when = d?.deliveredAt ? `, delivered on ${formatDateTime(d.deliveredAt)}` : "";
  const description = `${from}${when}.`;

  if (!d) {
    return (
      <div className={FRAME}>
        <Breadcrumb />
        <Head title={title} description={`${from}.`} icon={Mail} tone="accent" action={<OpenedHeadAction opened={null} vault={vault} orderId={orderId} />} />
        <Checks
          checks={{
            delivered: <CheckCard icon={Box} tone="working" title="Checking the delivery" detail="Reading the chain" />,
            envelope: <CheckCard icon={Hash} tone="idle" title="Envelope not checked yet" detail="Waiting for the chain" />,
            opened: <CheckCard icon={KeyRound} tone="idle" title="Not opened yet" detail="Opens in this browser only" />,
            signature: <SignatureCard phase={phase} unsealed={unsealed} onRetry={recheck} textRef={signatureText} retryRef={watchRetry} />,
          }}
        />
        {startedOnly}
        <Skeleton className="h-64 w-full rounded-3xl" />
      </div>
    );
  }

  const shown = phase.kind === "shown" ? phase : null;
  const hidden = phase.kind === "hidden";
  const unreadable = phase.kind === "unreadable";
  // While the signature is checked the page stays in its opening state, so no report shows before its result.
  const opening = phase.kind === "opening" || phase.kind === "checking";
  const uncheckable = checkFailed(phase, unsealed);
  const keyCheck = shown || hidden || uncheckable ? (
    <CheckCard icon={KeyRound} tone="ok" title="Opened with your key" detail="In this browser only" />
  ) : unreadable ? (
    <CheckCard icon={KeyRound} tone="failed" title="Cannot be opened with this wallet" detail="Sealed to another key" />
  ) : opening ? (
    <CheckCard icon={KeyRound} tone="working" title="Opening with your key" detail="In this browser only" />
  ) : (
    <CheckCard icon={KeyRound} tone="idle" title="Not opened yet" detail="Opens in this browser only" />
  );

  let card: ReactNode;
  if (hidden) {
    card = <HiddenReport order={order} canReject={isBuyer && reviewing && !decided} headingRef={hiddenHeading} />;
  } else if (shown) {
    card = shown.parsed ? (
      <ReportView parsed={shown.parsed} />
    ) : (
      <StateCard icon={MailOpen} title="This report has a format this page cannot show.">
        <p className={lead}>The report was opened with your key and matches the delivery recorded on chain, but its layout is not one this page knows. Download it to read it elsewhere.</p>
      </StateCard>
    );
  } else if (unreadable) {
    card = (
      <StateCard icon={Lock} tone="danger" title="This report cannot be opened with this wallet" role="alert">
        <p className={lead}>
          The report is sealed to the key of the wallet that placed order {order.orderId}, and only that key opens it. The delivery itself was checked against the chain and matches.
        </p>
        <BackToInbox />
      </StateCard>
    );
  } else if (opening) {
    card = (
      <StateCard icon={LoaderCircle} title="Opening your report">
        <p className={lead}>The report is opened here and never leaves this browser.</p>
        <Button size="lg" className="h-11" disabled>
          Opening
        </Button>
      </StateCard>
    );
  } else {
    card = (
      <StateCard
        key={uncheckable ? "uncheckable" : "sealed"}
        icon={uncheckable ? TriangleAlert : MailCheck}
        title={uncheckable ? "The report could not be checked" : "Your report is sealed"}
        role={uncheckable ? "alert" : undefined}
      >
        <p className={lead}>{uncheckable ? "Open it again to repeat the check." : "It opens in this browser with your wallet key. Nothing is sent to Qredit."}</p>
        {phase.kind === "failed" && !uncheckable && <Notice tone="danger">The report could not be opened. Please try again.</Notice>}
        {wallet ? (
          <Button size="lg" className="h-11" onClick={() => void openReport()}>
            Open report
          </Button>
        ) : (
          <OpenGate kind={kind} />
        )}
      </StateCard>
    );
  }

  const barShown = canAct && reviewing;
  return (
    <div className={cn(FRAME, barShown && "pb-40 md:pb-28")}>
      <Breadcrumb />
      <Head title={title} description={description} icon={shown || hidden ? MailOpen : Mail} tone="accent" action={hidden ? undefined : <OpenedHeadAction opened={shown?.opened ?? null} vault={vault} orderId={orderId} />} />
      <Checks
        checks={{
          delivered: <CheckCard icon={Box} tone="ok" title="Delivered on chain" detail={`Block ${formatCount(d.blockNumber)}`} />,
          envelope: <CheckCard icon={Hash} tone="ok" title="Envelope matches the delivery" detail={`Hash ${shortHash(d.envelopeHash)}`} />,
          opened: keyCheck,
          signature: <SignatureCard phase={phase} unsealed={unsealed} onRetry={recheck} textRef={signatureText} retryRef={watchRetry} />,
        }}
      />
      {review}
      {card}
    </div>
  );
}
