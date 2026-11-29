import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Deployment = {
  slug: string; vault: string; startBlock: number; createTx: string;
  spender: string; operator: string; agentPubkey: string; linkTx: string; windowTx: string;
};
const DEFAULT = join(import.meta.dir, "..", "..", "deployments.json");
const V1 = join(import.meta.dir, "..", "..", "deployments.v1.json");

export const readDeployments = (path = DEFAULT): Record<string, Deployment> =>
  existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Record<string, Deployment>) : {};

export function writeDeployment(d: Deployment, path = DEFAULT): void {
  const all = { ...readDeployments(path), [d.slug]: d };
  const sorted = Object.fromEntries(Object.keys(all).sort().map((k) => [k, all[k]]));
  writeFileSync(path, `${JSON.stringify(sorted, null, 2)}\n`);
}

/** The v1 vaults (kept on chain, no longer served); `deployments.json` holds the v2 vaults. */
export const readDeploymentsV1 = (path = V1): Record<string, Deployment> => readDeployments(path);

const ARCHIVE = join(import.meta.dir, "..", "..", "deployments.v2-retired.json");

/** The v2 vaults that a later vault replaced, per slug, oldest first. Nothing serves them; they stay for the record. */
export const readArchive = (path = ARCHIVE): Record<string, Deployment[]> =>
  existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Record<string, Deployment[]>) : {};

/** Moves the current entry of `slug` to the archive (appended, never twice for the same vault). Returns it, or null when there is none. */
export function archiveDeployment(slug: string, path = DEFAULT, archivePath = ARCHIVE): Deployment | null {
  const all = readDeployments(path);
  const current = all[slug];
  if (!current) return null;
  const archive = readArchive(archivePath);
  const history = archive[slug] ?? [];
  if (!history.some((d) => d.vault.toLowerCase() === current.vault.toLowerCase())) {
    writeFileSync(archivePath, `${JSON.stringify({ ...archive, [slug]: [...history, current] }, null, 2)}\n`);
  }
  const { [slug]: _gone, ...rest } = all;
  writeFileSync(path, `${JSON.stringify(rest, null, 2)}\n`);
  return current;
}

/** Archives the current vault of the slug, then writes the new one in its place. */
export function replaceDeployment(next: Deployment, path = DEFAULT, archivePath = ARCHIVE): void {
  archiveDeployment(next.slug, path, archivePath);
  writeDeployment(next, path);
}

/** Every vault ever archived, for the vaults a replacement must not mistake for its own. */
export const archivedVaults = (archivePath = ARCHIVE): string[] => Object.values(readArchive(archivePath)).flat().map((d) => d.vault);

/** The vaults a lookup must not adopt: every archived one, and with --replace the current one as well. */
export const vaultsToSkip = (replace: boolean, currentVault: string | undefined, archivePath = ARCHIVE): string[] => [
  ...(replace && currentVault ? [currentVault] : []),
  ...archivedVaults(archivePath),
];

/** `business create <slug>|all [--replace]`: the flag may stand anywhere after `create`. */
export function parseBusinessArgs(args: string[]): { which: string; replace: boolean } {
  const [sub, ...rest] = args;
  const flags = rest.filter((a) => a.startsWith("--"));
  const names = rest.filter((a) => !a.startsWith("--"));
  const usage = "usage: business create <slug>|all [--replace]";
  if (sub !== "create" || names.length !== 1 || flags.some((f) => f !== "--replace")) throw new Error(usage);
  return { which: names[0]!, replace: flags.includes("--replace") };
}
