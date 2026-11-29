// Records refused attacks against the live counterparty-check v2 vault on qorechain-diana, so the Proof page can cite real
// evidence. Every attack is simulated first; the send mode then broadcasts it with an explicit gas limit so the reverting
// transaction is mined, and keeps its hash and receipt status. Nothing moves fUSD: every attack is refused. Resumable:
// attacks-v2.json holds the hashes and outcomes; a rerun skips what is recorded.
//   bun --env-file=.env scripts/record-attacks.ts dry    (default: reads and simulations only, writes no file)
//   bun --env-file=.env scripts/record-attacks.ts send   (spends gas; run it only after the human said yes)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FUSD_ADDRESS, LOAN_VAULT_ABI, ORDER_STATUS, publicClientFor, scanChunked, SUPPLIERS, TESTNET, walletFor } from "@qredit/qore";
import { BaseError, decodeErrorResult, encodeFunctionData, keccak256, parseAbiItem, toHex, type Hex } from "viem";
import { revertName } from "../src/agent/chain.ts";
import { keysDir } from "../src/config.ts";
import { keystore } from "../src/keystore.ts";
import { loadAccount } from "../src/setup/accounts.ts";
import {
  applyOrderCalldata, decodeApplyInput, isRecorded, junkEcdsaSignature, KIND, lastApplied, OFFLINE_EVIDENCE, outcome, pickInReview,
  policyOrder, revertedText, type AppliedLog, type OrderRow,
} from "../src/setup/attacks.ts";
import { ensureWindow, TREASURY_WINDOW } from "../src/setup/chain.ts";
import deployments from "../deployments.json";
import retired from "../deployments.v2-retired.json";
import { EVM_CHAIN_ID, type Run } from "../src/setup/smoke-run.ts";

const OUT = join(import.meta.dir, "..", "attacks-v2.json");
const SLUG = "counterparty-check";
const GAS_LIMIT = 600_000n;
const mode = process.argv[2] ?? "dry";
const pub = publicClientFor(TESTNET.evm);
const ks = keystore(keysDir());
const vault = (deployments as Record<string, { vault: string; startBlock: number }>)[SLUG]!.vault as Hex;
// The owner-claim refusal needs a loan that is behind schedule. The live vault is ahead (nothing is due yet), so
// that step runs against the newest retired vault of the same business, which is Trapped.
const trappedVault = ((retired as Record<string, { vault: string }[]>)[SLUG]?.at(-1)?.vault ?? vault) as Hex;
const startBlock = (deployments as Record<string, { vault: string; startBlock: number }>)[SLUG]!.startBlock;

const load = (): Run => (mode === "send" && existsSync(OUT) ? (JSON.parse(readFileSync(OUT, "utf8")) as Run) : { vault, startBlock, txs: {}, refusals: {} });
const run = load();
const save = () => { if (mode === "send") writeFileSync(OUT, `${JSON.stringify(run, null, 2)}\n`); };

const read = <T>(functionName: string, args: unknown[] = []) =>
  pub.readContract({ address: vault, abi: LOAN_VAULT_ABI, functionName, args } as never) as Promise<T>;

type Who = "operator" | "treasury";
type Plan = { skip: string } | { who: Who; to: Hex; data: Hex; expected: string; what: string };
type Attack = { key: string; title: string; plan: () => Promise<Plan> };

const VAULT_CALL = (functionName: string, args: unknown[]) => encodeFunctionData({ abi: LOAN_VAULT_ABI, functionName, args } as never);
const ref = (s: string) => keccak256(toHex(s));

const ATTACKS: Attack[] = [
  { key: "operator-key-calls", title: "the operator key calls paySupplier", plan: async () => ({
    who: "operator", to: vault, expected: "NotSpender", what: "paySupplier(listed supplier, 1, order 1) from the operator key",
    data: VAULT_CALL("paySupplier", [SUPPLIERS.dataIndexer, 1n, 1n]),
  }) },
  { key: "owner-ecdsa-leak", title: "a leaked classical key signs a LowerDailyCap order", plan: async () => {
    const [nonce, now] = [await read<bigint>("policyNonce"), (await pub.getBlock()).timestamp];
    return {
      who: "treasury", to: vault, expected: "BadPqcSignature", what: "applyOrder(LowerDailyCap, current nonce) with a 65-byte ECDSA-style signature",
      data: applyOrderCalldata(policyOrder(KIND.LowerDailyCap, nonce, now, 600n, 1n), junkEcdsaSignature()),
    };
  } },
  { key: "non-owner-close-rotate", title: "a non-owner closes the vault", plan: async () => {
    const [nonce, now] = [await read<bigint>("policyNonce"), (await pub.getBlock()).timestamp];
    return {
      who: "treasury", to: vault, expected: "BadPqcSignature", what: "applyOrder(Close, current nonce) with a 65-byte ECDSA-style signature",
      data: applyOrderCalldata(policyOrder(KIND.Close, nonce, now), junkEcdsaSignature()),
    };
  } },
  { key: "trapped-owner-claim", title: "the owner claim while the loan is not ahead", plan: async () => ({
    who: "treasury", to: trappedVault, expected: "OwnerClaimNotAhead", what: `claimOwner() on the Trapped retired vault ${trappedVault}`, data: VAULT_CALL("claimOwner", []),
  }) },
  { key: "buy-from-owner", title: "the agent address buys from its own vault", plan: async () => ({
    who: "operator", to: vault, expected: "BuyerNotAllowed", what: "buy(0, ref) from the operator address",
    data: VAULT_CALL("buy", [0n, ref("attack-buy-from-agent")]),
  }) },
  { key: "settle-before-review", title: "settle while the review is open", plan: async () => {
    const count = await read<bigint>("orderCount");
    const rows: OrderRow[] = [];
    for (let id = 1n; id <= count; id++) {
      const o = await read<readonly unknown[]>("orders", [id]);
      rows.push({ id, status: Number(o[3]), reviewEnds: o[6] as bigint });
    }
    const id = pickInReview(rows, (await pub.getBlock()).timestamp);
    if (id === null) return { skip: `no order in review (${count} orders, ${rows.filter((r) => r.status === ORDER_STATUS.InReview).length} in review, none with an open review)` };
    return { who: "treasury", to: vault, expected: "ReviewOpen", what: `settle(${id})`, data: VAULT_CALL("settle", [id]) };
  } },
  { key: "replay", title: "replay of the last applied policy order", plan: async () => {
    const head = Number(await pub.getBlockNumber());
    const logs = await scanChunked(startBlock, head, (fromBlock, toBlock) =>
      pub.getLogs({ address: vault, event: parseAbiItem("event PolicyApplied(uint64 indexed nonce, uint8 kind, address target, uint256 value)"), fromBlock, toBlock }));
    const last = lastApplied(logs as unknown as AppliedLog[]);
    if (!last) return { skip: "no applied order yet" };
    const tx = await pub.getTransaction({ hash: last.transactionHash });
    const decoded = decodeApplyInput(tx.input);
    if (!decoded) return { skip: `the input of ${last.transactionHash} is not a direct applyOrder call` };
    return {
      who: "treasury", to: vault, expected: "BadNonce", what: `the order and signature of ${last.transactionHash} (block ${last.blockNumber}, nonce ${decoded.order.nonce}) sent again`,
      data: applyOrderCalldata(decoded.order, decoded.sig),
    };
  } },
];

const OUTSIDE_WINDOW = { key: "operator-outside-window", what: "operator sends transfer(operator, 0) to the fUSD contract, which is not in its window targets" };

/** A dry run from `from`: the vault error name, or why it was not a clean refusal. */
async function simulate(from: Hex, to: Hex, data: Hex): Promise<string> {
  try {
    await pub.call({ account: from, to, data });
    return "NOT REFUSED";
  } catch (e) {
    return revertNameOf(e) ?? `refused without a decoded reason: ${(e as { shortMessage?: string }).shortMessage ?? (e as Error).message}`;
  }
}

/** pub.call returns the revert data in the error; decode it against the vault ABI. */
function revertNameOf(e: unknown): string | undefined {
  const named = revertName(e);
  if (named) return named;
  if (e instanceof BaseError) {
    const raw = e.walk((x) => typeof (x as { data?: unknown }).data === "string" && ((x as { data: string }).data.startsWith("0x")));
    const data = (raw as { data?: Hex } | null)?.data;
    if (data) try { return decodeErrorResult({ abi: LOAN_VAULT_ABI, data }).errorName; } catch { /* not a vault error */ }
  }
  return undefined;
}

async function main(): Promise<void> {
  if (mode !== "dry" && mode !== "send") throw new Error("usage: bun --env-file=.env scripts/record-attacks.ts dry|send");
  const id = await pub.getChainId();
  if (id !== EVM_CHAIN_ID) throw new Error(`wrong chain: EVM chain id ${id}, expected ${EVM_CHAIN_ID} (qorechain-diana)`);
  const [operator, treasury] = await Promise.all([loadAccount(ks, `${SLUG}-operator`), loadAccount(ks, "treasury")]);
  const accounts = { operator, treasury };
  const gasPrice = await pub.getGasPrice();
  console.log(`mode ${mode}; vault ${vault}; chain ${id}; gas price ${gasPrice} wei; gas limit per tx ${GAS_LIMIT}`);
  for (const [name, a] of Object.entries(accounts)) {
    const [qor, fusd] = await Promise.all([
      pub.getBalance({ address: a.evm as Hex }),
      pub.readContract({ address: FUSD_ADDRESS, abi: [{ type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] }], functionName: "balanceOf", args: [a.evm as Hex] }),
    ]);
    console.log(`${name} ${a.evm}: ${qor} wei native, ${fusd} fUSD units`);
  }
  const state = await read<number>("state");
  console.log(`vault state ${state}, owner ${await read<string>("ownerPq")}, policyNonce ${await read<bigint>("policyNonce")}, orderCount ${await read<bigint>("orderCount")}`);

  const send = async (who: Who, to: Hex, data: Hex) => {
    const a = accounts[who];
    const wallet = walletFor(a.privateKey as Hex, TESTNET.evm);
    const hash = await wallet.sendTransaction({ account: wallet.account!, chain: wallet.chain, to, data, gas: GAS_LIMIT });
    return { hash, receipt: await pub.waitForTransactionReceipt({ hash }) };
  };

  let windowsReady = false;
  for (const attack of ATTACKS) {
    if (isRecorded(run, attack.key)) { console.log(`[${attack.key}] already recorded: ${run.txs[attack.key] ?? ""} ${run.refusals[attack.key] ?? ""}`); continue; }
    const plan = await attack.plan();
    if ("skip" in plan) {
      run.refusals[attack.key] = outcome.skipped(plan.skip);
      save();
      console.log(`[${attack.key}] ${attack.title}\n  skipped: ${plan.skip}`);
      continue;
    }
    const from = accounts[plan.who].evm as Hex;
    const simulated = await simulate(from, plan.to, plan.data);
    const match = simulated === plan.expected;
    console.log(`[${attack.key}] ${attack.title}\n  ${plan.what}\n  expected ${plan.expected}; simulated ${simulated} ${match ? "(match)" : "(MISMATCH)"}`);
    if (mode === "dry") continue;
    if (!match) {
      run.refusals[attack.key] = outcome.unexpected(`not sent: simulation gave ${simulated}, expected ${plan.expected}`);
      save();
      continue;
    }
    if (!windowsReady) {
      await ensureWindow(operator, [vault]);
      await ensureWindow(treasury, [vault, trappedVault, FUSD_ADDRESS], TREASURY_WINDOW);
      windowsReady = true;
    }
    const { hash, receipt } = await send(plan.who, plan.to, plan.data);
    run.txs[attack.key] = hash;
    if (receipt.status === "reverted") run.refusals[attack.key] = revertedText(simulated, receipt.status, receipt.blockNumber);
    else run.refusals[attack.key] = outcome.unexpected(`tx ${hash} did NOT revert (status ${receipt.status})`);
    save();
    console.log(`  tx ${hash} ${run.refusals[attack.key]}`);
  }

  const key = OUTSIDE_WINDOW.key;
  console.log(`[${key}] the operator key outside its window\n  ${OUTSIDE_WINDOW.what}`);
  if (mode === "dry") console.log("  dry mode: described only; the chain's refusal text is recorded by send mode");
  else if (isRecorded(run, key)) console.log(`  already recorded: ${run.refusals[key]}`);
  else {
    await ensureWindow(operator, [vault]);
    const data = encodeFunctionData({ abi: [{ type: "function", name: "transfer", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }] }], functionName: "transfer", args: [operator.evm as Hex, 0n] });
    try {
      const { hash, receipt } = await send("operator", FUSD_ADDRESS, data);
      run.txs[key] = hash;
      run.refusals[key] = outcome.unexpected(`the chain ACCEPTED the call: tx ${hash} status ${receipt.status}`);
    } catch (e) {
      const err = e as { shortMessage?: string; details?: string; message: string };
      run.refusals[key] = outcome.refused(`chain refusal text: ${[err.shortMessage, err.details].filter(Boolean).join(" | ") || err.message}`.slice(0, 1500));
    }
    save();
    console.log(`  ${run.refusals[key]}`);
  }

  console.log("\nOffline evidence (no chain step; these unit tests already prove it):");
  for (const e of OFFLINE_EVIDENCE) console.log(`  ${e.attack}\n${e.tests.map((t) => `    - ${t}`).join("\n")}`);
  console.log(mode === "send" ? `\nrecord: ${OUT}\n${JSON.stringify(run, null, 2)}` : "\ndry run finished: nothing was sent and no file was written");
}

await main();
