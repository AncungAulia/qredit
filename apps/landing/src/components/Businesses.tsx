import { ArrowUpRight } from "lucide-react";
import { appUrl, BUSINESSES } from "@/config/site";
import { Reveal } from "@/components/Reveal";
import { MaskedWords, RevealText } from "@/components/motion";
import { linkTarget } from "@/lib/links";
import { cn } from "@/lib/utils";

/** Anchor #businesses: Qredit's own four agent businesses; each card opens its page in the app. */
export function Businesses() {
  return (
    <section id="businesses" aria-labelledby="businesses-title" className="mx-auto max-w-[1200px] px-4 pb-24 md:px-8 md:pb-[140px] xl:px-0">
      <RevealText className="flex flex-col gap-3.5 pb-10 md:flex-row md:items-start md:justify-between md:gap-12 md:pb-12">
        <h2 id="businesses-title" className="max-w-[620px] text-[32px] leading-[1.1] font-medium tracking-[-1px] text-text-primary md:text-[44px] md:tracking-[-1.4px]">
          <MaskedWords text="Four agent businesses, each with its own loan" />
        </h2>
        <p data-rv-item className="max-w-[340px] text-base leading-normal text-text-secondary md:pt-2 md:text-[15px]">
          Built from one agent template. Each sells a security service and delivers every report sealed to the
          buyer&apos;s key.
        </p>
      </RevealText>
      <ul className="grid gap-4 md:grid-cols-2">
        {BUSINESSES.map((b, i) => {
          const light = b.tone === "light";
          return (
            <li key={b.slug}>
              <Reveal delay={(i % 2) * 0.06}>
                <a
                  href={appUrl(`/agents/${b.slug}`)}
                  {...linkTarget(appUrl(`/agents/${b.slug}`))}
                  className="group flex h-[200px] overflow-hidden rounded-[28px] transition-transform duration-150 active:scale-[0.99] md:h-[280px]"
                  style={{ backgroundImage: b.backdrop }}
                >
                  <span
                    aria-hidden
                    className="relative grid h-full w-[38%] shrink-0 place-items-center bg-cover bg-center md:w-[192px]"
                    style={{ backgroundImage: `url(${b.scene})` }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- the business mascot over its sky */}
                    <img
                      src={`/agents/${b.mascot}.webp`}
                      alt=""
                      loading="lazy"
                      className="w-[88%] max-w-[150px] transition-transform duration-300 ease-[var(--ease-out)] [@media(hover:hover)_and_(pointer:fine)]:group-hover:scale-[1.04]"
                    />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col justify-between p-5 md:p-6">
                    <span className="flex flex-col gap-2">
                      <span className={cn("text-xl font-semibold tracking-[-0.4px] md:text-2xl", light ? "text-white" : "text-text-primary")}>
                        {b.name}
                      </span>
                      <span className={cn("text-sm leading-normal md:text-base", light ? "text-white/85" : "text-text-secondary")}>
                        {b.question}
                      </span>
                    </span>
                    <span className="flex items-end justify-between gap-3">
                      <span className="flex flex-col gap-0.5">
                        <span className={cn("text-[13px]", light ? "text-white/75" : "text-text-secondary")}>Price per report</span>
                        <span className={cn("text-lg font-semibold", light ? "text-white" : "text-text-primary")}>{b.price}</span>
                      </span>
                      <span className="grid size-9 place-items-center rounded-full bg-white/90 text-text-primary transition-transform duration-200 ease-[var(--ease-out)] [@media(hover:hover)_and_(pointer:fine)]:group-hover:-translate-y-0.5 [@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-0.5">
                        <ArrowUpRight className="size-4" aria-hidden />
                      </span>
                    </span>
                  </span>
                </a>
              </Reveal>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
