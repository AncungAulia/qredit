import type { Business } from "../db/store/businesses.ts";

/** v1 and retired vaults are kept for old orders only; the relayer and the window keeper act on live v2 vaults. */
const live = (businesses: Business[]) => businesses.filter((b) => b.version === 2 && !b.retired);

/** Vault address (lowercase) to the spender key the relayer may sign for. */
export const v2Spenders = (businesses: Business[]): Map<string, string> =>
  new Map(live(businesses).map((b) => [b.vault.toLowerCase(), b.spender.toLowerCase()] as const));

/** Per operator account, the v2 vaults its window must allow. */
export function windowItems<A extends { evm: string }>(operators: A[], businesses: Business[]) {
  const vaults = live(businesses);
  return operators
    .map((account) => ({ account, targets: vaults.filter((b) => b.operator.toLowerCase() === account.evm.toLowerCase()).map((b) => b.vault) }))
    .filter((i) => i.targets.length > 0);
}

/** The live v2 business that owns `vault` (any letter case), or undefined. */
export function findLiveVault(businesses: Business[], vault: string): Business | undefined {
  return live(businesses).find((b) => b.vault.toLowerCase() === vault.toLowerCase());
}
