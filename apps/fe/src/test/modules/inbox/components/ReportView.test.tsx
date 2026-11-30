import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { ReportView } from "@/modules/inbox/components/ReportView";
import type { ParsedReport } from "@/modules/inbox/schemas/report.schema";

const CHECKED = "Checked 1 address against qredit-synthetic-sanctions-v1.";
const NONE = "No address matched.";

const parsed = (notes: string[], generatedBy: string) =>
  ({
    report: {
      subject: "", verdict: { label: "no match", rule: "no address is on the sanctions list" }, summary: "Verdict: no match.",
      findings: [CHECKED, NONE], notes, generatedBy, createdAt: new Date("2026-11-30T08:56:00Z"),
    },
    grade: null, keyFacts: [], facts: [], extras: [],
  }) as unknown as ParsedReport;

test("a report without model text lists each finding once", () => {
  render(<ReportView parsed={parsed([CHECKED, NONE], "facts-only")} />);
  expect(screen.getAllByText(CHECKED)).toHaveLength(1);
  expect(screen.getAllByText(NONE)).toHaveLength(1);
  expect(screen.queryByText(/Notes taken from the facts/)).not.toBeInTheDocument();
});

test("notes that add something to the findings are still shown, with who wrote them", () => {
  render(<ReportView parsed={parsed(["The address is not listed."], "google/some-model")} />);
  expect(screen.getByText("The address is not listed.")).toBeInTheDocument();
  expect(screen.getByText(/Notes written by google.some-model/)).toBeInTheDocument();
});
