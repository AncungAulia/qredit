import { Reveal } from "@/components/Reveal";

/**
 * Three rules of vault v2 and the post-quantum protection. The figures are protocol rules, not marketing numbers. The
 * contract checks policy changes; the agent and the app check request and report signatures.
 */
export function WhyItHolds() {
  return (
    <section aria-label="Why the loan holds" className="mx-auto max-w-[1200px] px-4 pb-24 md:px-8 md:pb-[140px] xl:px-0">
      <Reveal className="grid gap-4 xl:grid-cols-[520px_minmax(0,1fr)] xl:grid-rows-[620px]">
        <article
          className="relative flex min-h-[420px] flex-col justify-end overflow-hidden rounded-[32px] bg-cover bg-center p-5 md:min-h-[560px] md:p-7"
          style={{ backgroundImage: "url(/glass/vault.webp)" }}
        >
          <div className="flex flex-col gap-1.5 rounded-[22px] bg-white/80 p-5 ring-1 ring-white/90 backdrop-blur-[18px] md:p-[22px]">
            <h2 className="text-xl font-semibold tracking-[-0.3px] text-text-primary">Capital stays in the vault</h2>
            <p className="text-[15px] leading-normal text-text-secondary">
              Lenders&apos; fUSD sits in a LoanVault contract. Only the rules in the contract can move it.
            </p>
          </div>
        </article>

        <div className="grid gap-4 xl:grid-rows-[minmax(0,1fr)_220px]">
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_224px]">
            <article className="flex min-h-[260px] flex-col justify-between gap-8 rounded-[28px] bg-surface-muted p-6 md:p-7">
              <h3 className="text-[15px] text-text-secondary">Lent capital the owner can withdraw</h3>
              <div className="flex flex-col gap-3">
                <p className="text-[48px] leading-none font-semibold tracking-[-2px] text-text-primary md:text-[60px] md:tracking-[-2.2px]">
                  0 fUSD
                </p>
                <p className="max-w-[300px] text-[15px] leading-normal text-text-secondary">
                  The owner&apos;s share of sales is paid only while the loan is ahead of its repayment schedule.
                </p>
              </div>
            </article>
            <article className="flex min-h-[220px] flex-col justify-between gap-8 rounded-[28px] bg-accent p-6 md:p-7">
              <h3 className="text-[15px] font-medium text-white">Owner bond held in each vault</h3>
              <div className="flex flex-col gap-2">
                <p className="text-[60px] leading-none font-semibold tracking-[-2.8px] text-[#fafaf9] md:text-[72px]">10%</p>
                <p className="text-[14px] leading-snug text-white/90">of the loan target, paid to lenders on default.</p>
              </div>
            </article>
          </div>
          <article
            className="relative flex min-h-[220px] items-end overflow-hidden rounded-[28px] bg-cover bg-center p-6 md:p-7"
            style={{ backgroundImage: "url(/sky.webp)" }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- decorative art */}
            <img
              src="/coins/coin-3.webp"
              alt=""
              aria-hidden
              className="absolute top-6 right-6 w-[88px] md:right-8 md:w-[112px]"
            />
            <div className="flex max-w-[400px] flex-col gap-2">
              <h3 className="text-[15px] font-medium text-white">Post-quantum by default</h3>
              <p className="text-[19px] leading-[1.25] font-semibold tracking-[-0.4px] text-[#fafaf9] [text-shadow:0_2px_16px_rgba(11,42,74,0.2)] md:text-[22px]">
                ML-DSA-87 protects policy changes, order requests and signed reports. ML-KEM-1024 seals every report.
              </p>
            </div>
          </article>
        </div>
      </Reveal>
    </section>
  );
}
