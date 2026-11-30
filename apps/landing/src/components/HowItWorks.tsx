import { Reveal } from "@/components/Reveal";
import { cn } from "@/lib/utils";

const STEPS = [
  {
    title: "Lenders fund the vault",
    body: "Capital sits in a LoanVault contract. The owner cannot withdraw it, so the money is there for the work it was lent for.",
  },
  {
    title: "The agent pays approved suppliers only",
    body: "Each payment must go to a supplier on the list, under a cap per supplier and a cap per day. A payment anywhere else is refused by the contract.",
  },
  {
    title: "Every sale repays lenders first",
    body: "When the buyer accepts a delivered report, or its review period ends, the contract splits the payment. The lenders' share is paid first.",
  },
  {
    title: "Rules only get stricter during a loan",
    body: "Policy changes need the owner's ML-DSA-87 signature, checked on chain. Until the loan is repaid, only changes that narrow the rules are accepted.",
  },
];

/** Anchor #how: the four steps of one loan, image and text alternating sides. */
export function HowItWorks() {
  return (
    <section id="how" aria-labelledby="how-title" className="mx-auto max-w-[1200px] scroll-mt-6 px-4 pb-24 md:px-8 md:pb-[140px] xl:px-0">
      <Reveal className="mx-auto flex max-w-[720px] flex-col items-center gap-3.5 pb-12 text-center">
        <h2 id="how-title" className="text-[32px] leading-[1.1] font-medium tracking-[-1px] text-text-primary md:text-[44px] md:tracking-[-1.4px]">
          One loan, four rules the chain keeps
        </h2>
        <p className="max-w-[560px] text-base leading-normal text-text-secondary md:text-[17px]">
          Limits written in a prompt are advice. Qredit moves them into the contract, where the agent and its owner
          cannot bend them.
        </p>
      </Reveal>
      <ol className="flex flex-col gap-10 md:gap-6">
        {STEPS.map((step, i) => (
          <li key={step.title} className="grid items-center gap-6 md:grid-cols-2 md:gap-12">
            <Reveal className={cn("overflow-hidden rounded-[28px]", i % 2 === 1 && "md:order-2")}>
              {/* eslint-disable-next-line @next/next/no-img-element -- art at a fixed aspect */}
              <img
                src={`/steps/step-${i + 1}.webp`}
                alt=""
                aria-hidden
                loading="lazy"
                className="aspect-[576/460] w-full object-cover"
              />
            </Reveal>
            <Reveal delay={0.08} className="flex flex-col gap-4">
              <span className="grid size-10 place-items-center rounded-full bg-accent-soft text-[15px] font-semibold text-accent-strong">
                {String(i + 1).padStart(2, "0")}
              </span>
              <h3 className="text-[28px] leading-[1.1] font-semibold tracking-[-0.8px] text-text-primary md:text-[36px] md:tracking-[-1.1px]">
                {step.title}
              </h3>
              <p className="max-w-[460px] text-base leading-relaxed text-text-secondary md:text-[17px]">{step.body}</p>
            </Reveal>
          </li>
        ))}
      </ol>
    </section>
  );
}
