import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";

let data: unknown;
vi.mock("@/modules/market", () => ({ useBusinessQuery: () => ({ data, isError: false }) }));
vi.mock("@/modules/orders/components/OrderForm", () => ({ OrderForm: () => <div>order form</div> }));
vi.mock("next/link", () => ({ default: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));
import { NewOrderPage } from "@/modules/orders/components/NewOrderPage";

const business = { slug: "due-diligence", name: "Due Diligence", version: 2, retired: false };

test("a live business takes orders", () => {
  data = business;
  render(<NewOrderPage slug="due-diligence" />);
  expect(screen.getByText("order form")).toBeInTheDocument();
});

test("a retired vault takes no orders and shows the not-found state", () => {
  data = { ...business, retired: true };
  render(<NewOrderPage slug="due-diligence" />);
  expect(screen.getByText("This business does not exist.")).toBeInTheDocument();
  expect(screen.queryByText("order form")).not.toBeInTheDocument();
});
