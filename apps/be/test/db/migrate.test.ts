import { copyFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { memoryDb } from "../../src/db/client.ts";
import { MIGRATIONS_DIR, runMigrations } from "../../src/db/migrate.ts";

describe("runMigrations", () => {
  test("creates the qredit schema once", async () => {
    const db = await memoryDb();
    expect((await runMigrations(db, MIGRATIONS_DIR))[0]).toBe("001_init.sql");
    expect(await runMigrations(db, MIGRATIONS_DIR)).toEqual([]);
    const tables = await db.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'qredit' order by table_name",
    );
    expect(tables.map((t) => t.table_name)).toEqual([
      "businesses", "cards", "decisions", "envelopes", "faucet_grants", "orders", "schema_migrations", "watcher_state",
    ]);
    await db.close();
  });

  test("concurrent runs apply each file once and both resolve", async () => {
    const db = await memoryDb();
    const [a, b] = await Promise.all([runMigrations(db, MIGRATIONS_DIR), runMigrations(db, MIGRATIONS_DIR)]);
    expect([...a, ...b].filter((f) => f === "001_init.sql").length).toBe(1);
    const rows = await db.query("select name from qredit.schema_migrations where name = '001_init.sql'");
    expect(rows.length).toBe(1);
    await db.close();
  });

  test("order and decision checks reject malformed values", async () => {
    const db = await memoryDb();
    await runMigrations(db, MIGRATIONS_DIR);
    const ins = (vault: string, orderId: string, price: string) =>
      db.query(
        "insert into qredit.orders (vault, order_id, buyer, service_id, price, request_ref, deadline, status, placed_tx, placed_block) values ($1, $2, $3, 0, $4, $5, 1, 'open', '0x', 1)",
        [vault, orderId, `0x${"b".repeat(40)}`, price, `0x${"1".repeat(64)}`],
      );
    await ins(`0x${"a".repeat(40)}`, "1", "5");
    await expect(ins(`0x${"A".repeat(40)}`, "2", "5")).rejects.toThrow();
    await expect(ins(`0x${"a".repeat(40)}`, "x", "5")).rejects.toThrow();
    await expect(ins(`0x${"a".repeat(40)}`, "3", "-1")).rejects.toThrow();
    await expect(
      db.query("insert into qredit.decisions (vault, decision, reason, cost) values ('v', 'accepted', 'r', 'abc')"),
    ).rejects.toThrow();
    await db.close();
  });

  test("every table has row level security enabled", async () => {
    const db = await memoryDb();
    await runMigrations(db, MIGRATIONS_DIR);
    const rows = await db.query<{ relname: string; relrowsecurity: boolean }>(
      "select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'qredit' and c.relkind = 'r'",
    );
    expect(rows.length).toBe(8);
    expect(rows.every((r) => r.relrowsecurity)).toBe(true);
    await db.close();
  });

  test("003 accepts the v2 statuses and versions and refuses others", async () => {
    const db = await memoryDb();
    await runMigrations(db, MIGRATIONS_DIR);
    const order = (id: string, status: string) =>
      db.query(
        "insert into qredit.orders (vault, order_id, buyer, service_id, price, request_ref, deadline, status, placed_tx, placed_block) values ($1, $2, $3, 0, '5', $4, 1, $5, '0x', 1)",
        [`0x${"a".repeat(40)}`, id, `0x${"b".repeat(40)}`, `0x${"1".repeat(64)}`, status],
      );
    for (const [i, s] of ["in_review", "settled", "rejected", "delivered"].entries()) await order(String(i + 1), s);
    await expect(order("9", "bogus")).rejects.toThrow();
    const business = (vault: string, version: number) =>
      db.query(
        "insert into qredit.businesses (slug, vault, name, tagline, services, operator, spender, start_block, version) values ('sl', $1, 'n', 't', '[]', $1, $1, 1, $2)",
        [vault, version],
      );
    await business(`0x${"1".repeat(40)}`, 1);
    await business(`0x${"2".repeat(40)}`, 2);
    await expect(business(`0x${"3".repeat(40)}`, 3)).rejects.toThrow();
    await expect(business(`0x${"4".repeat(40)}`, 2)).rejects.toThrow(); // one live v2 vault per slug
    await db.query("update qredit.businesses set retired = true where vault = $1", [`0x${"2".repeat(40)}`]);
    await business(`0x${"4".repeat(40)}`, 2); // a retired vault frees its slot
    await db.close();
  });

  test("003 keeps rows written under 001 and 002", async () => {
    const db = await memoryDb();
    const early = mkdtempSync(join(tmpdir(), "qredit-mig-"));
    for (const f of ["001_init.sql", "002_indexes_and_checks.sql"]) copyFileSync(join(MIGRATIONS_DIR, f), join(early, f));
    expect(await runMigrations(db, early)).toEqual(["001_init.sql", "002_indexes_and_checks.sql"]);
    const vault = `0x${"a".repeat(40)}`;
    await db.query(
      "insert into qredit.businesses (slug, vault, name, tagline, services, operator, spender, start_block) values ('sl', $1, 'n', 't', '[]', $1, $1, 1)",
      [vault],
    );
    await db.query(
      "insert into qredit.orders (vault, order_id, buyer, service_id, price, request_ref, deadline, status, placed_tx, placed_block) values ($1, '1', $2, 0, '5', $3, 1, 'delivered', '0x', 1)",
      [vault, `0x${"b".repeat(40)}`, `0x${"1".repeat(64)}`],
    );
    expect(await runMigrations(db, MIGRATIONS_DIR)).toEqual(["003_vault_v2.sql", "004_retired_vaults.sql"]);
    const [b] = await db.query<{ version: number; ended: string | null }>("select version, ended from qredit.businesses where vault = $1", [vault]);
    expect([Number(b!.version), b!.ended]).toEqual([1, null]);
    const [o] = await db.query<{ status: string; review_ends: string | null; refund: string | null }>(
      "select status, review_ends, refund from qredit.orders where vault = $1",
      [vault],
    );
    expect([o!.status, o!.review_ends, o!.refund]).toEqual(["delivered", null, null]);
    await db.query("update qredit.orders set status = 'in_review', review_ends = 2, refund = '7' where vault = $1", [vault]);
    await db.query("update qredit.businesses set version = 2, ended = 'closed' where vault = $1", [vault]);
    await db.close();
  });

  test("004 keeps rows written under 003 as live and lets a retired vault share a slug and version", async () => {
    const db = await memoryDb();
    const early = mkdtempSync(join(tmpdir(), "qredit-mig-"));
    for (const f of ["001_init.sql", "002_indexes_and_checks.sql", "003_vault_v2.sql"]) copyFileSync(join(MIGRATIONS_DIR, f), join(early, f));
    await runMigrations(db, early);
    const v = (c: string) => `0x${c.repeat(40)}`;
    const add = (vault: string, version: number) =>
      db.query(
        "insert into qredit.businesses (slug, vault, name, tagline, services, operator, spender, start_block, version) values ('sl', $1, 'n', 't', '[]', $1, $1, 1, $2)",
        [vault, version],
      );
    await add(v("a"), 1);
    await add(v("b"), 2);
    expect(await runMigrations(db, MIGRATIONS_DIR)).toEqual(["004_retired_vaults.sql"]);
    const rows = await db.query<{ vault: string; retired: boolean }>("select vault, retired from qredit.businesses order by vault");
    expect(rows.map((r) => r.retired)).toEqual([false, false]);
    await expect(add(v("c"), 2)).rejects.toThrow();
    await db.query("update qredit.businesses set retired = true where vault = $1", [v("b")]);
    await add(v("c"), 2);
    await db.close();
  });
});
