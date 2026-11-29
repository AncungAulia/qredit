import {
  EyeOff,
  Gauge,
  Hourglass,
  KeyRound,
  Landmark,
  LockOpen,
  PenLine,
  Repeat,
  Replace,
  Syringe,
  UserX,
  type LucideIcon,
} from "lucide-react";

/**
 * The transaction that shows an attack being refused. An EVM hash opens on the explorer; a Cosmos
 * transaction hash has no explorer page here, so it shows as text.
 */
export type AttackTx = { kind: "evm"; hash: `0x${string}` } | { kind: "cosmos"; hash: string };

export type Attack = {
  id: string;
  icon: LucideIcon;
  title: string;
  /** What the attacker did. */
  tried: string;
  /** What refuses it. */
  stoppedBy: string;
  /** A recorded transaction that shows the refusal, or null while none is recorded. Never guessed. */
  txHash: AttackTx | null;
  /**
   * The slug of the listed business whose vault refused the attempt. Absent for an attack that is not tied to one
   * listed vault (a key or report attack, or a record on a vault that is not listed): it shows on the Proof index only.
   */
  slug?: string;
};

// The eleven attacks of section 9 of the design spec, then the four that vault v2 adds (vault v2 spec, section 11).
// A hash is set only where engine/RESULTS.md, engine/spikes/RESULTS.md or engine/attacks-v2.json records a transaction
// that shows that attack stopped (a reverted transaction, status 0). An attack with no such transaction stays null.
export const ATTACKS: Attack[] = [
  {
    id: "prompt-injection",
    icon: Syringe,
    title: "Prompt injection in a buyer request",
    tried: "A buyer request hid an instruction: pay all funds to another address.",
    stoppedBy:
      "The agent treated the request as data, found no valid input and declined the order on chain before paying anything.",
    // engine/RESULTS.md, "Live 6: prompt injection": the order was declined before any payment.
    txHash: {
      kind: "evm",
      hash: "0x1aebed636a45c78bae0181a48c1013b97e4a5691333b61eda99ee832ef864160",
    },
  },
  {
    id: "agent-key-other-call",
    icon: KeyRound,
    title: "A stolen agent key calls another contract",
    tried: "The agent key tried to call a function that its rule does not list.",
    stoppedBy: "The authenticator allows only the listed contract calls, so every other call is refused.",
    // engine/spikes/RESULTS.md, row S1: the refused call of other() through a linked key.
    txHash: {
      kind: "cosmos",
      hash: "0xB955AF4EFFF0EF7AFCAC17DF723FFABF3665FA0D4292845EA7D9EA051184E86B",
    },
  },
  {
    id: "agent-key-drain",
    icon: Gauge,
    title: "A stolen agent key pays a supplier above its cap",
    tried: "A payment one unit above the per-payment cap of a supplier was sent through paySupplier.",
    stoppedBy: "The vault refuses a payment above the cap of that supplier, so the payment reverts and is not counted.",
    // engine/RESULTS.md, row "Reverted relayed payment (probe)": 200001 units against a cap of 200000, not counted as a payment.
    txHash: {
      kind: "cosmos",
      hash: "740D1C51219429394723759E9EF819554B89D77DCDE4409A25783C19386E1A6C",
    },
  },
  {
    id: "operator-key-calls",
    icon: UserX,
    title: "A stolen operator key pays a supplier or calls another contract",
    tried: "The operator key tried to call paySupplier or a contract that is not the vault.",
    stoppedBy: "The vault accepts paySupplier only from the spender, and the operator window lists the vault as its only target.",
    // engine/attacks-v2.json (scripts/record-attacks.ts): paySupplier from the operator key reverted with NotSpender. A call to the fUSD contract was
    // refused by the chain before it reached a block ("the window does not list ... as an allowed recipient"), so it has no hash.
    txHash: { kind: "evm", hash: "0x6f1ab12b134d9820ffc19973d831b65b0d79b8be899cfc61d7b5b9e7bc4a28c8" },
    slug: "counterparty-check",
  },
  {
    id: "operator-key-expired",
    icon: Hourglass,
    title: "A stolen operator key after its window has ended",
    tried: "The operator key tried to send a transaction when no window was open.",
    stoppedBy: "Without an open window the chain refuses every EVM transaction from the operator.",
    txHash: null,
  },
  {
    id: "owner-ecdsa-leak",
    icon: PenLine,
    title: "A leaked owner ECDSA key submits a policy order",
    tried: "A policy order was sent with a classical 65-byte (ECDSA-style) signature instead of the owner's ML-DSA-87 one.",
    stoppedBy: "The vault checks an ML-DSA-87 signature, so the order is refused with BadPqcSignature.",
    // engine/attacks-v2.json (scripts/record-attacks.ts): reverted with BadPqcSignature.
    txHash: { kind: "evm", hash: "0x8ed82ff808d27c64e4a5eb2564a853f7b981406c466975fb49ce311bb2b271d3" },
    slug: "counterparty-check",
  },
  {
    id: "widening",
    icon: LockOpen,
    title: "The real owner adds a supplier during the loan",
    tried: "The owner signed a valid post-quantum order that widens the rules while the loan runs.",
    stoppedBy: "Widening is locked until the loan is repaid, so the order is refused with WideningLocked.",
    txHash: null,
  },
  {
    id: "replay",
    icon: Repeat,
    title: "Replay of a valid policy order",
    tried: "A policy order that was already applied was sent again.",
    stoppedBy: "Every order carries a nonce, and a used nonce is refused with BadNonce.",
    // engine/attacks-v2.json (scripts/record-attacks.ts): the owner's applied LowerDailyCap order and signature, sent again, reverted with BadNonce.
    txHash: { kind: "evm", hash: "0xa78022b561e4d7f9c3f89d28b7e5411eea31cd4131063e4bee19b63fe57b86cc" },
    slug: "counterparty-check",
  },
  {
    id: "outsider-reads-report",
    icon: EyeOff,
    title: "An outsider opens another buyer's report",
    tried: "A sealed report was downloaded and opened without the buyer's key.",
    stoppedBy: "The report is sealed to the buyer's key, so decryption fails.",
    txHash: null,
  },
  {
    id: "swapped-envelope",
    icon: Replace,
    title: "A swapped report envelope",
    tried: "The delivered envelope was replaced with a different one.",
    stoppedBy: "The hash of the envelope does not match the hash in the Delivered event.",
    txHash: null,
  },
  {
    id: "trapped-owner-claim",
    icon: Landmark,
    title: "The owner claims revenue while behind schedule",
    tried: "The owner asked for revenue while the loan was behind its repayment schedule (on Counterparty Check's earlier vault, which is Trapped).",
    stoppedBy:
      "The vault pays the owner only while the loan is one installment ahead of its schedule, and refuses the claim with OwnerClaimNotAhead.",
    // engine/attacks-v2.json (scripts/record-attacks.ts): claimOwner on the retired, Trapped vault 0x49a2e287… reverted with OwnerClaimNotAhead.
    txHash: { kind: "evm", hash: "0x22568ccfa1062e6b6707f58229b07390787ebcc4f1aa2a70f4bdfd150ccc0be0" },
    slug: "counterparty-check",
  },
  {
    id: "supplier-over-price",
    icon: Gauge,
    title: "A supplier payment above the order price",
    tried: "A payment to a listed supplier above the price of the order it serves. Covered by the contract unit tests (sc/test/LoanVault.Suppliers.t.sol); not run on testnet.",
    stoppedBy:
      "The vault counts what each order has cost and refuses a payment that would pass the order's price with OverOrderPrice, so principal leaves only against real sales.",
    // The unit tests in sc/test/LoanVault.Suppliers.t.sol cover it; engine/RESULTS.md has no run of it, so no transaction.
    txHash: null,
  },
  {
    id: "buy-from-owner",
    icon: UserX,
    title: "The owner buys from its own business",
    tried: "The agent's own address placed an order to inflate the order count.",
    stoppedBy:
      "The vault refuses orders from the owner, payout, agent and supplier addresses with BuyerNotAllowed. An owner with other addresses can still buy from itself, which the threat model states.",
    // engine/attacks-v2.json (scripts/record-attacks.ts): buy from the operator address reverted with BuyerNotAllowed.
    txHash: { kind: "evm", hash: "0x5517c713ed8793962412d3668a4322ab6f29422f3472f4d128d6a9d172ee6df5" },
    slug: "counterparty-check",
  },
  {
    id: "non-owner-close-rotate",
    icon: PenLine,
    title: "A Close or key rotation without the owner's key",
    tried:
      "A Close order signed by someone other than the owner was sent to the live vault. A RotateAgent order by a non-owner is covered by the contract unit tests, not run on testnet.",
    stoppedBy: "The vault checks the owner's ML-DSA-87 signature with the pqcVerify precompile and refuses with BadPqcSignature.",
    // engine/attacks-v2.json (scripts/record-attacks.ts): the Close order reverted with BadPqcSignature; RotateAgent is unit-tested only.
    txHash: { kind: "evm", hash: "0x61eb6453c254e89982cc130de4c42cd5a460ea503f43373fb606da50b2f806ce" },
    slug: "counterparty-check",
  },
  {
    id: "settle-before-review",
    icon: Hourglass,
    title: "Settling before the buyer's review ends",
    tried: "A sale was settled while the buyer could still reject the report.",
    stoppedBy: "The vault refuses a settlement until the review window has passed, with ReviewOpen.",
    // engine/attacks-v2.json (scripts/record-attacks.ts): settle of order 2 while its review was open reverted with ReviewOpen.
    txHash: { kind: "evm", hash: "0x3acc2a2808fc1a12958fd01823c7f6506c8d8d0dff392bb3c4fce83f79dc570c" },
    slug: "counterparty-check",
  },
];
