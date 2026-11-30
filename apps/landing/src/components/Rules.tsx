import { ExternalLink, KeyRound, ListChecks, Lock, MailCheck, ShieldCheck, type LucideIcon } from "lucide-react";
import { PROOF_URL } from "@/config/site";
import { Reveal } from "@/components/Reveal";
import { linkTarget } from "@/lib/links";
import { MaskedWords, RevealText } from "@/components/motion";

const RULES: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: Lock,
    title: "Capital stays with lenders",
    body: "The owner cannot withdraw the lent capital. If the loan defaults, the vault's cash and the owner's bond go to lenders.",
  },
  {
    icon: ListChecks,
    title: "Approved suppliers, capped spending",
    body: "The agent's spending key can only pay listed suppliers, within a daily cap.",
  },
  {
    icon: KeyRound,
    title: "Post-quantum owner key",
    body: "Policy changes need an ML-DSA-87 signature, verified with pqcVerify on chain.",
  },
  {
    icon: MailCheck,
    title: "Sealed delivery",
    body: "Every report is sealed with ML-KEM-1024 to the buyer's on-chain key.",
  },
];

/** Attacks recorded against the live Counterparty Check vault; each one was refused by the contract. */
const REFUSED = [
  { title: "A payment from the operator key is refused", detail: "Only the spending key can pay suppliers" },
  { title: "The owner cannot claim while the loan is behind", detail: "The owner's share stays with lenders" },
  { title: "An ECDSA signature cannot change the rules", detail: "Policy orders need the ML-DSA-87 owner key" },
  { title: "A replayed policy order is refused", detail: "Every signed order carries a fresh nonce" },
];

/** Anchor #rules: what the contract enforces, beside the attacks it refused on testnet. */
export function Rules() {
  return (
    <section id="rules" aria-labelledby="rules-title" className="mx-auto grid max-w-[1200px] items-center gap-12 px-4 pb-24 md:px-8 md:pb-[140px] xl:grid-cols-[minmax(0,1fr)_540px] xl:gap-16 xl:px-0">
      <RevealText className="flex flex-col gap-8">
        <h2 id="rules-title" className="max-w-[560px] text-[32px] leading-[1.1] font-medium tracking-[-1px] text-text-primary md:text-[44px] md:tracking-[-1.4px]">
          <MaskedWords text="Rules the owner cannot loosen during a loan" />
        </h2>
        <ul className="flex flex-col gap-6">
          {RULES.map(({ icon: Icon, title, body }) => (
            <li key={title} data-rv-item className="flex gap-4">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-strong">
                <Icon className="size-4" aria-hidden />
              </span>
              <span className="flex flex-col gap-1">
                <span className="text-[17px] font-semibold text-text-primary">{title}</span>
                <span className="text-[15px] leading-normal text-text-secondary">{body}</span>
              </span>
            </li>
          ))}
        </ul>
      </RevealText>

      <Reveal delay={0.08}>
        <div
          className="rounded-[32px] bg-cover bg-center p-4 md:p-10"
          style={{ backgroundImage: "url(/sky.webp)" }}
        >
          <div className="flex flex-col gap-3 rounded-3xl bg-white/90 p-5 shadow-[0_24px_48px_rgba(11,42,74,0.15)] ring-1 ring-white/80 backdrop-blur-[20px]">
            <div className="flex items-center justify-between gap-3 pb-1">
              <h3 className="text-base font-semibold whitespace-nowrap text-text-primary">Refused on chain</h3>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 text-[13px] font-medium whitespace-nowrap text-accent-strong">
                <ShieldCheck className="size-3.5" aria-hidden />8 attacks recorded
              </span>
            </div>
            <ul className="flex flex-col">
              {REFUSED.map((r) => (
                <li key={r.title} className="flex items-center gap-3 border-t border-border/70 py-3.5 first:border-t-0">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-strong">
                    <ShieldCheck className="size-4" aria-hidden />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-[15px] leading-snug font-medium text-text-primary">{r.title}</span>
                    <span className="text-[13px] text-text-secondary">{r.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
            <a
              href={PROOF_URL}
              {...linkTarget(PROOF_URL)}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-primary px-5 text-[15px] font-medium text-on-primary transition-[background-color,transform] duration-150 active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-primary-hover"
            >
              See the transactions
              <ExternalLink className="size-4" aria-hidden />
            </a>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
