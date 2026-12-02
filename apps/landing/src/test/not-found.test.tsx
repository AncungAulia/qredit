import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import NotFound from "../../app/not-found";

test("the not-found page says the page does not exist and leads home", () => {
  render(<NotFound />);
  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  expect(
    screen.getByRole("heading", { level: 1, name: "This page does not exist." }),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Go to the home page" })).toHaveAttribute("href", "/");
  expect(screen.getByRole("link", { name: "Qredit, home page" })).toHaveAttribute("href", "/");
  expect(screen.getByRole("link", { name: "Open app" })).toHaveAttribute(
    "href",
    "https://app.qredit.fun/",
  );
});
