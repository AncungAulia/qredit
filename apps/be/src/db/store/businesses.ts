import type { VaultVersion } from "@qredit/qore";
import type { Db, Queryable } from "../client.ts";
import { lc } from "./lc.ts";

export type Ended = "defaulted" | "closed";

export interface Business {
  slug: string;
  vault: string;
  name: string;
  tagline: string;
  services: unknown;
  operator: string;
  spender: string;
  startBlock: number;
  /** The LoanVault build of the vault; v1 vaults stay listed for old orders and positions only. */
  version: VaultVersion;
  /** Set by the watcher from LoanEnded; null while the loan runs. */
  ended: Ended | null;
  /** Replaced by a fresh vault of the same version: still watched and readable, never served as live. */
  retired: boolean;
}

export type BusinessInput = Omit<Business, "version" | "ended" | "retired"> & { version?: VaultVersion };

/**
 * Spender and operator are set on first insert only: a re-register must not undo a watcher AgentRotated update.
 * A different vault for a slug and version that already has a live one retires the old row, in the same transaction
 * as the insert; the same vault registered again changes nothing but its descriptive fields.
 */
export async function upsertBusiness(db: Db, b: BusinessInput): Promise<void> {
  const version = b.version ?? 1;
  await db.transaction(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(hashtext($1))", [`business:${b.slug}:${version}`]);
    await tx.query(
      `update qredit.businesses set retired = true
       where slug = $1 and version = $2 and not retired and vault <> $3
         and not exists (select 1 from qredit.businesses where vault = $3 and retired)`,
      [b.slug, version, lc(b.vault)],
    );
    await tx.query(
      `insert into qredit.businesses (slug, vault, name, tagline, services, operator, spender, start_block, version)
       values ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9)
       on conflict (vault) do update set slug = excluded.slug, name = excluded.name, tagline = excluded.tagline,
         services = excluded.services, start_block = excluded.start_block`,
      [b.slug, lc(b.vault), b.name, b.tagline, JSON.stringify(b.services), lc(b.operator), lc(b.spender), b.startBlock, version],
    );
  });
}

/** True when this vault was replaced; a retired vault is never registered as live again. */
export async function isRetiredVault(db: Queryable, vault: string): Promise<boolean> {
  return (await db.query("select 1 from qredit.businesses where vault = $1 and retired", [lc(vault)])).length > 0;
}

type BusinessRow = {
  slug: string; vault: string; name: string; tagline: string; services: unknown; operator: string; spender: string;
  start_block: string | number; version: string | number; ended: Ended | null; retired: boolean;
};
const toBusiness = (r: BusinessRow): Business => ({
  slug: r.slug, vault: r.vault, name: r.name, tagline: r.tagline, services: r.services,
  operator: r.operator, spender: r.spender, startBlock: Number(r.start_block),
  version: Number(r.version) === 2 ? 2 : 1, ended: r.ended, retired: r.retired,
});

export async function listBusinesses(db: Queryable): Promise<Business[]> {
  return (await db.query<BusinessRow>("select * from qredit.businesses order by created_at, slug, version")).map(toBusiness);
}

/** The newest live vault of a slug (the v2 vault once it exists); the newest row when every vault is retired. */
export async function getBusiness(db: Queryable, slug: string): Promise<Business | null> {
  const [r] = await db.query<BusinessRow>("select * from qredit.businesses where slug = $1 order by retired, version desc, created_at desc limit 1", [slug]);
  return r ? toBusiness(r) : null;
}

/** Records the end of a loan once; a later LoanEnded for the same vault changes nothing. */
export async function setBusinessEnded(db: Queryable, vault: string, ended: Ended): Promise<boolean> {
  const rows = await db.query("update qredit.businesses set ended = $2 where vault = $1 and ended is null returning 1", [lc(vault), ended]);
  return rows.length > 0;
}

/** Follows a RotateAgent order, so the relayer and the window keeper use the new keys. */
export async function setBusinessAgents(db: Queryable, vault: string, spender: string, operator: string): Promise<boolean> {
  const rows = await db.query(
    "update qredit.businesses set spender = $2, operator = $3 where vault = $1 returning 1",
    [lc(vault), lc(spender), lc(operator)],
  );
  return rows.length > 0;
}
