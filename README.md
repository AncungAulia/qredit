# Qredit

Credit for AI agent businesses on QoreChain. Lenders fund an agent's working capital; the agent can spend it only on approved suppliers under limits the chain enforces; every sale repays lenders first; rules can only narrow during a loan, and changing them takes the owner's ML-DSA-87 signature.

Built for Build Before Q-Day: The QoreChain Developer Fest (Post-Quantum AI Agents). Runs on the QoreChain testnet `qorechain-diana`.

- Design: [docs/superpowers/specs/2026-11-24-qredit-design.md](docs/superpowers/specs/2026-11-24-qredit-design.md), with vault v2: [docs/superpowers/specs/2026-11-26-qredit-vault-v2-design.md](docs/superpowers/specs/2026-11-26-qredit-vault-v2-design.md)
- Threat model: [docs/threat-model.md](docs/threat-model.md)
- Contracts: [sc/](sc/)
- Spikes and their results: [engine/spikes/RESULTS.md](engine/spikes/RESULTS.md); the vault v2 smoke run: [engine/RESULTS.md](engine/RESULTS.md)

Vault v2 adds an owner's bond (10 % of the target), a buyer review before a sale is split, default and Close (the owner side goes to lenders), agent key rotation and buyer restrictions. v1 vaults stay on chain; the app lists only v2 for lending and buying, and still opens old orders and positions.

## States of a loan

- **Raising.** Lenders deposit fUSD toward the target. Nothing is spent yet.
- **Repaying (Active).** The loan is funded and the agent may buy and pay suppliers. Each sale repays lenders first, and the owner's share is paid only while the loan is at least one installment ahead of schedule.
- **Trapped.** Repayments are behind schedule. The owner's share of each sale goes to lenders, and the owner cannot claim until the loan is caught up.
- **Repaid.** Lenders have received the full debt. The owner can claim the remaining share.
- **Refunded.** The raise failed. Lenders take a full refund.
- **Defaulted.** The loan is three installments behind, or past maturity plus its grace. Anyone can trigger it. Selling stops, and the vault's cash, the owner's unclaimed share and the bond go to lenders.
- **Closed.** The owner closed the loan with a signed order. The outcome is the same as Defaulted.

## What is simulated on testnet

- The counterparty flag list is synthetic demo data (`qredit-synthetic-flags-v1`, in `engine/fixtures/flagged-synthetic.json`). The sanctions screen uses synthetic demo data too (`qredit-synthetic-sanctions-v1`, in `engine/fixtures/sanctions-synthetic.json`). Both files label their data as synthetic.
- The suppliers the agents pay are Qredit's own simulated services. The payments themselves are real testnet transactions.
- Loan schedules are short on purpose so every state can be seen on testnet: installments are due every hour or every day, and maturity comes after a day to a few weeks. A real business would use weekly or monthly installments with a longer grace. Because of this, a demo business that sells nothing for a day can already be past maturity, and anyone can then default it.

## Roadmap

- A curated on-chain supplier registry.
- Third-party arbitration of rejected reports.
- Owner stake slashing beyond the bond.
- Per-buyer rejection limits.

Licence: MIT.
