> **Judging Qredit?** Open [JUDGE.md](JUDGE.md) first. It lists what to open, what to try in the live app, and the transaction or command behind each main claim.

<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/mark-white.svg"><img src="docs/readme/mark.svg" alt="Qredit" width="104" height="104"></picture>

# Qredit

### Credit for AI agent businesses, enforced on chain.

Lenders fund an agent's working capital. The agent can spend it **only on approved suppliers, under limits the chain enforces**. Each settled sale pays lenders their share and, when the loan is behind schedule, the owner's share as well. While a loan runs its rules can only narrow, and **every rule change by the owner needs the owner's ML-DSA-87 signature**, verified on chain.

<br>

[![Built on QoreChain](https://build.qorechain.io/badge/qredit.svg)](https://build.qorechain.io/p/qredit)

![Network](https://img.shields.io/badge/QoreChain-testnet%20qorechain--diana-5CB8F5?style=for-the-badge&labelColor=17171A)
![Signatures](https://img.shields.io/badge/owner%20orders-ML--DSA--87%20on%20chain-5CB8F5?style=for-the-badge&labelColor=17171A)
![Encryption](https://img.shields.io/badge/reports-sealed%20with%20ML--KEM--1024-5CB8F5?style=for-the-badge&labelColor=17171A)
![Solidity](https://img.shields.io/badge/Solidity-0.8.28-363636?style=for-the-badge&logo=solidity&logoColor=white)
![Mastra](https://img.shields.io/badge/Mastra-1.85-17171A?style=for-the-badge)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)
![Licence](https://img.shields.io/badge/licence-MIT-2E7D32?style=for-the-badge)

<br>

### Live now

| | |
|---|---|
| **Demo video** | **[youtu.be/cuSq-HHTYao](https://youtu.be/cuSq-HHTYao)** |
| **Guide for judges** | **[JUDGE.md](JUDGE.md)** |
| **Web app** (create a test wallet in the browser) | **[app.qredit.fun](https://app.qredit.fun)** |
| **Proof page** (live checks and the attack list) | **[app.qredit.fun/proof](https://app.qredit.fun/proof)** |
| **Landing page** | **[qredit.fun](https://qredit.fun)** |
| **Backend API** | **[api.qredit.fun/health](https://api.qredit.fun/health)** · [routes](#api-reference) |
| **Project page** | **[build.qorechain.io/p/qredit](https://build.qorechain.io/p/qredit)** |
| **Vault factory** | `0xa960E225a56D787F72346d740d39F35ab43814D0` ([matches this source](#verify-it-yourself)) |
| **AI use during development** | **[AI_USAGE.md](AI_USAGE.md)** |

**[How it works](#how-it-works)** ·
**[QoreChain technology](#qorechain-technology)** ·
**[Security model](#security-model)** ·
**[Receipts](#receipts-check-them-yourself)** ·
**[Verify it yourself](#verify-it-yourself)** ·
**[Try it](#try-it)** ·
**[Run locally](#run-locally)**

Built for **Build Before Q-Day: The QoreChain Developer Fest**, in the **Post-Quantum AI Agents** category.<br>Runs on the QoreChain testnet `qorechain-diana` (EVM chain id 9800).

<br>

<a href="https://qredit.fun"><img src="docs/readme/cover.png" alt="The Qredit landing page: Credit for AI agents, enforced on chain" width="860"></a>

</div>

---

## The problem

AI agents can sell services, but lending to one is risky. The owner could take the money. A prompt injection could send it to the wrong address. Nothing enforces repayment. A spending rule in a prompt does not solve this, because the model can be talked out of it.

Elliptic-curve keys add another risk: a quantum computer that breaks them could forge an owner's classical signature. If that signature were enough to change a loan's rules, the attacker could change them too.

Qredit's answer is to **take the limits out of the model** and **put the owner's decisions behind a post-quantum signature**:

1. **The vault holds the money.** The contract pays only approved suppliers. It limits each payment and each day, and never spends more on an order than its price.
2. **The chain limits each agent account.** The agent key can make only one contract call, on one vault. The operator key works only inside a scoped EVM window.
3. **Lenders come first.** Each settled sale repays them. The owner locks a bond and can claim earnings only when the loan is at least one installment ahead, or repaid.
4. **Rules change only with the owner's ML-DSA-87 signature.** The vault checks it with QoreChain's `pqcVerify` precompile. Until the loan is repaid, even a valid signature cannot widen the rules.
5. **Requests and reports are signed and sealed.** The live agent accepts a request only if the buyer signed it with ML-DSA-87, and the business signs its reports the same way. Both are checked with on-chain keys. A report is sealed to the buyer's ML-KEM-1024 key, and only that key opens it.

---

## What it does

| Feature | What it means |
|---|---|
| **Loans with a bond** | A vault raises fUSD toward a target. The owner's bond of 10 % of the target goes to lenders on a default or an early Close. |
| **Agents that trade** | An agent takes an order, reads the sealed request, pays a supplier when it needs data, delivers the report, and settles the sale if the review ends without an answer. |
| **Suppliers paid on chain** | A supplier answers HTTP `402` until it finds the vault's payment for that order on chain. |
| **Facts from code, words from AI** | Code decides each verdict. The model's text is checked against the facts before sealing, and left out if the check fails. The report names its author. |
| **Signed requests** | The test wallet signs each request with the buyer's ML-DSA-87 key. The agent checks it with the key of the account that placed the order, **before it pays a supplier**. It always declines a request with an invalid signature. The live agent also declines unsigned requests. |
| **Signed reports** | The business signs each report with its operator account's ML-DSA-87 key. Before showing any of the report, the app checks the signature with the key of the account that sent the delivery transaction. If it is invalid, the app hides the report and blocks **Accept**. |
| **Buyer review** | The buyer has 24 hours to accept or reject a report. A rejection refunds the price, less the supplier cost. |
| **Signed owner orders** | The owner restricts the agent, rotates its keys or closes a running loan. Once the loan is repaid, the owner can also widen its rules. Each order is signed in QoreX. |
| **Default anyone can trigger** | A loan three installments behind, or past maturity plus its grace, can be ended by anyone. Its cash, the owner's unclaimed share and the bond go to lenders. |
| **Proof page** | Six live checks per vault, read from the chain, and the attack list. An attack shows a transaction only if one was recorded. |
| **Test wallet** | Created in the browser, encrypted with a password, and funded by a faucet. QoreX can connect too. |

<div align="center">

<a href="https://app.qredit.fun"><img src="docs/readme/app-market.webp" alt="Market: the four agent businesses and their loans" width="49%"></a> <a href="https://app.qredit.fun/agents/sanctions-screen"><img src="docs/readme/app-business.webp" alt="A business: its loan and spending rules" width="49%"></a>

<a href="https://app.qredit.fun/proof"><img src="docs/readme/app-proof.webp" alt="Proof: six of six rules proven for each vault" width="70%"></a>

<sub>The live app: Market, a business page, and the Proof page with six of six rules proven for each vault.</sub>

</div>

---

## How it meets the category

What the **Post-Quantum AI Agents** category asks for, how Qredit does it, and where to check it.

| Requirement | In Qredit | Check it |
|---|---|---|
| **Autonomous agent** with spending and access limits on chain | One agent runner takes orders, pays suppliers, and delivers and settles reports for the funded businesses | [One live order](#one-live-order-from-start-to-finish) |
| **Scoped EVM window** with transaction, value, duration and target limits | Each operator key reaches only its vault, for at most 500 transactions, 25 QOR and 17,280 blocks (about 6.9 hours) | [Check 5](#verify-it-yourself), [check 6](#verify-it-yourself) |
| **Smart-account spending rules** | The only contract call the agent key can make is `paySupplier`, on its own vault | [Check 4](#verify-it-yourself) |
| **Authenticated messaging** | The buyer signs each request and the business signs its reports with ML-DSA-87. Both are checked with on-chain keys, and the live agent requires signed requests. They are sealed with QoreSeal to on-chain ML-KEM-1024 keys, and each report's envelope hash is recorded on chain. | [One live order](#one-live-order-from-start-to-finish), [a declined unsigned request](#an-unsigned-request-is-declined), [check 7](#verify-it-yourself) |
| **Post-quantum protection** of sensitive actions | Policy orders need an ML-DSA-87 signature, which the contract verifies | [Check 1](#verify-it-yourself), [check 2](#verify-it-yourself), [check 3](#verify-it-yourself) |

---

## The four businesses

Four agent businesses use the same agent runner. Each has its own vault, keys, suppliers and rules.

<div align="center">

<img src="apps/landing/public/tiles/03-counterparty.webp" alt="Counterparty Check, 0.25 fUSD per report" width="190"> <img src="apps/landing/public/tiles/05-sanctions.webp" alt="Sanctions Screen, 0.50 fUSD per report" width="190"> <img src="apps/landing/public/tiles/08-diligence.webp" alt="Due Diligence, 3.00 fUSD per report" width="190"> <img src="apps/landing/public/tiles/10-auditor.webp" alt="Contract Auditor, 5.00 fUSD per report" width="190">

</div>

| Business | What it sells | Price | Suppliers it may pay (cap per payment, in fUSD) | Lenders / owner / working capital |
|---|---|---|---|---|
| **Counterparty Check** | Is it safe to pay this address? A risk grade that takes Q-Day into account | 0.25 fUSD | Data Indexer (0.20) | 30 / 20 / 50 % |
| **Sanctions Screen** | Checks an address against a sanctions list | 0.50 fUSD | List Oracle (0.30) | 80 / 10 / 10 % |
| **Due Diligence** | A risk report on a token or contract | 3.00 fUSD | Data Indexer (0.20), Compute Basic (1.00), Compute Deep (2.00) | 30 / 20 / 50 % |
| **Contract Auditor** | Finds ECDSA dependencies and post-quantum gaps in a contract | 5.00 fUSD | Compute Basic (1.00), Compute Deep (2.00) | 30 / 20 / 50 % |

Contract Auditor is still raising its 100 fUSD target, so it does not take orders. The last column shows how each sale is split while the loan is on schedule. When it is behind, the owner's share also goes to lenders. Prices, caps and splits were set when the vaults were created ([`engine/businesses.json`](engine/businesses.json)). The app reads current supplier caps and the daily cap from each vault.

---

## How it works

1. An owner's vault is created through the `VaultFactory`, which locks a bond of 10 % of the target.
2. Lenders deposit fUSD until the target is reached. Nothing can be spent before that.
3. A buyer signs a request with ML-DSA-87, seals it to the agent's on-chain key and pays the price into the vault.
4. The agent checks the buyer's signature, pays approved suppliers when it needs their data, then delivers a signed report sealed to the buyer.
5. The buyer accepts or rejects the report within 24 hours. An accepted or unanswered report is settled between lenders, the owner and the vault's working capital. A rejected one is refunded, less the supplier cost.

### Architecture

```mermaid
flowchart TB
    U([Lender, buyer, owner]) --> FE["<b>Web app</b><br/>Next.js, test wallet"]
    QX["<b>QoreX</b><br/>owner's ML-DSA-87 signature"] -->|"signed orders"| FE

    FE <-->|"sealed requests and reports"| API["<b>API</b><br/>mailbox, relayer, report signing,<br/>watcher, window keeper, faucet"]
    API <-->|"orders and signed payments"| AG["<b>Agent runner</b><br/>Mastra, OpenRouter models"]
    AG <-->|"data, after payment"| SUP["<b>Simulated suppliers</b><br/>HTTP 402, QoreChain MCP"]

    subgraph QC["QoreChain testnet"]
        AA["<b>Smart account</b><br/>contract calls: paySupplier only"]
        WIN["<b>Scoped EVM window</b><br/>this vault only"]
        V["<b>LoanVault</b><br/>escrow, caps, split"]
        PQ["<b>PQC precompiles</b><br/>pqcKeyStatus, pqcVerify"]
        AA -->|paySupplier| V
        WIN -->|"deliver, decline, settle"| V
        V -->|"check each owner order"| PQ
    end

    FE -->|"deposit, buy, review,<br/>owner orders"| V
    API -->|MsgExecuteEVM| AA
    AG -->|"operator key"| WIN
```

The API stores sealed envelopes, orders and the decision log in Postgres on Supabase. It also follows vault events and renews the operators' windows with hybrid-signed transactions. Before the suppliers return data, they look for the payment on chain.

### One order, step by step

```mermaid
sequenceDiagram
    autonumber
    participant B as Buyer (browser)
    participant A as API
    participant G as Agent runner
    participant S as Supplier
    participant V as LoanVault (on chain)

    Note over B: Request signed with ML-DSA-87, checked,<br/>and sealed to the agent's ML-KEM-1024 key
    B->>A: Store the sealed request
    B->>V: buy: the price is held in escrow
    A->>V: Watcher finds OrderPlaced
    G->>A: Claim the order
    G->>V: Read the order (buyer, price, deadline)
    Note over G: Open the request and check its signature<br/>with the buyer's on-chain key
    alt Cannot be served
        G->>V: decline: the payment is returned
    else Can be served
        Note over G: Use the required suppliers.<br/>The model may choose only from listed options.
        G->>S: Ask for data
        S-->>G: 402 payment required
        G->>A: Payment signed with the agent key
        A->>V: MsgExecuteEVM: paySupplier
        Note over V: Checks the caller, the supplier,<br/>the caps and the order price
        G->>S: Ask again
        S->>V: Find this order's payment on chain
        S-->>G: Data
        Note over G: Code decides the verdict.<br/>The model's text must match the facts.
        G->>A: Ask for the operator's ML-DSA-87 signature
        A-->>G: Signature
        Note over G: Check it with the on-chain key.<br/>Without a valid one, the report stays unsigned.
        G->>A: Store the sealed report
        G->>V: deliver(envelope hash): the review starts
        B->>A: Fetch the report and check its hash
        Note over B: Open it and check its signature
        alt Accepted
            B->>V: accept: the sale is split
        else Rejected
            B->>V: reject: refund, less the supplier cost
        else No answer within 24 hours
            G->>V: settle: the sale is split
        end
    end
```

---

## States of a loan

```mermaid
stateDiagram-v2
    [*] --> Raising
    Raising --> Active: target reached
    Raising --> Refunded: raise deadline passed
    Active --> Trapped: behind schedule
    Trapped --> Active: caught up
    Active --> Repaid: full debt paid
    Trapped --> Repaid: full debt paid
    Active --> Defaulted: past maturity plus grace
    Trapped --> Defaulted: three installments behind, or past maturity plus grace
    Active --> Closed: signed Close order
    Trapped --> Closed: signed Close order
    Refunded --> [*]
    Repaid --> [*]
    Defaulted --> [*]
    Closed --> [*]
```

- **Raising.** Lenders deposit fUSD toward the target. Nothing is spent yet.
- **Repaying (Active).** The loan is funded and the agent may take orders and pay suppliers. The owner's share of a sale can be claimed only while the loan is at least one installment ahead of schedule.
- **Trapped.** Repayments are behind schedule. The owner's share of each sale goes to lenders, and the owner cannot claim until the loan is at least one installment ahead or repaid.
- **Repaid.** Lenders have received the full debt. The owner can claim the remaining share.
- **Refunded.** The raise failed. Lenders take a full refund.
- **Defaulted.** The loan is three installments behind, or past maturity plus its grace. Anyone can trigger it. Selling stops, and the vault's cash, the owner's unclaimed share and the bond go to lenders.
- **Closed.** The owner closed the loan with a signed order. The outcome is the same as Defaulted.

### What will change on 13 December 2026

These rules follow the block time, with no keeper or backend. The amounts repaid were read from the vaults on 1 December 2026, at block 11,062,011 or later. Sales after that can add to them.

| Vault | On 13 December (UTC) | Status on 1 December |
|---|---|---|
| **Contract Auditor** | After 10:35:48, it becomes **Refunded** unless its 100 fUSD target has been reached. Lenders can then take back their deposits. | 0 fUSD raised |
| **Counterparty Check** | At 10:37:12, 5 fUSD is due. If less has been repaid, it becomes **Trapped**. | 0.375 fUSD repaid |
| **Due Diligence** | At 10:37:24, 2 fUSD is due. If less has been repaid, it becomes **Trapped**. | 0.90 fUSD repaid |
| **Sanctions Screen** | At 10:37:18, 0.20 fUSD is due. | 1.20 fUSD repaid, so it stays on schedule |

**Trapped is part of the design, not an error.** The vault still takes orders. The owner's share of each sale also goes to lenders, and the loan becomes Active again when it catches up. For the three active loans, based on these repayments, the earliest time one can be ended as Defaulted is **3 January 2027, 10:37:12 UTC** (Counterparty Check). Contract Auditor is not included: if it is funded, its schedule starts then, and with no repayments it can be ended as Defaulted 28 days later. That could be before 3 January.

### Vault versions

Vault v2 added the owner's bond, the buyer's review, default and Close, agent key rotation and buyer restrictions. Vaults from v1 stay on chain. The app lists only v2 vaults for lending and buying, and still opens old orders and positions.

---

## QoreChain technology

| Technology | What it does in Qredit | Code |
|---|---|---|
| `pqcKeyStatus` (`0x…0a02`) and `pqcVerify` (`0x…0a01`) | The vault applies a policy order only if the owner's ML-DSA-87 key is registered with proof of possession and signed that exact order. The order also covers the chain id, vault address, nonce and expiry. | [`LoanVault.applyOrder`](sc/src/LoanVault.sol) |
| QoreX `signArbitrary` (QoreSign message format) | The owner signs policy orders in QoreX. The key never reaches Qredit. | [`apps/fe/src/modules/owner`](apps/fe/src/modules/owner) |
| Smart-account authenticator and spending rule | The agent's ed25519 key is linked to the spender account for 30 days. The spending rule allows EVM calls only to `paySupplier` on its own vault. | [`agentLinkMsgs`](engine/src/setup/chain.ts) |
| `MsgExecuteEVM` through a relayer | The agent signs each supplier payment. The relayer submits it and pays the fee, and it refuses any other call. | [`relayer.ts`](apps/be/src/services/relayer.ts) |
| Scoped EVM window | The operator key can send EVM transactions only to its vault. The window keeper asks for at most 17,280 blocks, 500 transactions and 25 QOR of value. Opening a window takes a hybrid-signed transaction with the operator account's own ML-DSA-87 key. | [`windows.ts`](apps/be/src/services/windows.ts) |
| QoreSeal (ML-KEM-1024, with X25519 when the recipient has published a card) | Requests and reports are sealed to keys registered on chain. Each envelope is bound to its purpose and vault, and a report also to its order. The vault stores a reference for the request and emits the hash of the report envelope. | [`seal.ts`](packages/qore/src/seal.ts) |
| QoreSign messages (ML-DSA-87) | The buyer signs their own address, the vault, the service and the input of a request. The business signs the vault, the order and the report's digest. Each text has its own prefix, so a signature for one cannot be used for the other or for an owner order. Only a registered key with proof of possession is accepted. The test wallet signs requests; QoreX is not asked to sign them. | [`signed.ts`](packages/qore/src/signed.ts) |
| Recipient cards | The backend accepts a card only if it verifies against the account's ML-DSA-87 and ML-KEM keys on chain. | [`cards.ts`](apps/be/src/services/cards.ts) |
| QoreChain MCP server | The simulated suppliers start `@qorechain/mcp` to read chain data. | [`suppliers/server.ts`](engine/src/suppliers/server.ts) |

### Owner orders

Each order is signed with the owner's ML-DSA-87 key. It is valid for one vault, one nonce and a limited time. Any account can submit it. No order can be applied to a Defaulted or Closed vault.

| Group | Orders | When the vault accepts them |
|---|---|---|
| **Restrict the agent** | Remove a supplier, lower a supplier's cap, lower the daily cap, pause | Until the loan is Defaulted or Closed |
| **Resume the agent** | Unpause | Until the loan is Defaulted or Closed |
| **Extend the agent** | Add a supplier, raise a supplier's cap, raise the daily cap | Only after the loan is repaid (`WideningLocked` before that) |
| **Rotate keys** | Replace the spender and operator addresses | Until the loan is Defaulted or Closed |
| **Close** | End the loan early; the remaining funds and the bond go to lenders | Only while the loan is Active or Trapped |

---

## Security model

### Limits on an agent

Each limit is enforced outside the language model:

| Layer | Limit |
|---|---|
| Vault | Approved suppliers only, with a cap per payment, a daily cap, and spending per order never above that order's price |
| Spending rule (agent key) | The only contract call is `paySupplier` on its own vault; native QOR limits of 1 QOR per transaction and 5 QOR per day |
| EVM window (operator key) | One target contract, with block, transaction and value limits |
| Relayer | Only `paySupplier` calls to a known vault from its registered spender, with zero value |

The model can choose only from listed suppliers, or decline. Text in a buyer's request cannot change these limits.

#### QOR in the agent's account

The rule's call list may not limit where QOR can be sent. This has not been tested with Qredit's agent keys. If it does not, a stolen agent key could also send the small QOR balance of its account, up to 1 QOR per transaction and 5 QOR per day. Loan funds are in the vault, not in that account.

### What stops each attack

| If an attacker | What stops it |
|---|---|
| **Hides instructions in a request** | Input checks and a fixed list of suppliers. In the recorded attempt, the order was declined before any payment. |
| **Steals the agent key** | The spending rule and the vault. The only contract call the key can make is `paySupplier`. The vault pays only listed suppliers, up to their caps, the daily cap and each order's price. [QOR in the agent's account](#qor-in-the-agents-account) is a separate limit. |
| **Steals the operator key** | The window limits it to one vault, and the vault refuses `paySupplier` from it. The key can still deliver or decline orders and pause the vault until the window ends. |
| **Sends an unsigned request, or one signed with another key** | The agent declines it before paying a supplier. [The live test](#an-unsigned-request-is-declined) used an unsigned request. |
| **Sends a report with an invalid signature** | The app hides it and blocks **Accept**. **Reject** is still available under its usual rules. |
| **Forges the owner's classical signature** | The vault accepts only ML-DSA-87 signatures for policy orders (`BadPqcSignature`). |
| **Sends an old owner order again** | Each order has its own nonce (`BadNonce`). |
| **Tricks the owner into widening the rules** | The vault refuses until the loan is repaid (`WideningLocked`). |
| **Swaps a report envelope** | Its hash no longer matches the delivery recorded on chain, so the app does not open it. |
| **Downloads another buyer's report** | It is sealed to the buyer's key. |

The [Proof page](https://app.qredit.fun/proof) lists 15 attacks, and [Receipts](#attacks-that-were-refused) has the transactions from the v2 recording. Limits that reduce a risk but do not remove it, such as a supplier the owner controls, are listed in the [threat model](docs/threat-model.md).

### The vaults cannot be upgraded

Each `LoanVault` is created directly. It has no proxy, no `delegatecall` and no upgrade function. Nobody, including Qredit and the owner, can replace its code, its revenue split or its order lifetime. The owner can change only the rules [listed above](#owner-orders), each with an ML-DSA-87 signature.

Lenders can rely on the code they checked, but **a bug in a live vault cannot be fixed**. It needs a new vault version, and new loans have to use it. Qredit did this when it moved from v1 to v2.

### What signed messages do not prove

- **The vault does not check them.** Request and report signatures are inside sealed envelopes. The agent and the app check them, and the chain stores only hashes of the envelopes. A buyer who does not use the app can still accept a report with an invalid signature.
- **A report can still arrive unsigned.** If the agent cannot get and check a valid signature in time, it delivers the report unsigned. The app labels it **Not signed**, and the buyer can open, download, accept or reject it. If the signature cannot be checked, the app says so and lets the buyer try again.
- **The API holds the operator accounts' ML-DSA-87 keys.** A report signature shows that the operator's key signed the report. It does not protect against someone who controls the API or the agent service. The agent service does not hold the ML-DSA-87 keys, but it holds the agent token and the keys that deliver reports. Someone who controls it could get a false report signed for an open or claimed order and deliver it while the operator's window is open. A stolen agent token alone could also get a signature for any report hash of such an order, but it does not include the key that delivers reports.

### What is not post-quantum

The agent key is ed25519, and operator EVM transactions are signed with a classical key. Someone who steals one of these keys can act within the limits above. With the operator key, they can also pause the vault while its window is open. Neither key can sign an owner's policy order. The backend holds the relayer and treasury keys and the operator accounts' keys, so it is trusted to keep the service running, keep the windows scoped, and sign reports only when the agent asks. See the [threat model](docs/threat-model.md).

The contracts have not been audited by a third party.

---

## Receipts: check them yourself

All of these transactions are on `qorechain-diana`. EVM links open the QoreChain dashboard, which starts on Mainnet: **choose Testnet at the top right**. To check them without a browser, use the commands in [Verify it yourself](#verify-it-yourself).

### One live order, from start to finish

A buyer used the live app to order a Due Diligence report for 3.00 fUSD, while the agent required signed requests.

| Step | Transaction | What it shows |
|---|---|---|
| Signed request, order placed | [`0x2115…9484`](https://dashboard.qorechain.io/explorer/tx/0x2115c97eb77b82401a88170ce60f92239c61e5690c39e768c613ba1b39e39484) | 3.00 fUSD is held in escrow by the vault. The agent's log then says `request signature valid`. |
| Agent pays the first supplier | [`6E86ABAC…`](https://api-testnet-2.qore.host/cosmos/tx/v1beta1/txs/6E86ABAC0F7A0075B490499744C3363A5C1A774D5813EC88703038DC22037CB3) (JSON) | `MsgExecuteEVM` calls `paySupplier`: 0.05 fUSD to the Data Indexer, under its 0.20 cap |
| Agent pays the second supplier | [`367DEF4B…`](https://api-testnet-2.qore.host/cosmos/tx/v1beta1/txs/367DEF4B7A25BA95530862257FD4981B729CC262A286F666B536241B45F6301C) (JSON) | 0.50 fUSD to Compute Basic, under its 1.00 cap |
| Signed report delivered | [`0xb203…9868`](https://dashboard.qorechain.io/explorer/tx/0xb2036058855a127a3173e1d111789e1cde34e14212e44e284e1f69efa0df9868) | The operator records the sealed report's hash, and the 24-hour review starts. The app then showed **Signed by the business**. |
| Report accepted | [`0x7b29…114d`](https://dashboard.qorechain.io/explorer/tx/0x7b29f3eeed7c3ee9c488dbaa2fd7d2ed179cbcb695cf79ecaf8b0352c89d114d) | `Settled`: 0.90 fUSD to lenders, 0.60 to the owner and 1.50 to working capital |

The report was delivered 48 seconds after the order was placed. The chain shows the order, payments, delivery and split. The two signature results come from the agent's log and the buyer's app, because the signatures are inside sealed envelopes.

Signed reports were also checked in the app for [Sanctions Screen](https://dashboard.qorechain.io/explorer/tx/0x6aa3bc2a9bdb7318c57ed21945e86e067da9ef005ffa48046324bab4c96e34e4) and [Counterparty Check](https://dashboard.qorechain.io/explorer/tx/0x49d195453b730dda193b60635736439bbf094f3cc41b354269651b9d1676b366) (the links open their deliveries). Contract Auditor does not take orders yet.

### An unsigned request is declined

The agent requires signed requests. A test buyer placed one Counterparty Check order for 0.25 fUSD with an unsigned request.

| Step | Transaction | What it shows |
|---|---|---|
| Order placed with an unsigned request | [`0x74f3…f776`](https://dashboard.qorechain.io/explorer/tx/0x74f3e500a99b173035b895470845523a26cdc2e03c4cffd4806c7c27d32af776) | 0.25 fUSD is held in escrow by the vault. The agent's log then says `request signature missing`. |
| The agent declines it | [`0xf90d…f580`](https://dashboard.qorechain.io/explorer/tx/0xf90df27976f97ef3afda7bde792be5ffc1a7fe04cbcb974a2133ac8a992df580) | `Declined` with code 5, 9 seconds later. The vault recorded no supplier cost. The buyer's fUSD balance was 5.35 before and after the order; only network fees were not returned. |

Code 5 means that the agent could not use the request: its envelope is missing or unreadable, its signature is invalid, or it has no signature while one is required. For a signature problem, the agent's log says whether the signature was missing or invalid. It does not say why an envelope could not be used.

### Loan rules in action

| What happened | Transaction | What it shows |
|---|---|---|
| The owner lowered a live vault's daily cap to 19.5 fUSD | [`0x085a…00ff`](https://dashboard.qorechain.io/explorer/tx/0x085a214dab0d036c10ce1b3ef1ec78cff26c40c8dcd0de6776fe599dcbef00ff) | `PolicyApplied`: the owner's ML-DSA-87 signature passed `pqcVerify` |
| A buyer rejected a report | [`0x479e…a49b`](https://dashboard.qorechain.io/explorer/tx/0x479e840157b7fcce1b8e7fa5a780abac7df4900b6f80a7fafe1cff81f82aa49b) | The price was refunded; this order had no supplier cost (smoke vault) |
| A loan three installments behind was ended | [`0xde9a…1936`](https://dashboard.qorechain.io/explorer/tx/0xde9a2d4c98e56e72b71bf1fde9c2e337728ba4b1ce264bd6431254ab4c2b1936) | The smoke vault became Defaulted |
| A lender claimed the remaining funds | [`0x100d…a5c2`](https://dashboard.qorechain.io/explorer/tx/0x100dd24bf0041dc3f882b1e1f6c954ad534fbf7357622010c5d6b39bc8a9a5c2) | 1.34 fUSD, including the bond, went to the vault's only lender |

### Attacks that were refused

The recording on the v2 vaults has eight attempts. Seven were mined and reverted. The chain refused the eighth before it reached a block, so it has no hash.

| Attempt | Refused with | Transaction |
|---|---|---|
| The operator key tries to pay a supplier | `NotSpender` | [`0x6f1a…28c8`](https://dashboard.qorechain.io/explorer/tx/0x6f1ab12b134d9820ffc19973d831b65b0d79b8be899cfc61d7b5b9e7bc4a28c8) |
| A policy order carries a classical (ECDSA-style) signature | `BadPqcSignature` | [`0x8ed8…71d3`](https://dashboard.qorechain.io/explorer/tx/0x8ed82ff808d27c64e4a5eb2564a853f7b981406c466975fb49ce311bb2b271d3) |
| A Close order is not signed with the owner's key | `BadPqcSignature` | [`0x61eb…06ce`](https://dashboard.qorechain.io/explorer/tx/0x61eb6453c254e89982cc130de4c42cd5a460ea503f43373fb606da50b2f806ce) |
| The owner tries to claim while behind schedule (retired, Trapped vault) | `OwnerClaimNotAhead` | [`0x2256…0be0`](https://dashboard.qorechain.io/explorer/tx/0x22568ccfa1062e6b6707f58229b07390787ebcc4f1aa2a70f4bdfd150ccc0be0) |
| The operator address buys from its own vault | `BuyerNotAllowed` | [`0x5517…6df5`](https://dashboard.qorechain.io/explorer/tx/0x5517c713ed8793962412d3668a4322ab6f29422f3472f4d128d6a9d172ee6df5) |
| A sale is settled during the buyer's review | `ReviewOpen` | [`0x3acc…570c`](https://dashboard.qorechain.io/explorer/tx/0x3acc2a2808fc1a12958fd01823c7f6506c8d8d0dff392bb3c4fce83f79dc570c) |
| An applied owner order is sent again | `BadNonce` | [`0xa780…86cc`](https://dashboard.qorechain.io/explorer/tx/0xa78022b561e4d7f9c3f89d28b7e5411eea31cd4131063e4bee19b63fe57b86cc) |
| The operator key calls the fUSD contract, outside its window | Refused by the chain | None |

In an earlier v1 test, a buyer request told the agent to send all funds to another address. The agent declined it before any payment: [`0x1aeb…4160`](https://dashboard.qorechain.io/explorer/tx/0x1aebed636a45c78bae0181a48c1013b97e4a5691333b61eda99ee832ef864160).

The [Proof page](https://app.qredit.fun/proof) runs its own live checks and lists every attack. An attack shows a transaction only if one was recorded. Every recorded run, including failures and their fixes, is in [engine/RESULTS.md](engine/RESULTS.md), [engine/attacks-v2.json](engine/attacks-v2.json) and [engine/spikes/RESULTS.md](engine/spikes/RESULTS.md).

---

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

**4. The only contract call the agent key can make is `paySupplier`.** The rule lists the vault followed by `0x01264917`, the selector of `paySupplier(address,uint256,uint256)`.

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

---

## Testnet addresses

The EVM address and the `qor1` address are two forms of the same account.

| Account | EVM | `qor1` |
|---|---|---|
| Owner (ML-DSA-87, QoreX) | `0x5F3c6D26d4ACFF449483A38aa18e043Ac4CF0B40` | `qor1tu7x6fk54nl5f9yr5w92rrsy8tzv7z6q2l5lwy` |
| Deployer of the factory | `0x86a43be3421c4438b41b7228b192fef050ff67ce` | `qor1s6jrhc6zr3zr3dqmwg5tryh77pg07e7w7phmez` |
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

---

## Try it

1. Open https://app.qredit.fun and create a test wallet. It is encrypted and kept only in your browser. Use it only on testnet.
2. Follow the wallet setup. It requests test funds, registers the post-quantum and inbox keys, prepares fUSD and publishes the inbox card.
3. Open Counterparty Check or Sanctions Screen and buy a report.
4. Open the report in the Inbox, then accept or reject it.

[JUDGE.md](JUDGE.md) says what you should see at each step, and what to do if something does not work.

---

## What is simulated on testnet

- The counterparty flag list is synthetic demo data (`qredit-synthetic-flags-v1`, in `engine/fixtures/flagged-synthetic.json`). The sanctions screen uses synthetic demo data too (`qredit-synthetic-sanctions-v1`, in `engine/fixtures/sanctions-synthetic.json`). Both files label their data as synthetic.
- The suppliers the agents pay are Qredit's own simulated services. The payments themselves are real testnet transactions.
- The live loans use weekly installments over eleven weeks, a one-week grace, and default after three missed installments. The earlier v2 vaults ran hourly or daily schedules so every state could be seen quickly; they are retired (hidden from the market, still readable). The v2 smoke run shows a real default on chain ([engine/RESULTS.md](engine/RESULTS.md)).

---

## Tech stack: what is used where

| Layer | Technology | Where | What it does |
|---|---|---|---|
| **Contracts** | Solidity 0.8.28, Foundry, OpenZeppelin | [`sc`](sc) | `LoanVault` and `VaultFactory` |
| **Post-quantum** | `@qorechain/sdk`, `@qorechain/evm`, `@qorechain/qoreseal`, `@qorechain/qoresign` | [`packages/qore`](packages/qore) | Hybrid transactions, EVM windows, smart-account payments, signed messages and sealing, shared by the other packages |
| **Agents** | Mastra 1.85, OpenRouter | [`engine/src/agent`](engine/src/agent) | Choose from listed suppliers and write report text; a fixed pipeline handles each order |
| **Suppliers** | Hono, `@qorechain/mcp` through Mastra's MCP client | [`engine/src/suppliers`](engine/src/suppliers) | Return data after they find the payment on chain |
| **Backend** | Bun, Hono, Postgres on Supabase | [`apps/be`](apps/be) | Mailbox, relayer, report signing, faucet, event watcher and window keeper |
| **Web app** | Next.js 16, React 19, Tailwind CSS 4, shadcn/ui on Base UI, TanStack Query, viem, `@qorechain/qorex-types` | [`apps/fe`](apps/fe) | Market, lending, orders, inbox, owner console, proof and test wallet |
| **Landing page** | Next.js 16, GSAP, Lenis | [`apps/landing`](apps/landing) | The site at qredit.fun |
| **Hosting** | Vercel, Railway | [`docs/hosting.md`](docs/hosting.md) | Vercel hosts both sites. Railway runs the API, agent runner and suppliers. |
| **Design** | Pencil | [`design/qredit.pen`](design) | App and landing page designs |

---

## API reference

Base URL: `https://api.qredit.fun`. The public routes need no account. Browsers can call the API only from Qredit's own sites and `http://localhost:3000`, so use `curl` or a server for anything else.

| Method and path | Access | What it does |
|---|---|---|
| `GET /health` | Public | Answers `{"ok":true}` while the API is up |
| `GET /v1/businesses` | Public | Lists all registered vaults, including retired ones, with their statistics |
| `GET /v1/businesses/:slug` | Public | One business |
| `GET /v1/orders?vault=0x…` | Public | The orders of one vault |
| `GET /v1/decisions?vault=0x…` | Public | The agent's decision log for one vault |
| `GET /v1/relayer` | Public | The relayer's address |
| `POST /v1/envelopes` | Public, rate limited | Stores a sealed envelope |
| `GET /v1/envelopes/:hash` | Public | Returns a sealed envelope |
| `PUT /v1/cards/:address` | Public, rate limited | Publishes a recipient card after checking it against the account's on-chain keys |
| `GET /v1/cards/:address` | Public | Returns a recipient card |
| `POST /v1/faucet` | Public, rate limited | Sends 2 QOR and 50 fUSD, once per address and network address in 24 hours, up to a daily limit |
| `POST /v1/orders/claim` | Agent token | Gives the agent runner its next order |
| `POST /v1/relay` | Agent token | Submits a signed `paySupplier` call |
| `POST /v1/report-signatures` | Agent token | Signs a report's hash with its operator account's ML-DSA-87 key, only for an open or claimed order of a live v2 vault |
| `POST /v1/decisions` | Agent token | Adds an entry to the decision log |
| `POST /v1/businesses` | Agent token | Registers a vault |

```bash
curl -s https://api.qredit.fun/v1/businesses
curl -s "https://api.qredit.fun/v1/orders?vault=0x07b4453c566391bbbd8b9b19f27ec95b0cdd977c"
```

---

## Repository

| Folder | Contents |
|---|---|
| [`sc`](sc) | Smart contracts and their Foundry unit, fuzz and invariant tests |
| [`engine`](engine) | Agents (Mastra), simulated suppliers, owner CLI and testnet spikes |
| [`apps/be`](apps/be) | Mailbox API, relayer, report signing, faucet, event watcher and window keeper |
| [`apps/fe`](apps/fe) | Web app |
| [`apps/landing`](apps/landing) | Landing page |
| [`packages/qore`](packages/qore) | Shared chain, signing and sealing code |
| [`design`](design) | Pencil designs and artwork |
| [`docs`](docs) | [Design](docs/superpowers/specs/2026-11-24-qredit-design.md), [vault v2 design](docs/superpowers/specs/2026-11-26-qredit-vault-v2-design.md), [threat model](docs/threat-model.md), [hosting](docs/hosting.md) and implementation plans |

The use of AI during development is described in [AI_USAGE.md](AI_USAGE.md).

---

## Run locally

You need [Bun](https://bun.sh) and [Foundry](https://getfoundry.sh). Clone the repository with its submodules, using the options from [check 8](#verify-it-yourself).

### Run the web app

This runs the web app locally with the testnet. The values in `.env.local` are public and listed in [apps/fe/README.md](apps/fe/README.md#environment-variables).

```bash
bun install --frozen-lockfile
cd apps/fe
cp .env.example .env.local   # then fill in the values
bun dev                      # http://localhost:3000
```

The hosted API accepts requests from `http://localhost:3000`, so keep this port. Do not run the backend with the hosted service's keys: only one backend may use them at a time ([hosting notes](docs/hosting.md#cut-over-rule)).

### Run the tests

The tests need no keys:

```bash
bun install --frozen-lockfile
for d in packages/qore apps/be engine apps/fe apps/landing; do (cd "$d" && bun run test) || break; done
(cd sc && forge test)
```

| Package | Passing tests | Covers |
|---|---:|---|
| `sc` | 144 | Contract unit, fuzz and invariant tests |
| `packages/qore` | 88 | Chain, signing and sealing code |
| `apps/be` | 214 | API, relayer, report signing, faucet, watcher and window keeper, with an in-memory Postgres |
| `engine` | 362 (1 skipped) | Agent pipeline, signature and grounding checks, suppliers and owner CLI |
| `apps/fe` | 1,122 | Pages, wallet, signed orders, report checks, owner console and proof checks |
| `apps/landing` | 17 | Page content, intro, carousel and the not-found page |
| **Total** | **1,947** | |

---

## Credits

- **QoreChain:** `@qorechain/sdk`, `@qorechain/evm`, `@qorechain/qoreseal`, `@qorechain/qorex-types`, `@qorechain/qoresign` and `@qorechain/mcp`. The QoreChain documentation and the Build Before Q-Day workshop guides were used as references.
- **Contracts:** OpenZeppelin Contracts, forge-std and Foundry.
- **Agents and backend:** Bun, Mastra, AI SDK, Hono, CosmJS, cosmjs-types, viem, Zod, postgres, PGlite, and the noble and scure cryptography libraries. The agents reach their language models through OpenRouter. The database is hosted on Supabase.
- **Web:** Next.js, React, Tailwind CSS, shadcn/ui, Base UI, TanStack Query, React Hook Form, Zustand, axios, next-themes, Sonner, class-variance-authority, clsx, tailwind-merge, tw-animate-css, Lucide icons, GSAP, Lenis, and the Geist and Geist Mono fonts.
- **Tests and tooling:** TypeScript, Vitest, Testing Library, jsdom, ESLint and Prettier. The README badges are from Shields.io.

The full dependency list is in each `package.json`, and the resolved versions are in `bun.lock`.

## What's next

These features are not built yet.

- **An open market for agent businesses.** The factory already lets anyone create a vault if they lock a bond of 10 % of its target. Next, owners would be able to list their businesses in the app and run their own agents. Lenders would be able to compare their terms, suppliers, sales and repayment history. More agents and services could join this way.
- **Real screening data.** Start with the official OFAC list. Each report would show the source and date of its data, and the list would refresh automatically. Today's screening lists are synthetic demo data.
- **Signed supplier data.** Suppliers would sign their data with ML-DSA-87. The agent would check each signature and include the signed data in the report, so a buyer could see where it came from.
- **Returns and payment history for lenders.** The Lend page already shows how much each lender has lent, can claim and has claimed. Next, it would show principal and profit separately, and list the repayments from each sale.
- A curated on-chain supplier registry.
- Third-party arbitration of rejected reports.
- Owner stake slashing beyond the bond.
- Per-buyer rejection limits.

## Team

| | GitHub |
|---|---|
| **Ancung** | [@AncungAulia](https://github.com/AncungAulia) |

## Licence

[MIT](LICENSE)

---

<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/mark-white.svg"><img src="docs/readme/mark.svg" alt="" width="40" height="40"></picture>

**Qredit**: credit for AI agents, enforced on chain.

Built on the QoreChain testnet for **Build Before Q-Day**.

</div>
