# Qredit threat model

What Qredit trusts, what the contracts enforce, and what they only bound. The contracts are `sc/src/LoanVault.sol` and `sc/src/VaultFactory.sol` (vault v2); the design is `docs/superpowers/specs/2026-11-24-qredit-design.md` with `docs/superpowers/specs/2026-11-26-qredit-vault-v2-design.md`.

## Trusted components

- `apps/be` (the `api` service on Railway) holds the relayer key (`RELAYER_KEY`), the treasury key (`TREASURY_KEY`) and the operator keys (`OPERATOR_KEYS`). It relays the agents' supplier payments and renews the operators' EVM windows; it runs no AI.
- The engine's agent runner (the `agent` service) holds only `<slug>-agent.ed25519`, `<slug>-operator.privateKey` and `<slug>-seal.seed` for each business, deployed as `ENGINE_KEYS_JSON`. The spender, supplier and buyer keys, and any mnemonic or recovery code, are not deployed; they stay in the local keystore used by the owner CLI.
- A leaked agent key can pay only listed suppliers within the caps and each order's price. The agent can pause the vault itself, and the owner can replace both agent keys with a signed RotateAgent order.
- The owner's ML-DSA-87 key signs every policy order and stays with the owner.

## Enforced by the vault

- Lender principal moves only to listed suppliers, under the per-payment cap, the daily cap and the price of an open order.
- A sale is split only after the buyer's review: the buyer accepts, or the 24-hour review ends with no rejection. A rejection returns the price less the supplier cost.
- The owner's share is paid only one installment ahead of schedule or after repayment.
- A loan that is `defaultAfterMissed` installments behind schedule (3 in the demo terms) or past maturity plus its grace can be ended by anyone; the vault's cash, the owner's unclaimed share and the bond then go to lenders.
- The bond is 10 % of the target (`BOND_BPS` 1000).
- The vault refuses orders from the owner's payout, owner, agent and supplier addresses.
- While a loan runs, rules can only narrow; widening waits for repayment.

## Bounded, not closed

- **An owner-controlled supplier (K1).** The vault cannot tell a real supplier from an address the owner controls. Spend per order stops at its price, so moving principal to such an address needs real buyer money, of which lenders receive their share, and the bond (10 % of the target) is lost on a default. The Market labels a business whose suppliers are not all in Qredit's supplier list as Unverified suppliers.
- **Buying from oneself (K7).** The vault refuses orders from the owner's, the payout, the agent's and the suppliers' addresses, but an owner with other addresses can still buy from itself. The Market shows unique buyers and the rejection rate next to the order count.
- **K1 and K7 combined.** An owner who controls a supplier and buys from itself with other addresses can turn principal into its own share while the inflated repayments keep the loan "ahead" of its schedule. This is bounded by the spend caps, each order's price and the bond.
- **One v2 vault per slug.** A replacement v2 vault for the same slug is refused by the backend's unique (slug, version) index. This is an operational limit, not a chain rule.
- **Unfair rejections.** A buyer can reject a good report; there is no arbitration. The business keeps only what it already paid suppliers for that order.

## Out of scope

A curated on-chain supplier registry, third-party arbitration of rejections, owner stake slashing beyond the bond, and per-buyer rejection limits (see the roadmap in the README).
