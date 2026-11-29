import { render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";

const business = (slug: string, name: string) => ({
  slug, name, vault: `0x${slug.length}49a2e287ce1b4dff363b6c88fdb13fada113e2cb`, tagline: "t", services: [], operator: "0x2", spender: "0x3", startBlock: 1, version: 2,
});
const rows = [
  { business: business("due-diligence", "Due Diligence"), vault: { state: "Active" } },
  { business: business("sanctions-screen", "Sanctions Screen"), vault: { state: "Raising" } },
];
vi.mock("@/modules/market", () => ({
  useMarketQuery: () => ({ data: rows }),
  isLoaded: (r: { failed?: true }) => !r.failed,
}));
vi.mock("@/modules/proof/api/useProofQuery", () => ({
  useProofQuery: () => ({ data: [{ id: "books", status: "proven", detail: "" }, { id: "factory", status: "proven", detail: "" }], isError: false }),
}));
vi.mock("@/modules/proof/lib/agentProof", async (orig) => ({
  ...(await orig<typeof import("@/modules/proof/lib/agentProof")>()),
  attacksFor: (slug: string) => (slug === "due-diligence" ? [{ id: "x" }, { id: "y" }] : []),
}));
import { AgentCards } from "@/modules/proof/components/AgentCards";

test("each agent shows its rules, its refused attempts and one link to its own proof", () => {
  render(<AgentCards />);
  const cards = screen.getAllByRole("listitem");
  expect(cards).toHaveLength(2);
  const first = within(cards[0]);
  expect(first.getByText("Due Diligence")).toBeInTheDocument();
  expect(first.getByText("Repaying")).toBeInTheDocument();
  expect(first.getByText("2 of 2")).toBeInTheDocument();
  expect(within(first.getByText("Refused attempts").parentElement!).getByText("2")).toBeInTheDocument();
  expect(within(within(cards[1]).getByText("Refused attempts").parentElement!).getByText("0")).toBeInTheDocument();
  const link = first.getByRole("link", { name: "View proof" });
  expect(link).toHaveAttribute("href", "/proof/due-diligence");
  expect(first.getAllByRole("link")).toHaveLength(1);
});
