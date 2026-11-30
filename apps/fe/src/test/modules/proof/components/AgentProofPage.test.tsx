import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";

let state: { data?: unknown; isError: boolean; error?: unknown } = { isError: false };
const business = { slug: "due-diligence", name: "Due Diligence", vault: "0x82fe93f9c16df308fa29c465ba5c0336268df5ab", tagline: "t", services: [], operator: "0x2", spender: "0x3", startBlock: 1, version: 2 };
vi.mock("@/modules/market", () => ({
  useBusinessQuery: () => ({ ...state, refetch: vi.fn() }),
  useVaultQuery: () => ({ data: { bondHeld: 1_500_000n }, isError: false }),
}));
vi.mock("@/modules/proof/api/useProofQuery", () => ({
  useProofQuery: () => ({ data: [{ id: "books", status: "proven", detail: "The books add up." }], isError: false, isRefetchError: false }),
  useBlockNumberQuery: () => ({ data: 10774016, isError: false }),
}));
vi.mock("@/modules/proof/lib/agentProof", async (orig) => ({
  ...(await orig<typeof import("@/modules/proof/lib/agentProof")>()),
  attacksFor: () => [],
}));
import { ApiError } from "@/lib/apiClient";
import { AgentProofPage } from "@/modules/proof/components/AgentProofPage";

test("shows the agent's rules, bond, block and an empty refused list", () => {
  state = { data: business, isError: false };
  render(<AgentProofPage slug="due-diligence" />);
  expect(screen.getByRole("heading", { level: 1, name: "Due Diligence" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Proof/ })).toHaveAttribute("href", "/proof");
  expect(screen.getByText("1 of 1")).toBeInTheDocument();
  expect(screen.getByText("1.50")).toBeInTheDocument();
  expect(screen.getByText("Block 10,774,016")).toBeInTheDocument();
  expect(screen.getByText("The books add up.")).toBeInTheDocument();
  expect(screen.queryByRole("heading", { level: 2, name: "Due Diligence" })).not.toBeInTheDocument();
  expect(screen.getByText("Chain at")).toBeInTheDocument();
  expect(screen.getByText(/No refused attempt is recorded/)).toBeInTheDocument();
});

test("an unknown slug shows the not-found state", () => {
  state = { isError: true, error: new ApiError("notFound", 404) };
  render(<AgentProofPage slug="nope" />);
  expect(screen.getByText("This agent does not exist.")).toBeInTheDocument();
});

test("a retired vault has no proof page and shows the not-found state", () => {
  state = { data: { ...business, retired: true }, isError: false };
  render(<AgentProofPage slug="due-diligence" />);
  expect(screen.getByText("This agent does not exist.")).toBeInTheDocument();
});

test("a v1 business has no v2 proof and shows the not-found state", () => {
  state = { data: { ...business, version: 1 }, isError: false };
  render(<AgentProofPage slug="due-diligence" />);
  expect(screen.getByText("This agent does not exist.")).toBeInTheDocument();
  expect(screen.queryByText("Rules proven")).not.toBeInTheDocument();
});
