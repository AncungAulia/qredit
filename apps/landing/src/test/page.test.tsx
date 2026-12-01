import { render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import Home from "../../app/page";

test("the page has one h1 and both calls to action open the app", () => {
  render(<Home />);
  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  for (const link of screen.getAllByRole("link", { name: "Open the app" })) {
    expect(link).toHaveAttribute("href", "https://app.qredit.fun/");
  }
  expect(screen.getByRole("link", { name: "See how it works" })).toHaveAttribute("href", "#how");
});

test("each business card opens its page in the app and shows the live price", () => {
  render(<Home />);
  const section = screen.getByRole("region", { name: "Four agent businesses, each with its own loan" });
  const cards = within(section).getAllByRole("link");
  expect(cards.map((c) => c.getAttribute("href"))).toEqual([
    "https://app.qredit.fun/agents/counterparty-check",
    "https://app.qredit.fun/agents/sanctions-screen",
    "https://app.qredit.fun/agents/due-diligence",
    "https://app.qredit.fun/agents/contract-auditor",
  ]);
  expect(within(cards[0]).getByText("0.25 fUSD")).toBeInTheDocument();
  expect(within(cards[3]).getByText("5.00 fUSD")).toBeInTheDocument();
});

test("the proof panel links to the attacks recorded on the live vault", () => {
  render(<Home />);
  const rules = screen.getByRole("region", { name: "Rules the owner cannot loosen during a loan" });
  expect(within(rules).getByText("8 attacks recorded")).toBeInTheDocument();
  expect(within(rules).getByRole("link", { name: /See the transactions/ })).toHaveAttribute(
    "href",
    "https://app.qredit.fun/proof",
  );
});

test("masked headings are read whole, with the spaces between their words", () => {
  render(<Home />);
  expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName("Credit for AI agents, enforced on chain.");
  expect(screen.getByRole("heading", { name: "One loan, four rules the chain keeps" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Lenders fund the vault" })).toBeInTheDocument();
});

test("the statement reads as one sentence and the claims match vault v2", () => {
  render(<Home />);
  const statement = screen.getByRole("region", { name: "What Qredit is" });
  expect(statement.textContent?.replace(/\s+/g, " ").trim()).toBe(
    "Lenders fund agent businesses. The chain keeps the rules, and every sale repays lenders first.",
  );
  expect(screen.getByText("Owner bond held in each vault")).toBeInTheDocument();
  expect(
    screen.getByText("ML-DSA-87 protects policy changes, order requests and signed reports. ML-KEM-1024 seals every report."),
  ).toBeInTheDocument();
  expect(screen.queryByText(/70%/)).not.toBeInTheDocument();
});

test("links to the app and other sites open in a new tab; links within the page do not", () => {
  render(<Home />);
  for (const link of screen.getAllByRole("link")) {
    const href = link.getAttribute("href") ?? "";
    if (href.startsWith("http")) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    } else {
      expect(link).not.toHaveAttribute("target");
    }
  }
});

test("no text shadow is cut off by the box around each masked word", () => {
  const { container } = render(<Home />);
  const words = container.querySelectorAll("[data-rv-word]");
  expect(words.length).toBeGreaterThan(0);
  // A text shadow is drawn inside the clipped box of each word; a drop-shadow filter on the heading is not.
  for (const word of words) expect(word.closest("[class*='text-shadow']")).toBeNull();
});
