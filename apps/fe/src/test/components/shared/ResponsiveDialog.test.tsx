import { render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { ResponsiveDialog } from "@/components/shared/ResponsiveDialog";
import { useDesktopViewport } from "@/test/helpers/wallet";

beforeEach(() => useDesktopViewport());

test("a dialog is fully hidden, not see-through, while a confirmation is open on top of it", async () => {
  const ui = (confirming: boolean) => (
    <ResponsiveDialog open onOpenChange={vi.fn()} title="Unlock your test wallet">
      <ConfirmDialog
        open={confirming}
        onOpenChange={vi.fn()}
        title="Forget this wallet?"
        body="The encrypted wallet is removed from this browser."
        confirmLabel="Forget wallet"
        onConfirm={vi.fn()}
      />
    </ResponsiveDialog>
  );
  const { rerender } = render(ui(false));
  const parent = screen.getByRole("dialog");
  expect(parent).not.toHaveAttribute("data-nested-dialog-open");

  rerender(ui(true));
  expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
  expect(parent).toHaveAttribute("data-nested-dialog-open");
  // jsdom applies no Tailwind CSS, so this checks the rule that hides the dialog.
  expect(parent).toHaveClass("data-[nested-dialog-open]:opacity-0");
  expect(parent.className).not.toMatch(/nested-dialog-open\]:opacity-[1-9]/);
});
