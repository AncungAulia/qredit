import { expect, test } from "vitest";
import type { Attack } from "@/config/attacks";
import { attacksFor, rulesProvenText } from "@/modules/proof/lib/agentProof";

const attack = (id: string, slug?: string): Attack => ({
  id,
  icon: (() => null) as unknown as Attack["icon"],
  title: id,
  tried: "",
  stoppedBy: "",
  txHash: null,
  slug,
});

test("an agent gets only the attacks recorded against its own vault", () => {
  const list = [attack("a", "due-diligence"), attack("b"), attack("c", "sanctions-screen"), attack("d", "due-diligence")];
  expect(attacksFor("due-diligence", list).map((a) => a.id)).toEqual(["a", "d"]);
  expect(attacksFor("contract-auditor", list)).toEqual([]);
});

test("no listed attack is attached to a vault that was not checked", () => {
  // The smoke vault is not a listed business, so no shipped attack may name a slug that is not a v2 business.
  const slugs = new Set(["counterparty-check", "sanctions-screen", "due-diligence", "contract-auditor"]);
  expect(attacksFor("x").length).toBe(0);
  return import("@/config/attacks").then(({ ATTACKS }) => {
    for (const a of ATTACKS) if (a.slug) expect(slugs.has(a.slug)).toBe(true);
  });
});

test("rules proven counts the proven checks over the applicable ones", () => {
  const r = (status: "proven" | "failed" | "na") => ({ id: "books" as const, status, detail: "" });
  expect(rulesProvenText([r("proven"), r("proven"), r("na"), r("failed")])).toBe("2 of 3");
});
