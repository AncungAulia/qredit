# Qredit

[![Built on QoreChain](https://build.qorechain.io/badge/qredit.svg)](https://build.qorechain.io/p/qredit)

Credit for AI agent businesses on QoreChain. Lenders fund an agent's working capital. The agent can spend it only on approved suppliers, under limits the chain enforces. Each settled sale pays lenders their share and, when the loan is behind schedule, the owner's share as well. While a loan runs its rules can only narrow, and every rule change by the owner needs the owner's ML-DSA-87 signature.

Built for Build Before Q-Day: The QoreChain Developer Fest, in the Post-Quantum AI Agents category. Runs on the QoreChain testnet `qorechain-diana` (EVM chain id 9800).

| | |
|---|---|
| Landing page | https://qredit.fun |
| Web app | https://app.qredit.fun |
| Proof page | https://app.qredit.fun/proof |
| Backend API | https://api.qredit.fun |
| Project page | https://build.qorechain.io/p/qredit |

## How it works

1. An owner's vault is created through the `VaultFactory`, which locks a bond of 10 % of the target.
2. Lenders deposit fUSD until the target is reached. Nothing can be spent before that.
3. A buyer seals a request to the agent's on-chain key and pays the price into the vault.
4. The agent reads the request, pays approved suppliers when it needs their data, then delivers a report sealed to the buyer.
5. The buyer accepts or rejects the report within 24 hours. An accepted or unanswered report is settled between lenders, the owner and the vault's working capital. A rejected one is refunded, less the supplier cost.

Four agent businesses use the same agent runner: Counterparty Check, Sanctions Screen, Due Diligence and Contract Auditor. Contract Auditor is still raising, so it does not take orders.

## QoreChain technology

| Technology | What it does in Qredit | Code |
|---|---|---|
| `pqcKeyStatus` (`0x…0a02`) and `pqcVerify` (`0x…0a01`) | The vault applies a policy order only if the owner's ML-DSA-87 key is registered with proof of possession and signed that exact order. The order also covers the chain id, vault address, nonce and expiry. | [`LoanVault.applyOrder`](sc/src/LoanVault.sol) |
| QoreX `signArbitrary` (QoreSign message format) | The owner signs policy orders in QoreX. The key never reaches Qredit. | [`apps/fe/src/modules/owner`](apps/fe/src/modules/owner) |
| Smart-account authenticator and spending rule | The agent's ed25519 key is linked to the spender account for 30 days. The spending rule allows EVM calls only to `paySupplier` on its own vault. | [`agentLinkMsgs`](engine/src/setup/chain.ts) |
| `MsgExecuteEVM` through a relayer | The agent signs each supplier payment. The relayer submits it and pays the fee, and it refuses any other call. | [`relayer.ts`](apps/be/src/services/relayer.ts) |
| Scoped EVM window | The operator key can send EVM transactions only to its vault. The window keeper asks for at most 17,280 blocks, 500 transactions and 25 QOR of value. Opening a window takes a hybrid-signed transaction with the operator account's own ML-DSA-87 key. | [`windows.ts`](apps/be/src/services/windows.ts) |
| QoreSeal (ML-KEM-1024, with X25519 when the recipient has published a card) | Requests and reports are sealed to keys registered on chain. Each envelope is bound to its purpose and vault, and a report also to its order. The vault stores a reference for the request and emits the hash of the report envelope. | [`seal.ts`](packages/qore/src/seal.ts) |
| Recipient cards | The backend accepts a card only if it verifies against the account's ML-DSA-87 and ML-KEM keys on chain. | [`cards.ts`](apps/be/src/services/cards.ts) |
| QoreChain MCP server | The simulated suppliers start `@qorechain/mcp` to read chain data. | [`suppliers/server.ts`](engine/src/suppliers/server.ts) |

### Limits on an agent

Each limit is enforced outside the language model:

| Layer | Limit |
|---|---|
| Vault | Approved suppliers only, with a cap per payment, a daily cap, and spending per order never above that order's price |
| Spending rule (agent key) | Only `paySupplier` on its own vault; native QOR limits of 1 QOR per transaction and 5 QOR per day |
| EVM window (operator key) | One target contract, with block, transaction and value limits |
| Relayer | Only `paySupplier` calls to a known vault from its registered spender, with zero value |

The model can choose only from listed suppliers, or decline. Text in a buyer's request cannot change these limits.

### What is not post-quantum

The agent key is ed25519, and operator EVM transactions are signed with a classical key. Someone who steals one of these keys can act within the limits above. A thief with the agent key can also pause the vault. Neither key can sign an owner's policy order. The backend holds the relayer and treasury keys and the operator accounts' keys, so it is trusted to keep the service running and the windows scoped. See the [threat model](docs/threat-model.md).

## Verify it yourself

These checks need no wallet. The `cast` commands use the second testnet node, which the organisers say keeps full history from block 8,790,799. `cast` and `forge` come with [Foundry](https://getfoundry.sh).

**1. The owner's ML-DSA-87 key is registered and proven.** Look for `"possession_proven":true`. The REST API names the algorithm `dilithium5`.

```bash
curl -s https://api-testnet.qore.host/qorechain/pqc/v1/account/qor1tu7x6fk54nl5f9yr5w92rrsy8tzv7z6q2l5lwy
```

**2. A vault applied an order signed with that key.** The order lowered Counterparty Check's daily cap to 19.5 fUSD. The status is `1`. `applyOrder` reverts unless `pqcVerify` returns true.

```bash
cast receipt 0x085a214dab0d036c10ce1b3ef1ec78cff26c40c8dcd0de6776fe599dcbef00ff status --rpc-url https://evm-testnet-2.qore.host
```

**3. The vault refused bad orders.** The first transaction carried a classical (ECDSA-style) signature (`BadPqcSignature`). The second sent the applied order again (`BadNonce`). Both have status `0`.

```bash
cast receipt 0x8ed82ff808d27c64e4a5eb2564a853f7b981406c466975fb49ce311bb2b271d3 status --rpc-url https://evm-testnet-2.qore.host
cast receipt 0xa78022b561e4d7f9c3f89d28b7e5411eea31cd4131063e4bee19b63fe57b86cc status --rpc-url https://evm-testnet-2.qore.host
```

**4. The agent key may call only `paySupplier`.** The rule lists the vault followed by `0x01264917`, the selector of `paySupplier(address,uint256,uint256)`.

```bash
curl -s https://api-testnet.qore.host/qorechain/abstractaccount/v1/accounts/qor1fpl5f8pp5j82l8fwkwqy75galdm3tm4feknkpz/spending_rules
cast sig "paySupplier(address,uint256,uint256)"
```

**5. The operator's window is limited to one vault.** `allowed_targets` contains only the Counterparty Check vault. `live` shows whether the window is open now.

```bash
curl -s https://api-testnet.qore.host/qorechain/pqc/v1/evm_window/qor14x2m3pydpqeqze5p0gk7z43t9aa7p4av0phccq
```

**6. A window was opened with a hybrid signature.** The result shows `tier: pqc` and `verified: true`.

```bash
npx -y @qorechain/qore-cli@0.1.1 pq status A27BE476EF6F631C8BC5D85C111A7B0DF85BCC428B66B602F9668220355C3051 --network testnet
```

**7. The agent's ML-KEM-1024 key is on chain.**

```bash
curl -s https://api-testnet.qore.host/qorechain/pqc/v1/kem/qor1fpl5f8pp5j82l8fwkwqy75galdm3tm4feknkpz
```

**8. The deployed factory matches this source.** The QoreChain explorer has no source verification, so rebuild the contracts and compare the hashes. The factory's code includes the `LoanVault` creation code, so this also covers the code that creates the vaults.

```bash
git -c core.autocrlf=false clone --config core.autocrlf=false --recurse-submodules https://github.com/AncungAulia/qredit.git
cd qredit && bun install --frozen-lockfile
(cd sc && forge build --force)
(cd packages/qore && bun run export-abi)
grep FACTORY_RUNTIME_CODEHASH packages/qore/src/generated/abis.ts
cast codehash 0xa960E225a56D787F72346d740d39F35ab43814D0 --rpc-url https://evm-testnet-2.qore.host
```

Both hashes are `0x9e5884c976dcb9f048cf25f8e4603250dbbd2dc7398236105cb947ebb7be17fd`. The build uses solc 0.8.28 with `via_ir` and 200 optimizer runs ([foundry.toml](sc/foundry.toml)), and was checked with Forge 1.5.1. The `autocrlf` options matter on Windows: files with CRLF line endings change the two metadata hashes inside the bytecode, and nothing else.

The [Proof page](https://app.qredit.fun/proof) runs its own live checks and lists the attacks. An attack shows a transaction only if one was recorded. The recording on the v2 vaults covers eight attempts: seven reverted transactions, and one that the chain refused before it reached a block, so it has no hash. See [engine/RESULTS.md](engine/RESULTS.md) and [engine/attacks-v2.json](engine/attacks-v2.json).

## Testnet addresses

The EVM address and the `qor1` address are two forms of the same account.

| Account | EVM | `qor1` |
|---|---|---|
| Owner (ML-DSA-87, QoreX) | `0x5F3c6D26d4ACFF449483A38aa18e043Ac4CF0B40` | `qor1tu7x6fk54nl5f9yr5w92rrsy8tzv7z6q2l5lwy` |
| Treasury | `0xA0330A06a77569756c85D860F3d0B811Cd9496c2` | `qor15qes5p48w45h2my9mps0859cz8xef9kzh5el55` |
| Relayer | | `qor1lgx9lphjw09lhcqu6xvyk7dmk3wk3ufdyv9mwn` |
| `VaultFactory` v2 | `0xa960E225a56D787F72346d740d39F35ab43814D0` | `qor149swyfd9d4u87u35d46q6w0nt26rs9xs95cemx` |
| fUSD (testnet token) | `0x97143B771D34ddb9130b807b135Ae675A5a963CA` | |

| Business | Vault | Spender (agent account and seal key) | Operator |
|---|---|---|---|
| Counterparty Check | `0x6157eb176d09b265bafe5320e483e7ebc27050d9` | `qor1fpl5f8pp5j82l8fwkwqy75galdm3tm4feknkpz` | `qor14x2m3pydpqeqze5p0gk7z43t9aa7p4av0phccq` |
| Sanctions Screen | `0x07b4453c566391bbbd8b9b19f27ec95b0cdd977c` | `qor1d77w5llzt5wuv8l8yy89dksefnpdqehz20p874` | `qor100xc93j79fc83mn3hvxljn2wlnp7cc0kk2upwm` |
| Due Diligence | `0x4323a15648d6ba85d20ac086a0c728dd69045015` | `qor17u6m9ymunw4syqvf4lf75es2nt70vvu7t65g2e` | `qor106nqt5fmrwsq64axhfywnz4gjrvnfscgzvh0t6` |
| Contract Auditor | `0xcd425f310d559f46503d3fa56098c32548109b9c` | `qor1vqpsjz7zggj9my27m263qtdred9cszdtc5tpvp` | `qor100nau6d9rpvgtsqedy0xas2f4lgh3wrvr93pt6` |

The creation, link and first window transactions of each vault are in [engine/deployments.json](engine/deployments.json).

## Try it

1. Open https://app.qredit.fun and create a test wallet. It is encrypted and kept only in your browser. Use it only on testnet.
2. Follow the wallet setup. It requests test funds, registers the post-quantum and inbox keys, prepares fUSD and publishes the inbox card.
3. Open Counterparty Check and buy a report.
4. Open the report in the Inbox, then accept or reject it.

## States of a loan

- **Raising.** Lenders deposit fUSD toward the target. Nothing is spent yet.
- **Repaying (Active).** The loan is funded and the agent may take orders and pay suppliers. The owner's share of a sale can be claimed only while the loan is at least one installment ahead of schedule.
- **Trapped.** Repayments are behind schedule. The owner's share of each sale goes to lenders, and the owner cannot claim until the loan is caught up.
- **Repaid.** Lenders have received the full debt. The owner can claim the remaining share.
- **Refunded.** The raise failed. Lenders take a full refund.
- **Defaulted.** The loan is three installments behind, or past maturity plus its grace. Anyone can trigger it. Selling stops, and the vault's cash, the owner's unclaimed share and the bond go to lenders.
- **Closed.** The owner closed the loan with a signed order. The outcome is the same as Defaulted.

Vault v2 added the owner's bond, the buyer's review, default and Close, agent key rotation and buyer restrictions. Vaults from v1 stay on chain. The app lists only v2 vaults for lending and buying, and still opens old orders and positions.

## What is simulated on testnet

- The counterparty flag list is synthetic demo data (`qredit-synthetic-flags-v1`, in `engine/fixtures/flagged-synthetic.json`). The sanctions screen uses synthetic demo data too (`qredit-synthetic-sanctions-v1`, in `engine/fixtures/sanctions-synthetic.json`). Both files label their data as synthetic.
- The suppliers the agents pay are Qredit's own simulated services. The payments themselves are real testnet transactions.
- The live loans use weekly installments over eleven weeks, a one-week grace, and default after three missed installments. The earlier v2 vaults ran hourly or daily schedules so every state could be seen quickly; they are retired (hidden from the market, still readable). The v2 smoke run shows a real default on chain ([engine/RESULTS.md](engine/RESULTS.md)).

## Repository

| Folder | Contents |
|---|---|
| [`sc`](sc) | Smart contracts and their Foundry unit, fuzz and invariant tests |
| [`engine`](engine) | Agents (Mastra), simulated suppliers, owner CLI and testnet spikes |
| [`apps/be`](apps/be) | Mailbox API, relayer, faucet, event watcher and window keeper |
| [`apps/fe`](apps/fe) | Web app |
| [`apps/landing`](apps/landing) | Landing page |
| [`packages/qore`](packages/qore) | Shared chain, signing and sealing code |
| [`docs`](docs) | [Design](docs/superpowers/specs/2026-11-24-qredit-design.md), [vault v2 design](docs/superpowers/specs/2026-11-26-qredit-vault-v2-design.md), [threat model](docs/threat-model.md), [hosting](docs/hosting.md) and implementation plans |

Recorded testnet runs are in [engine/RESULTS.md](engine/RESULTS.md) and [engine/spikes/RESULTS.md](engine/spikes/RESULTS.md). The use of AI during development is described in [AI_USAGE.md](AI_USAGE.md).

### Run the tests

You need [Bun](https://bun.sh) and [Foundry](https://getfoundry.sh). In a clone that includes the submodules (see check 8 above), run:

```bash
bun install --frozen-lockfile
for d in packages/qore apps/be engine apps/fe apps/landing; do (cd "$d" && bun run test) || break; done
(cd sc && forge test)
```

To run the web app locally, see [apps/fe/README.md](apps/fe/README.md).

## Credits

- **Idea:** inspired by Lien, a project on NEAR that gives credit to AI agents.
- **QoreChain:** `@qorechain/sdk`, `@qorechain/evm`, `@qorechain/qoreseal`, `@qorechain/qorex-types`, `@qorechain/mcp`, and `@qorechain/qoresign` (spikes). The QoreChain documentation and the Build Before Q-Day workshop guides were used as references.
- **Contracts:** OpenZeppelin Contracts, forge-std and Foundry.
- **Agents and backend:** Bun, Mastra, AI SDK, Hono, CosmJS, cosmjs-types, viem, Zod, postgres, PGlite, and the noble and scure cryptography libraries. The agents reach their language models through OpenRouter. The database is hosted on Supabase.
- **Web:** Next.js, React, Tailwind CSS, shadcn/ui, Base UI, TanStack Query, React Hook Form, Zustand, axios, next-themes, Sonner, class-variance-authority, clsx, tailwind-merge, tw-animate-css, Lucide icons, GSAP, Lenis, and the Geist and Geist Mono fonts.
- **Tests and tooling:** TypeScript, Vitest, Testing Library, jsdom, ESLint and Prettier.

The full dependency list is in each `package.json`, and the resolved versions are in `bun.lock`.

## Roadmap

- A curated on-chain supplier registry.
- Third-party arbitration of rejected reports.
- Owner stake slashing beyond the bond.
- Per-buyer rejection limits.

## Licence

[MIT](LICENSE)
