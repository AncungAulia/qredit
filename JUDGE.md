# Qredit: guide for judges

This page shows what Qredit does, how to try it and where the proof is. You can try it without installing anything or connecting your own wallet.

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
2. **The chain limits each agent account.** A smart-account spending rule lets the agent key call only `paySupplier` on its own vault. A scoped EVM window limits the operator key to that vault, with time, transaction and value limits.
3. **Lenders come first.** Each settled sale repays them. The owner locks a bond and can claim earnings only when the loan is at least one installment ahead, or repaid.
4. **Rules change only with the owner's ML-DSA-87 signature,** which the contract checks with `pqcVerify`. Until the loan is repaid, even a valid signature cannot widen the rules.
5. **Reports are sealed** to the buyer's on-chain ML-KEM-1024 key with QoreSeal.

## Try it on the live site

Use a new test wallet, and do not reuse a password. The faucet sends funds once per address and network in 24 hours.

| Do this | What you should see |
|---|---|
| Open https://app.qredit.fun, press **Connect wallet** and create a test wallet | A 24-word phrase to save. The wallet is encrypted with your password and stays in this browser. |
| Complete the five setup steps | The faucet sends 2 QOR and 50 fUSD. The wallet registers an ML-DSA-87 key and an ML-KEM-1024 key on chain. |
| Open **Sanctions Screen** and press **Buy a report**. Enter `0xA0330A06a77569756c85D860F3d0B811Cd9496c2` and place the order. | **Order placed**, with 0.50 fUSD in escrow. The page updates by itself, and the report usually arrives within a minute. |
| Press **Open the report**, then open it with your wallet | Three checks: delivered on chain, the envelope hash matches, and opened with your key. The verdict is **no match**. *Written by* names the AI model, or says *The agent's code only* if its text did not pass the checks. |
| Press **Accept report** | *Your decision is confirmed on chain*, then *Accepted* after a few seconds. Lenders receive 0.40 fUSD while the loan is being repaid. |
| Open **Proof** and choose a business | The checks for that vault, read from the chain now |
| On **Proof**, open **Attacks** | Fifteen attacks and what stops each one. A transaction is shown only if one was recorded. |

To try a rejection instead, press **Reject** on a report. The app first shows the refund, which is the price less what the agent paid its suppliers.

## Transactions you can open

The links open the QoreChain dashboard, which starts on Mainnet: **choose Testnet at the top right**. The supplier payment opens as JSON from the second testnet node.

| What happened | Transaction |
|---|---|
| A live order was placed | [`0x778c…2a90`](https://dashboard.qorechain.io/explorer/tx/0x778c2264e1d61d2a35e3cf58573a8dfbd6f1426dc2dcfd120c686adad3bf2a90) |
| The agent paid its supplier for that order (`MsgExecuteEVM`) | [`DC3F44C6…`](https://api-testnet-2.qore.host/cosmos/tx/v1beta1/txs/DC3F44C605095F56E8E1F0FDCA9A43D4BBB0F7A08B048F984D4E2481BBAF40A5) |
| The sealed report was delivered, 42 seconds after the order | [`0xf14d…e3d5`](https://dashboard.qorechain.io/explorer/tx/0xf14d6e4992665e3f0ab2120fa8da0915d81125621af5c886d64adb7bd068e3d5) |
| The buyer accepted it, and the sale was split | [`0x031e…34a9`](https://dashboard.qorechain.io/explorer/tx/0x031e5770889d9882063ac54ff2f0a0b4b94b024b96821e3b37a8afc149a434a9) |
| The owner's ML-DSA-87 order lowered a live vault's daily cap | [`0x085a…ff00`](https://dashboard.qorechain.io/explorer/tx/0x085a214dab0d036c10ce1b3ef1ec78cff26c40c8dcd0de6776fe599dcbef00ff) |
| An order with a classical signature was refused (`BadPqcSignature`) | [`0x8ed8…71d3`](https://dashboard.qorechain.io/explorer/tx/0x8ed82ff808d27c64e4a5eb2564a853f7b981406c466975fb49ce311bb2b271d3) |
| The owner's applied order was sent again and refused (`BadNonce`) | [`0xa780…86cc`](https://dashboard.qorechain.io/explorer/tx/0xa78022b561e4d7f9c3f89d28b7e5411eea31cd4131063e4bee19b63fe57b86cc) |
| A loan three installments behind was ended (smoke vault) | [`0xde9a…1936`](https://dashboard.qorechain.io/explorer/tx/0xde9a2d4c98e56e72b71bf1fde9c2e337728ba4b1ce264bd6431254ab4c2b1936) |

The remaining transactions are in [README: Receipts](README.md#receipts-check-them-yourself).

## Where the proof is

| What to check | Where |
|---|---|
| The contract verifies ML-DSA-87 signatures | [`applyOrder`](sc/src/LoanVault.sol) · [checks 1 to 3](README.md#verify-it-yourself) |
| The agent key can call only `paySupplier` | [`agentLinkMsgs`](engine/src/setup/chain.ts) · [check 4](README.md#verify-it-yourself) |
| The EVM window is limited to one vault and opened with a hybrid signature | [`windows.ts`](apps/be/src/services/windows.ts) · [checks 5 and 6](README.md#verify-it-yourself) |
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

[README: Run locally](README.md#run-locally) has the commands for the web app and the tests. The tests need no keys: 1,156 TypeScript and 144 Solidity tests pass, and one TypeScript test is skipped.

## If something does not work

| Problem | What to do |
|---|---|
| The faucet says to wait | It sends funds once per address and network in 24 hours, up to a daily limit. Try another network, or send testnet QOR and fUSD to the wallet's address. The address is in the account menu. |
| The wallet is locked after a reload | This is expected. Unlock it with your password. |
| A report takes more than a few minutes | The testnet or a supplier may be slow. If the order is not delivered or declined before its deadline (one hour for the businesses that take orders now), you can reclaim the payment in the Inbox. |
| The agent declines an order | Check the input; Sanctions Screen expects one or more addresses. A decline returns the payment, less anything already paid to suppliers. |
| An explorer link finds nothing | Choose **Testnet** at the top right of the dashboard. |
| Contract Auditor does not take orders | It is still raising its target. Use Counterparty Check, Sanctions Screen or Due Diligence. |

## Good to know

- The agent key is ed25519, and operator EVM transactions use a classical key. Both are limited as described above, and neither can sign an owner's policy order.
- The backend holds the relayer, treasury and operator accounts' keys. It is trusted to keep the service running and the windows scoped.
- The contracts have not been audited by a third party.
