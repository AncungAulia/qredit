import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { InlineWordmark } from "@/components/shared/InlineWordmark";
import { INLINE_ART } from "@/config/wordmark";

test("the letters stand on the baseline of the text; only the tail of the Q goes below it", () => {
  render(<InlineWordmark />);
  const classes = screen.getByRole("img", { name: "Qredit" }).getAttribute("class") ?? "";
  const height = Number(/(?:^|\s)h-\[([\d.]+)em\]/.exec(classes)?.[1]);
  const shift = Number(/(?:^|\s)align-\[(-?[\d.]+)em\]/.exec(classes)?.[1]);

  // The second path holds "redit". It starts at the foot of the r, which is on the baseline.
  const { transform, d } = INLINE_ART.paths[1];
  const moved = Number(/translate\(\S+ (-?[\d.]+)\)/.exec(transform)?.[1]);
  const foot = Number(/^M[\d.]+ ([\d.]+)/.exec(d)?.[1]);
  const belowBaseline = INLINE_ART.height - (foot + moved);
  expect(belowBaseline).toBeGreaterThan(0);

  expect(shift).toBeCloseTo((-belowBaseline / INLINE_ART.height) * height, 3);
});
