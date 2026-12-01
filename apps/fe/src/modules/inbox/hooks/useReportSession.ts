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

/** `unsealed`: the report was opened once for this key and wallet, whatever happened after that. */
type Held = { run: number; key: string; wallet: unknown; unsealed: boolean; phase: ReportPhase };

const SEALED: ReportPhase = { kind: "sealed" };

/** An error in the parser only means that the page cannot show the report; its signature is still checked. */
function parseOrNull(report: unknown): ParsedReport | null {
  try {
    return parseReport(report);
  } catch {
    return null;
  }
}

/**
 * Opens a delivered report, then parses it, then checks its signature. The state lives in the page and not in the query
 * cache. It belongs to one vault, order, envelope and wallet: the phase is derived from them on every render, so a
 * change of any of them takes the report off the page at once. Each run has a number, and an answer of an older run is
 * ignored. Once a report was unsealed, `unsealed` stays true through every later failure, so it can be rejected.
 */
export function useReportSession(vault: Hex, orderId: string, delivery: Delivery | undefined) {
  const open = useOpenReport();
  const checkSignature = useReportSignature();
  const wallet = useWallet((s) => testWalletOf(s.session));
  const key = `${vault}:${orderId}:${delivery?.envelopeHash ?? ""}`;
  const [held, setHeld] = useState<Held>({ run: 0, key: "", wallet: null, unsealed: false, phase: SEALED });
  const lastRun = useRef(0);
  const recheckRun = useRef(0);
  const isCurrent = (h: Held) => h.key === key && h.wallet === wallet;
  const phase = isCurrent(held) ? held.phase : SEALED;
  const unsealed = isCurrent(held) && held.unsealed;

  /** Starts a run for the current key and wallet; the returned function changes the phase only while the run is the newest. */
  const begin = (first: ReportPhase) => {
    const run = ++lastRun.current;
    // Opening the same report again does not forget that it was already unsealed.
    setHeld((now) => ({ run, key, wallet, unsealed: isCurrent(now) && now.unsealed, phase: first }));
    return (next: ReportPhase) => setHeld((now) => (now.run === run ? { ...now, unsealed: now.unsealed || next.kind === "checking", phase: next } : now));
  };

  const check = (opened: OpenedReport) => checkSignature({ vault, orderId, report: opened.report, deliveredTx: opened.deliveredTx });

  const openReport = async () => {
    if (!delivery) return;
    const show = begin({ kind: "opening" });
    // Let the opening state paint before the keys do their work.
    await new Promise((resolve) => setTimeout(resolve, 50));
    try {
      const opened = await open(vault, orderId, delivery);
      show({ kind: "checking" });
      const parsed = parseOrNull(opened.report);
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

  return { phase, unsealed, wallet, openReport, recheck };
}
