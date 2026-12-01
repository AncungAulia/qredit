import { afterEach, beforeEach, expect, test, vi } from "vitest";

const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError } }));

import { downloadReport } from "@/modules/inbox/lib/download";

const createObjectURL = vi.fn<(blob: Blob) => string>(() => "blob:x");
const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
});
afterEach(() => document.body.replaceChildren());

test("the file holds the whole unsealed report, including auth, so others can check the signature", async () => {
  const report = { v: 1, laterField: { a: 1 }, auth: { scheme: "ml-dsa-87", signer: "0x1", signature: "AAAA" } };
  downloadReport(report, "report.json");
  expect(click).toHaveBeenCalledTimes(1);
  expect(JSON.parse(await createObjectURL.mock.calls[0]![0].text())).toEqual(report);
  expect(toastError).not.toHaveBeenCalled();
});

test("a report too deeply nested to save says so and does not throw", () => {
  let report: unknown = 1;
  for (let i = 0; i < 20_000; i++) report = { a: report };
  expect(() => downloadReport(report, "report.json")).not.toThrow();
  expect(toastError).toHaveBeenCalledWith("The report could not be downloaded.");
  expect(click).not.toHaveBeenCalled();
});
