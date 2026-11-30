import { expect, test, vi } from "vitest";

vi.mock("@/components/layout/AppShell", () => ({ AppShell: () => null }));
vi.mock("@/modules/proof", () => ({ AgentProofPage: () => null }));
const getBusiness = vi.fn();
vi.mock("@/modules/market", () => ({ getBusiness: (s: string) => getBusiness(s) }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
import { ApiError } from "@/lib/apiClient";
import Page, { generateMetadata } from "../../../app/proof/[slug]/page";

test("the title is the business name and proof", async () => {
  getBusiness.mockResolvedValueOnce({ name: "Due Diligence", version: 2 });
  expect(await generateMetadata({ params: Promise.resolve({ slug: "due-diligence" }) })).toEqual({ title: "Due Diligence proof" });
});

test("an unknown slug is the not-found page; an unreachable service still renders", async () => {
  getBusiness.mockRejectedValueOnce(new ApiError("notFound", 404));
  await expect(Page({ params: Promise.resolve({ slug: "nope" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  getBusiness.mockRejectedValueOnce(new ApiError("network"));
  await expect(Page({ params: Promise.resolve({ slug: "down" }) })).resolves.toBeTruthy();
});

test("a business with only a retired vault is not found", async () => {
  getBusiness.mockResolvedValueOnce({ name: "Old", version: 2, retired: true });
  await expect(Page({ params: Promise.resolve({ slug: "old" }) })).rejects.toThrow("NEXT_NOT_FOUND");
});

test("a business with only a v1 vault is not found", async () => {
  getBusiness.mockResolvedValueOnce({ name: "Old", version: 1 });
  await expect(Page({ params: Promise.resolve({ slug: "old" }) })).rejects.toThrow("NEXT_NOT_FOUND");
});
