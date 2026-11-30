import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { archiveDeployment, parseBusinessArgs, readArchive, vaultsToSkip, readDeployments, readDeploymentsV1, replaceDeployment, writeDeployment } from "../src/setup/deployments.ts";

describe("deployments.json", () => {
  test("missing file reads as empty; writes merge by slug", () => {
    const path = join(mkdtempSync(join(tmpdir(), "qredit-dep-")), "deployments.json");
    expect(readDeployments(path)).toEqual({});
    const d = { slug: "a", vault: "0x1", startBlock: 5, createTx: "0xc", spender: "0x2", operator: "0x3", agentPubkey: "ab", linkTx: "", windowTx: "" };
    writeDeployment(d, path);
    writeDeployment({ ...d, slug: "b", vault: "0x9" }, path);
    writeDeployment({ ...d, linkTx: "0xl" }, path);
    const all = readDeployments(path);
    expect(Object.keys(all)).toEqual(["a", "b"]);
    expect(all.a.linkTx).toBe("0xl");
  });
});

test("the v1 deployments are kept beside the v2 file", () => {
  const v1 = readDeploymentsV1();
  expect(Object.keys(v1).sort()).toEqual(["contract-auditor", "counterparty-check", "due-diligence", "sanctions-screen"]);
  expect(v1["counterparty-check"]!.vault).toBe("0x37bbb37dd96a973a22ca64bc809a8bc4d54b03d4");
});

describe("replacing a vault", () => {
  const dir = () => mkdtempSync(join(tmpdir(), "qredit-dep-"));
  const dep = (slug: string, vault: string) => ({ slug, vault, startBlock: 5, createTx: "0xc", spender: "0x2", operator: "0x3", agentPubkey: "ab", linkTx: "0xl", windowTx: "0xw" });

  test("the flag is read from the arguments, in any position", () => {
    expect(parseBusinessArgs(["create", "all"])).toEqual({ which: "all", replace: false });
    expect(parseBusinessArgs(["create", "all", "--replace"])).toEqual({ which: "all", replace: true });
    expect(parseBusinessArgs(["create", "--replace", "due-diligence"])).toEqual({ which: "due-diligence", replace: true });
    expect(() => parseBusinessArgs(["create"])).toThrow("usage");
    expect(() => parseBusinessArgs(["create", "all", "--bogus"])).toThrow("usage");
    expect(() => parseBusinessArgs(["list", "all"])).toThrow("usage");
  });

  test("archiving moves the current entry out and keeps the history per slug", () => {
    const live = join(dir(), "deployments.json");
    const archive = join(dir(), "deployments.v2-retired.json");
    writeDeployment(dep("a", "0x1"), live);
    writeDeployment(dep("b", "0x9"), live);
    expect(archiveDeployment("a", live, archive)?.vault).toBe("0x1");
    expect(Object.keys(readDeployments(live))).toEqual(["b"]);
    writeDeployment(dep("a", "0x2"), live);
    archiveDeployment("a", live, archive);
    expect(readArchive(archive).a!.map((d) => d.vault)).toEqual(["0x1", "0x2"]);
    expect(archiveDeployment("a", live, archive)).toBeNull(); // nothing current: nothing archived
    expect(readArchive(archive).a!.length).toBe(2);
  });

  test("the vault lookup always skips archived vaults, and with --replace the current one too", () => {
    const live = join(dir(), "deployments.json");
    const archive = join(dir(), "deployments.v2-retired.json");
    writeDeployment(dep("a", "0x1"), live);
    archiveDeployment("a", live, archive);
    expect(vaultsToSkip(false, undefined, archive)).toEqual(["0x1"]);
    expect(vaultsToSkip(true, "0x2", archive)).toEqual(["0x2", "0x1"]);
    expect(vaultsToSkip(true, undefined, archive)).toEqual(["0x1"]);
    expect(vaultsToSkip(false, "0x2", archive)).toEqual(["0x1"]);
  });

  test("the same vault is never archived twice", () => {
    const live = join(dir(), "deployments.json");
    const archive = join(dir(), "deployments.v2-retired.json");
    writeDeployment(dep("a", "0x1"), live);
    archiveDeployment("a", live, archive);
    writeDeployment(dep("a", "0x1"), live); // a crash restored the live entry
    archiveDeployment("a", live, archive);
    expect(readArchive(archive).a!.length).toBe(1);
  });

  test("replaceDeployment archives the old vault and writes the new one together", () => {
    const live = join(dir(), "deployments.json");
    const archive = join(dir(), "deployments.v2-retired.json");
    writeDeployment(dep("a", "0x1"), live);
    replaceDeployment({ ...dep("a", "0x2"), linkTx: "", windowTx: "" }, live, archive);
    expect(readDeployments(live).a!.vault).toBe("0x2");
    expect(readArchive(archive).a!.map((d) => d.vault)).toEqual(["0x1"]);
    expect(readArchive(join(dir(), "none.json"))).toEqual({});
  });
});
