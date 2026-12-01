import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { ReportView } from "@/modules/inbox/components/ReportView";
import type { ParsedReport } from "@/modules/inbox/schemas/report.schema";

const CHECKED = "Checked 1 address against qredit-synthetic-sanctions-v1.";
const NONE = "No address matched.";

const parsed = (notes: string[], generatedBy: string, findings = [CHECKED, NONE]) =>
  ({
    report: {
      subject: "", verdict: { label: "no match", rule: "no address is on the sanctions list" }, summary: "Verdict: no match.",
      findings, notes, generatedBy, createdAt: new Date("2026-11-30T08:56:00Z"),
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

const FINDINGS = ["a", "a", " a", "", "é", "constructor"];
const NOTES = ["b", "a", "b", "A", " a", "a ", "", "", "e\u0301", "é", "__proto__", "constructor", "toString", "b"];

test("the notes keep their order, duplicates and exact comparison: the same as a search in the findings for each note", () => {
  const { container } = render(<ReportView parsed={parsed(NOTES, "google/some-model", FINDINGS)} />);
  const items = [...container.querySelectorAll('section[aria-labelledby="findings"] li')].map((li) => li.textContent);
  const expected = NOTES.filter((n) => !FINDINGS.includes(n));
  expect(expected).toEqual(["b", "b", "A", "a ", "e\u0301", "__proto__", "toString", "b"]);
  expect(items).toEqual([...FINDINGS, ...expected]);
});

test("the findings are not searched again for each note", () => {
  const findings = [...FINDINGS];
  findings.includes = vi.fn(() => false);
  findings.indexOf = vi.fn(() => -1);
  findings.some = vi.fn(() => false);
  render(<ReportView parsed={parsed(NOTES, "google/some-model", findings)} />);
  expect(findings.includes).not.toHaveBeenCalled();
  expect(findings.indexOf).not.toHaveBeenCalled();
  expect(findings.some).not.toHaveBeenCalled();
});
