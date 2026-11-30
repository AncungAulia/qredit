"use client";

import type { CSSProperties, ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { Check, Lock, X } from "lucide-react";
import { TxLink } from "@/components/shared/TxLink";
import { Button } from "@/components/ui/button";
import { AGENT_ART } from "@/config/businesses";
import { hasReport } from "@/lib/orderStatus";
import type { Business } from "@/lib/schemas";
import { cn } from "@/lib/utils";
import { useReportContextQuery } from "@/modules/inbox/api/useInbox";

type StepState = "done" | "live" | "todo" | "stopped";

// Decorative confetti in the sky: [left %, top px, width, height, rotation, colour].
const CONFETTI: [number, number, number, number, number, string][] = [
  [10, 30, 10, 4, 20, "bg-accent"],
  [82, 24, 8, 8, 0, "bg-on-accent"],
  [14, 118, 12, 4, -30, "bg-on-accent"],
  [86, 108, 10, 4, 40, "bg-accent"],
  [27, 20, 6, 6, 0, "bg-on-accent"],
  [72, 56, 12, 4, -15, "bg-accent-soft"],
  [24, 86, 10, 4, 55, "bg-accent-soft"],
  [76, 132, 6, 6, 0, "bg-on-accent"],
];

/** The step delay of the entrance: the card first, then each step 50 ms apart. */
const stagger = (i: number): CSSProperties => ({ animationDelay: `${80 + i * 50}ms` });

function Step({ state, title, detail, last, index }: { state: StepState; title: string; detail: ReactNode; last?: boolean; index: number }) {
  return (
    <li className="flex animate-placed-in gap-3" style={stagger(index)}>
      <span className="flex w-[22px] shrink-0 flex-col items-center">
        <span
          className={cn(
            "relative grid size-[22px] place-items-center rounded-full",
            state === "done" && "bg-success text-on-primary",
            state === "live" && "bg-accent-soft",
            state === "todo" && "border border-border-strong bg-surface-muted",
            state === "stopped" && "bg-danger-soft text-danger",
          )}
        >
          {state === "done" && <Check className="size-3.5" strokeWidth={3} aria-hidden />}
          {state === "stopped" && <X className="size-3.5" strokeWidth={3} aria-hidden />}
          {state === "live" && (
            <>
              <span className="absolute size-2 animate-ping rounded-full bg-accent-strong opacity-60" aria-hidden />
              <span className="size-2 rounded-full bg-accent-strong" aria-hidden />
            </>
          )}
        </span>
        {!last && <span className={cn("mt-1 w-0.5 flex-1 rounded-full", state === "done" ? "bg-success" : "bg-border")} aria-hidden />}
      </span>
      <span className={cn("flex min-w-0 flex-col gap-0.5", !last && "pb-4")}>
        <span className={cn("text-sm font-medium", state === "todo" ? "text-text-tertiary" : "text-text-primary")}>{title}</span>
        <span className="text-[13px] text-text-tertiary">{detail}</span>
      </span>
    </li>
  );
}

type Props = {
  business: Business;
  placed: { orderId: string; buyTx: string };
  priceText: string | null;
  /** Clears the form so the buyer can place another order. */
  onAnother: () => void;
};

/**
 * The card shown once an order is paid. It follows the order while the page stays open: the payment in escrow,
 * the agent preparing the report, then the delivery. A rare moment, so it enters with a small spring.
 */
export function OrderPlaced({ business, placed, priceText, onAnother }: Props) {
  const ctx = useReportContextQuery(business.vault, placed.orderId);
  const status = ctx.data?.order.status;
  const delivered = status ? hasReport(status) : false;
  const stopped = status === "declined" || status === "reclaimed";
  const art = (AGENT_ART as Record<string, string | undefined>)[business.slug];

  return (
    <div role="status" className="flex animate-placed-in flex-col overflow-hidden rounded-3xl bg-surface">
      <div className="relative h-[184px] w-full overflow-hidden">
        <Image src="/kpi/feature-sky.webp" alt="" fill sizes="400px" className="object-cover" priority />
        {CONFETTI.map(([left, top, w, h, r, colour], i) => (
          <span
            key={i}
            aria-hidden
            className={cn("absolute rounded-[2px]", colour)}
            style={{ left: `${left}%`, top, width: w, height: h, transform: `rotate(${r}deg)` }}
          />
        ))}
        {art && (
          <Image
            src={`/agents/${art}-cutout.webp`}
            alt=""
            width={160}
            height={160}
            className="absolute bottom-0 left-1/2 size-40 -translate-x-1/2 translate-y-2"
          />
        )}
        <span className="absolute top-4 left-4 inline-flex items-center gap-1.5 rounded-full bg-glass-strong px-2.5 py-1.5 text-xs font-medium text-text-primary tabular-nums">
          <Lock className="size-3" aria-hidden />
          {priceText ? `${priceText} in escrow` : "Payment in escrow"}
        </span>
      </div>
      <div className="flex flex-col gap-5 p-6">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-[22px] font-medium tracking-[-0.4px] text-text-primary">Order placed</h2>
          <p className="text-sm leading-normal text-text-secondary">
            {`Your payment${priceText ? ` of ${priceText}` : ""} is held in escrow until ${business.name} delivers the report. Reports usually arrive within a minute.`}
          </p>
        </div>
        <ol className="flex flex-col" aria-label="Order progress">
          <Step
            index={0}
            state="done"
            title="Payment held in escrow"
            detail={
              <span className="inline-flex items-center gap-1.5">
                Payment <TxLink hash={placed.buyTx} />
              </span>
            }
          />
          <Step
            index={1}
            state={stopped ? "stopped" : delivered ? "done" : "live"}
            title={stopped ? "Order not delivered" : "Report in preparation"}
            detail={
              stopped
                ? status === "declined"
                  ? "The business declined the order and returned your payment."
                  : "The payment was returned to your wallet."
                : delivered
                  ? "The agent has finished the report."
                  : "The agent is processing your order."
            }
          />
          <Step
            index={2}
            last
            state={delivered ? "done" : "todo"}
            title="Report delivered"
            detail={delivered ? "It is in your inbox, sealed to your key." : "It appears in your inbox, sealed to your key."}
          />
        </ol>
        <div className="flex flex-col gap-2.5">
          <Button size="lg" className="h-11 w-full" render={<Link href={`/inbox/${business.vault}/${placed.orderId}`} />} nativeButton={false} role="link">
            {delivered ? "Open the report" : "View the order"}
          </Button>
          <Button variant="ghost" size="lg" className="h-11 w-full bg-surface-muted" onClick={onAnother}>
            Place another order
          </Button>
        </div>
      </div>
    </div>
  );
}
