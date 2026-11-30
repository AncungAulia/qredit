import { toast } from "sonner";

/**
 * Saves an opened report to the device of the person as a JSON file: the whole unsealed report with its `auth`, so
 * others can check the signature. The report stays in the browser: nothing is sent anywhere. A report that cannot be
 * written as JSON (it is nested too deeply) shows an error instead.
 */
export function downloadReport(report: unknown, filename: string): void {
  let json: string;
  try {
    json = JSON.stringify(report, null, 2);
  } catch {
    toast.error("The report could not be downloaded.");
    return;
  }
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
