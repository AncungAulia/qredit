import { useRef, useState } from "react";
import { ReportUnreadable } from "@qredit/qore/seal-shared";
import type { Delivery, OpenedReport } from "@/modules/inbox/api/inbox.api";
import type { SignatureResult } from "@/modules/inbox/api/reportSignature";
import { useOpenReport, useReportSignature } from "@/modules/inbox/api/useInbox";
import { parseReport, type ParsedReport } from "@/modules/inbox/schemas/report.schema";
import { testWalletOf } from "@/modules/wallet/signer";
import { useWallet } from "@/modules/wallet/WalletProvider";

type Hex = `0x${string}`;

/** A report that may be shown: its signature result is known and is not `invalid`. */
export type ShownReport = {
  kind: "shown";
  opened: OpenedReport;
  /** Null when the report has a format this page cannot show. */
  parsed: ParsedReport | null;
  signature: Exclude<SignatureResult, "invalid">;
  /** True while Try again repeats the signature check. */
  rechecking: boolean;
};

/** Only `shown` holds the report. `checking` is after the report was unsealed; `hidden` is a wrong signature. */
export type ReportPhase = { kind: "sealed" | "opening" | "checking" | "failed" | "unreadable" | "hidden" } | ShownReport;

type Held = { run: number; key: string; wallet: unknown; phase: ReportPhase };

const SEALED: ReportPhase = { kind: "sealed" };

/**
 * Opens a delivered report, then parses it, then checks its signature. The state lives in the page and not in the query
 * cache. It belongs to one vault, order, envelope and wallet: the phase is derived from them on every render, so a
 * change of any of them takes the report off the page at once. Each run has a number, and an answer of an older run is
 * ignored.
 */
export function useReportSession(vault: Hex, orderId: string, delivery: Delivery | undefined) {
  const open = useOpenReport();
  const checkSignature = useReportSignature();
  const wallet = useWallet((s) => testWalletOf(s.session));
  const key = `${vault}:${orderId}:${delivery?.envelopeHash ?? ""}`;
  const [held, setHeld] = useState<Held>({ run: 0, key: "", wallet: null, phase: SEALED });
  const lastRun = useRef(0);
  const recheckRun = useRef(0);
  const phase = held.key === key && held.wallet === wallet ? held.phase : SEALED;

  /** Starts a run for the current key and wallet; the returned function changes the phase only while the run is the newest. */
  const begin = (first: ReportPhase) => {
    const run = ++lastRun.current;
    setHeld({ run, key, wallet, phase: first });
    return (next: ReportPhase) => setHeld((now) => (now.run === run ? { ...now, phase: next } : now));
  };

  const check = (opened: OpenedReport) => checkSignature({ vault, orderId, report: opened.report, deliveredTx: opened.deliveredTx });

  const openReport = async () => {
    if (!delivery) return;
    const show = begin({ kind: "opening" });
    // Let the opening state paint before the keys do their work.
    await new Promise((resolve) => setTimeout(resolve, 50));
    try {
      const opened = await open(vault, orderId, delivery);
      const parsed = parseReport(opened.report);
      show({ kind: "checking" });
      const signature = await check(opened);
      show(signature === "invalid" ? { kind: "hidden" } : { kind: "shown", opened, parsed, signature, rechecking: false });
    } catch (e) {
      show({ kind: e instanceof ReportUnreadable ? "unreadable" : "failed" });
    }
  };

  /** Repeats only the signature check of an unchecked report. It does nothing while a repeat is already running. */
  const recheck = async () => {
    if (phase.kind !== "shown" || phase.signature !== "unchecked" || (recheckRun.current !== 0 && recheckRun.current === lastRun.current)) return;
    const show = begin({ ...phase, rechecking: true });
    const run = (recheckRun.current = lastRun.current);
    try {
      const signature = await check(phase.opened);
      show(signature === "invalid" ? { kind: "hidden" } : { ...phase, signature, rechecking: false });
    } catch {
      show({ ...phase, rechecking: false });
    } finally {
      if (recheckRun.current === run) recheckRun.current = 0;
    }
  };

  return { phase, wallet, openReport, recheck };
}
