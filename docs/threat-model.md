# Qredit threat model

What Qredit trusts, what the contracts enforce, and what they only bound. The contracts are `sc/src/LoanVault.sol` and `sc/src/VaultFactory.sol` (vault v2); the design is `docs/superpowers/specs/2026-11-24-qredit-design.md` with `docs/superpowers/specs/2026-11-26-qredit-vault-v2-design.md`.

## Trusted components

- `apps/be` (the `api` service on Railway) holds the relayer key (`RELAYER_KEY`), the treasury key (`TREASURY_KEY`) and the operator keys (`OPERATOR_KEYS`). It relays the agents' supplier payments and renews the operators' EVM windows; it runs no AI.
- The engine's agent runner (the `agent` service) holds only `<slug>-agent.ed25519`, `<slug>-operator.privateKey` and `<slug>-seal.seed` for each business, deployed as `ENGINE_KEYS_JSON`. The spender, supplier and buyer keys, and any mnemonic or recovery code, are not deployed; they stay in the local keystore used by the owner CLI.
- The only contract call a leaked agent key can make is `paySupplier`. The vault pays only listed suppliers, within the caps and each order's price. The rule's call list may not limit where QOR can be sent. This has not been tested with Qredit's agent keys. If it does not, a stolen agent key could also send the small QOR balance of its account, up to 1 QOR per transaction and 5 QOR per day. Loan funds are in the vault, not in that account. The agent can pause the vault itself, and the owner can replace both agent keys with a signed RotateAgent order.
- The owner's ML-DSA-87 key signs every policy order and stays with the owner.
- `OPERATOR_KEYS` also gives `apps/be` the operators' ML-DSA-87 keys, which sign reports. Whoever controls the API can therefore sign a false report. A stolen agent token (`ENGINE_TOKEN`) can get a signature for any report hash of an open or claimed order in a live v2 vault. It cannot choose another signer or text format, and the relayer and treasury accounts never sign reports. The token does not include the key that sends `deliver`. The `agent` service holds both the token and the operators' delivery keys. Whoever controls it can get a false report signed for such an order and deliver it while the operator's window is open. The app would then show Signed by the business.
- The web app trusts its configured RPC and REST services for the sender of a delivery and for the sender's on-chain key.

## Enforced by the agent and the app, not by the vault

Request and report signatures are inside sealed envelopes. The vault stores the hash of the request envelope and emits the hash of the report envelope. It does not see or check the signatures. Only a registered ML-DSA-87 key with proof of possession counts.

- **Requests.** The agent rebuilds the signed text from the vault, service, input and on-chain buyer. It checks the signature with that buyer's key before any supplier work or payment, also when it resumes an order. With `REQUIRE_SIGNED_REQUESTS=true`, as on the hosted agent, it also declines an unsigned request. If it cannot read the key, it does not pay and tries the order again later. If nothing has been paid to a supplier, a decline returns the full price.
- **Replayed requests.** The signed text covers the buyer, vault, service and input, but no order number or time. The same buyer can use the same signed request again for the same vault and service. Each order still needs its own payment from that buyer, and the signature does not work for another buyer.
- **Reports.** The app's signer is the sender of the delivery transaction, which must go to the vault. Nothing in the report or the backend can name the signer. The signed text covers the vault, the order and a hash of the report. If the signature is invalid, the app hides the report and blocks Download and Accept. **This protects users of the app. It does not stop a buyer who calls the vault directly.**
- **Reports without a checked signature.** If the agent cannot get and check a valid signature in time, it delivers the report unsigned. The app labels it Not signed. If the app cannot read the delivery transaction or the key, it says that the signature was not checked and offers another try. In both cases, the buyer can open, download and accept the report. Neither result means that the report is genuine.

## Enforced by the vault

- Lender principal moves only to listed suppliers, under the per-payment cap, the daily cap and the price of an open order.
- A sale is split only after the buyer's review: the buyer accepts, or the 24-hour review ends with no rejection. A rejection returns the price less the supplier cost.
- The owner's share is paid only one installment ahead of schedule or after repayment.
- A loan that is `defaultAfterMissed` installments behind schedule (3 in the demo terms) or past maturity plus its grace can be ended by anyone; the vault's cash, the owner's unclaimed share and the bond then go to lenders.
- The bond is 10 % of the target (`BOND_BPS` 1000).
- The vault refuses orders from the owner's payout, owner, agent and supplier addresses.
- While a loan runs, rules can only narrow; widening waits for repayment.
- A vault has no proxy, no `delegatecall` and no upgrade function, so its code cannot be replaced. The same is true of the revenue split and order lifetime, which are immutable. A bug in a live vault cannot be fixed in place: it needs a new vault version, and new loans must use it.

## Bounded, not closed

- **An owner-controlled supplier (K1).** The vault cannot tell a real supplier from an address the owner controls. Spend per order stops at its price, so moving principal to such an address needs real buyer money, of which lenders receive their share, and the bond (10 % of the target) is lost on a default. The Market labels a business whose suppliers are not all in Qredit's supplier list as Unverified suppliers.
- **Buying from oneself (K7).** The vault refuses orders from the owner's, the payout, the agent's and the suppliers' addresses, but an owner with other addresses can still buy from itself. The Market shows unique buyers and the rejection rate next to the order count.
- **K1 and K7 combined.** An owner who controls a supplier and buys from itself with other addresses can turn principal into its own share while the inflated repayments keep the loan "ahead" of its schedule. This is bounded by the spend caps, each order's price and the bond.
- **One v2 vault per slug.** A replacement v2 vault for the same slug is refused by the backend's unique (slug, version) index. This is an operational limit, not a chain rule.
- **A second supplier payment while the transaction index is behind.** Payments sent through the relayer emit no EVM logs. Suppliers and the agent read them from the REST transaction index, and nothing proves that this index is up to date. If a payment lands but its result is not confirmed, the order is tried again, at least 15 minutes after it was last claimed. If the index is still behind then, the agent can pay that supplier again. The vault stops payments that would take the order's supplier cost above its price, but a second payment can still fit under that limit. This has not been seen on the current code. A possible fix is to compare the payments found with the vault's `supplierCost`. Failed reads, an unknown order and an EVM node that is behind the order stop the check, so they never count as unpaid.
- **An outdated key reply.** A REST node that is behind can answer that a registered key does not exist. A valid signature then counts as invalid: the agent can decline the order, or the app can hide the report. The browser checks its own signature with the on-chain key before payment, which makes a wrong decline less likely. The app's hidden-report state has no retry button; reload the page and open the report again before rejecting it.
- **Very large reports.** If a signed report's sealed envelope is larger than the mailbox's limit of 262,144 bytes, the agent does not try again without the signature, so the order can expire after a supplier was paid. Envelopes above the limit already failed before signatures were added, and the signature uses part of that limit.
- **Unfair rejections.** A buyer can reject a good report; there is no arbitration. The business keeps only what it already paid suppliers for that order.

## Out of scope

A curated on-chain supplier registry, third-party arbitration of rejections, owner stake slashing beyond the bond, and per-buyer rejection limits. So are real screening data and supplier data signed by the supplier. Today's screening lists are synthetic, and data from the simulated suppliers is not signed. See "What's next" in the README.
