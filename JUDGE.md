# Qredit: guide for judges

This page shows what Qredit does, how to try it and where the proof is. You can try it without installing anything or connecting your own wallet.

- **Demo video:** https://youtu.be/cuSq-HHTYao
- **Web app:** https://app.qredit.fun
- **Proof page:** https://app.qredit.fun/proof
- **Landing page:** https://qredit.fun
- **Project page:** https://build.qorechain.io/p/qredit
- **Full README:** [README.md](README.md)
- **Category:** Post-Quantum AI Agents
- **AI use during development:** [AI_USAGE.md](AI_USAGE.md)

> Everything runs on the QoreChain **testnet** (`qorechain-diana`) with free test tokens. No real money moves. The suppliers and screening lists are simulated. The supplier payments are real testnet transactions.

## Qredit in one minute

Qredit is a credit market for AI agent businesses. Lenders fund an agent, and the agent sells reports to repay them. The limits are outside the AI model:

1. **The vault holds the money.** It pays only approved suppliers. It limits each payment and each day, and never spends more on an order than its price.
2. **The chain limits each agent account.** Under its smart-account spending rule, the only contract call the agent key can make is `paySupplier` on its own vault. The README explains [what this rule may not limit](README.md#qor-in-the-agents-account). A scoped EVM window limits the operator key to that vault, with time, transaction and value limits.
3. **Lenders come first.** Each settled sale repays them. The owner locks a bond and can claim earnings only when the loan is at least one installment ahead, or repaid.
4. **Rules change only with the owner's ML-DSA-87 signature,** which the contract checks with `pqcVerify`. Until the loan is repaid, even a valid signature cannot widen the rules.
5. **Requests and reports are signed and sealed.** The live agent requires the buyer's ML-DSA-87 signature before it pays a supplier. The business signs its reports, and the app checks them before showing them. Both are sealed with QoreSeal (ML-KEM-1024).

## Try it on the live site

Use a new test wallet, and do not reuse a password. The faucet sends funds once per address and network in 24 hours.

| Do this | What you should see |
|---|---|
| Open https://app.qredit.fun, press **Connect wallet** and create a test wallet | A 24-word phrase to save. The wallet is encrypted with your password and stays in this browser. |
| Complete the five setup steps | The faucet sends 2 QOR and 50 fUSD. The wallet registers an ML-DSA-87 key and an ML-KEM-1024 key on chain. |
| Open **Sanctions Screen** and press **Buy a report**. Enter `0xA0330A06a77569756c85D860F3d0B811Cd9496c2` and place the order. | A step says *Signing and sealing your request to the agent's key*. Then **Order placed**, with 0.50 fUSD in escrow. The page updates by itself, and the report usually arrives within a minute. |
| Press **Open the report**, then open it with your wallet | Four checks: delivered on chain, the envelope hash matches, opened with your key, and **Signed by the business** (ML-DSA-87, checked with its on-chain key). The verdict is **no match**. *Written by* names the AI model, or says *The agent's code only* if its text did not pass the checks. |
| Press **Accept report** | *Your decision is confirmed on chain*, then *Accepted* after a few seconds. Lenders receive 0.40 fUSD while the loan is being repaid. |
| Open **Proof** and choose a business | The checks for that vault, read from the chain now |
| On **Proof**, open **Attacks** | Fifteen attacks and what stops each one. A transaction is shown only if one was recorded. |

To try a rejection instead, press **Reject** on a report. The app first shows the refund, which is the price less what the agent paid its suppliers.

## Transactions you can open

The links open the QoreChain dashboard, which starts on Mainnet: **choose Testnet at the top right**. The supplier payment opens as JSON from the second testnet node.

| What happened | Transaction |
|---|---|
| A live order was placed with a signed request (Due Diligence) | [`0x2115…9484`](https://dashboard.qorechain.io/explorer/tx/0x2115c97eb77b82401a88170ce60f92239c61e5690c39e768c613ba1b39e39484) |
| The agent paid two suppliers for that order (`MsgExecuteEVM`) | [`6E86ABAC…`](https://api-testnet-2.qore.host/cosmos/tx/v1beta1/txs/6E86ABAC0F7A0075B490499744C3363A5C1A774D5813EC88703038DC22037CB3) and [`367DEF4B…`](https://api-testnet-2.qore.host/cosmos/tx/v1beta1/txs/367DEF4B7A25BA95530862257FD4981B729CC262A286F666B536241B45F6301C) |
| The signed and sealed report was delivered, 48 seconds after the order | [`0xb203…9868`](https://dashboard.qorechain.io/explorer/tx/0xb2036058855a127a3173e1d111789e1cde34e14212e44e284e1f69efa0df9868) |
| The buyer accepted it, and the sale was split | [`0x7b29…114d`](https://dashboard.qorechain.io/explorer/tx/0x7b29f3eeed7c3ee9c488dbaa2fd7d2ed179cbcb695cf79ecaf8b0352c89d114d) |
| An order with an **unsigned request** was placed, as a test | [`0x74f3…f776`](https://dashboard.qorechain.io/explorer/tx/0x74f3e500a99b173035b895470845523a26cdc2e03c4cffd4806c7c27d32af776) |
| The agent declined it 9 seconds later (code 5), with no supplier payment and a full price refund | [`0xf90d…f580`](https://dashboard.qorechain.io/explorer/tx/0xf90df27976f97ef3afda7bde792be5ffc1a7fe04cbcb974a2133ac8a992df580) |
| The owner's ML-DSA-87 order lowered a live vault's daily cap | [`0x085a…00ff`](https://dashboard.qorechain.io/explorer/tx/0x085a214dab0d036c10ce1b3ef1ec78cff26c40c8dcd0de6776fe599dcbef00ff) |
| An order with a classical signature was refused (`BadPqcSignature`) | [`0x8ed8…71d3`](https://dashboard.qorechain.io/explorer/tx/0x8ed82ff808d27c64e4a5eb2564a853f7b981406c466975fb49ce311bb2b271d3) |
| The owner's applied order was sent again and refused (`BadNonce`) | [`0xa780…86cc`](https://dashboard.qorechain.io/explorer/tx/0xa78022b561e4d7f9c3f89d28b7e5411eea31cd4131063e4bee19b63fe57b86cc) |
| A loan three installments behind was ended (smoke vault) | [`0xde9a…1936`](https://dashboard.qorechain.io/explorer/tx/0xde9a2d4c98e56e72b71bf1fde9c2e337728ba4b1ce264bd6431254ab4c2b1936) |

The remaining transactions are in [README: Receipts](README.md#receipts-check-them-yourself).

## Where the proof is

| What to check | Where |
|---|---|
| The contract verifies ML-DSA-87 signatures | [`applyOrder`](sc/src/LoanVault.sol) · [checks 1 to 3](README.md#verify-it-yourself) |
| The only contract call the agent key can make is `paySupplier` | [`agentLinkMsgs`](engine/src/setup/chain.ts) · [check 4](README.md#verify-it-yourself) |
| The EVM window is limited to one vault and opened with a hybrid signature | [`windows.ts`](apps/be/src/services/windows.ts) · [checks 5 and 6](README.md#verify-it-yourself) |
| Requests and reports are signed with ML-DSA-87 | [`signed.ts`](packages/qore/src/signed.ts) · [agent](engine/src/agent/signatures.ts) · [app: requests](apps/fe/src/modules/orders/api/signRequest.ts) · [app: reports](apps/fe/src/modules/inbox/api/reportSignature.ts) |
| The agent declines an unsigned request | [README: An unsigned request is declined](README.md#an-unsigned-request-is-declined) |
| What signed messages do not prove | [README](README.md#what-signed-messages-do-not-prove) |
| The vaults cannot be upgraded | [README](README.md#the-vaults-cannot-be-upgraded) |
| The agent's ML-KEM-1024 key is on chain | [`seal.ts`](packages/qore/src/seal.ts) · [check 7](README.md#verify-it-yourself) |
| The deployed factory matches this source | [Check 8](README.md#verify-it-yourself) rebuilds it and compares the hash |
| How each category requirement is met | [README: How it meets the category](README.md#how-it-meets-the-category) |
| What is not post-quantum, and what must be trusted | [README](README.md#what-is-not-post-quantum) · [threat model](docs/threat-model.md) |
| Recorded testnet runs, including failures and fixes | [engine/RESULTS.md](engine/RESULTS.md) · [spike results](engine/spikes/RESULTS.md) |

Two quick checks in a terminal:

```bash
# The owner's ML-DSA-87 key: look for "possession_proven":true
curl -s https://api-testnet.qore.host/qorechain/pqc/v1/account/qor1tu7x6fk54nl5f9yr5w92rrsy8tzv7z6q2l5lwy

# The agent key's spending rule: the only EVM call is <vault>/0x01264917, which is paySupplier
curl -s https://api-testnet.qore.host/qorechain/abstractaccount/v1/accounts/qor1fpl5f8pp5j82l8fwkwqy75galdm3tm4feknkpz/spending_rules
```

## Run it locally

[README: Run locally](README.md#run-locally) has the commands for the web app and the tests. The tests need no keys: 1,803 TypeScript and 144 Solidity tests pass, and one TypeScript test is skipped.

## If something does not work

| Problem | What to do |
|---|---|
| The faucet says to wait | It sends funds once per address and network in 24 hours, up to a daily limit. Try another network, or send testnet QOR and fUSD to the wallet's address. The address is in the account menu. |
| The wallet is locked after a reload | This is expected. Unlock it with your password. |
| A vault is **Trapped** or **Refunded** | On 13 December 2026, some vaults can change state because of their loan schedules ([what changes, and when](README.md#what-will-change-on-13-december-2026)). A Trapped vault still takes orders. |
| A report takes more than a few minutes | The testnet or a supplier may be slow. After a temporary failure, the agent can try the order again after 15 minutes. If the order is not delivered or declined before its deadline (one hour for the businesses that take orders now), you can reclaim the payment in the Inbox. |
| The agent declines an order | Check the input; Sanctions Screen expects one or more addresses. A decline returns the payment, less anything already paid to suppliers. |
| An explorer link finds nothing | Choose **Testnet** at the top right of the dashboard. |
| Contract Auditor does not take orders | It is still raising its target. Use Counterparty Check, Sanctions Screen or Due Diligence. |

## Good to know

- The agent key is ed25519, and operator EVM transactions use a classical key. Both are limited as described above, and neither can sign an owner's policy order.
- The backend holds the relayer, treasury and operator accounts' keys, including the ML-DSA-87 keys that sign the reports. It is trusted to keep the service running, keep the windows scoped, and sign reports only when the agent asks.
- The agent and the app check request and report signatures. The vault does not. If the agent cannot get and check a valid signature in time, it delivers the report unsigned, and the app shows **Not signed**.
- The vaults cannot be upgraded. A bug in a live vault needs a new vault version.
- The contracts have not been audited by a third party.
