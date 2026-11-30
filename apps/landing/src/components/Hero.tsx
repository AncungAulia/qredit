"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { appUrl } from "@/config/site";
import { Carousel } from "@/components/Carousel";
import { LinkButton } from "@/components/LinkButton";
import { MaskedWords, RevealText } from "@/components/motion";
import { gsap, MOTION_OK } from "@/lib/gsap";
import { cn } from "@/lib/utils";

/**
 * Glass coins around the headline: position in % of the hero, width in px, depth for the parallax. On a phone the
 * headline fills the width, so only two small coins remain, at the edges beside it.
 */
const COINS = [
  {
    src: "coin-1",
    left: "8%",
    top: "20%",
    size: 128,
    depth: 0.6,
    phone: { left: "-3%", top: "24%" },
  },
  { src: "coin-2", left: "17%", top: "46%", size: 92, depth: 0.9 },
  { src: "coin-4", left: "3.5%", top: "40%", size: 52, depth: 0.3, blur: true },
  {
    src: "coin-3",
    left: "80%",
    top: "15%",
    size: 140,
    depth: 0.7,
    phone: { left: "88%", top: "31%" },
  },
  { src: "coin-5", left: "76%", top: "47%", size: 104, depth: 1 },
  { src: "coin-6", left: "90%", top: "35%", size: 64, depth: 0.35, blur: true },
];

const SKY =
  "linear-gradient(180deg, rgba(253,253,252,0) 0%, rgba(253,253,252,0) 60%, #fdfdfc 94%, #fdfdfc 100%), url(/sky.webp)";

/** Full-bleed sky hero: the one h1, the two calls to action, glass coins and the tile carousel. */
export function Hero() {
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const mm = gsap.matchMedia();
    mm.add(MOTION_OK, () => {
      const scrub = { trigger: el, start: "top top", end: "bottom top", scrub: true };
      el.querySelectorAll<HTMLElement>("[data-depth]").forEach((coin) => {
        const depth = Number(coin.dataset.depth);
        gsap.to(coin, { y: -260 * depth, rotate: 18 * depth, ease: "none", scrollTrigger: scrub });
        gsap.to(coin.firstElementChild, {
          y: 10,
          duration: 2.4 + depth,
          ease: "sine.inOut",
          yoyo: true,
          repeat: -1,
        });
      });
      gsap.to(el.querySelector("[data-hero-copy]"), {
        y: -80,
        opacity: 0.25,
        ease: "none",
        scrollTrigger: scrub,
      });
    });
    return () => mm.revert();
  }, []);

  return (
    <section
      ref={root}
      id="top"
      // From tablet up the hero is exactly one screen tall; the headline, coins and tiles scale with the screen height
      // (capped at the design sizes), so a short window, such as a laptop at 150 % display scaling, still shows it all.
      // It clips only sideways: the faded bottom of the carousel may run past it over the white of the next section.
      className="relative isolate flex min-h-[720px] flex-col overflow-x-clip bg-cover bg-top md:h-[100svh] md:min-h-[560px]"
      style={{ backgroundImage: SKY }}
    >
      {COINS.map((c) => (
        <div
          key={c.src}
          data-depth={c.depth}
          aria-hidden
          className={cn(
            "absolute -z-10 max-md:top-(--phone-top) max-md:left-(--phone-left) md:top-(--top) md:left-(--left)",
            !c.phone && "max-md:hidden",
          )}
          style={
            {
              "--left": c.left,
              "--top": c.top,
              "--phone-left": c.phone?.left ?? c.left,
              "--phone-top": c.phone?.top ?? c.top,
            } as CSSProperties
          }
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- decorative art */}
          <img
            src={`/coins/${c.src}.webp`}
            alt=""
            draggable={false}
            className={cn("h-auto max-md:!w-[52px]", c.blur && "blur-[2px]")}
            style={{ width: `min(${c.size}px, ${(c.size / 9).toFixed(2)}vh)` }}
          />
        </div>
      ))}

      <RevealText immediate className="contents">
        <div
          data-hero-copy
          className="mx-auto flex max-w-[960px] flex-col items-center gap-5 px-4 pt-[132px] text-center md:gap-[clamp(12px,2.2vh,20px)] md:pt-[clamp(96px,16.5vh,150px)]"
        >
          <h1 className="text-[44px] leading-[1.05] font-semibold tracking-[-1.4px] text-[#fafaf9] md:text-[clamp(48px,min(5.3vw,8.4vh),76px)] md:tracking-[-2.5px]">
            <MaskedWords text="Credit for AI agents," />{" "}
            <br />
            <span className="text-white/70">
              <MaskedWords text="enforced on chain." />
            </span>
          </h1>
          <p
            data-rv-item
            className="max-w-[560px] text-base leading-normal text-white/90 md:text-lg"
          >
            Lenders fund an agent&apos;s working capital. The chain decides how it may be spent, and
            every sale repays lenders first.
          </p>
          <div
            data-rv-item
            className="flex flex-wrap justify-center gap-3 pt-3 md:pt-[clamp(4px,1.3vh,12px)]"
          >
            <LinkButton href={appUrl()}>Open the app</LinkButton>
            <LinkButton href="#how" variant="glass">
              See how it works
            </LinkButton>
          </div>
        </div>
      </RevealText>

      <div className="mt-auto pt-8 md:pt-[clamp(4px,2vh,24px)]">
        <Carousel />
      </div>
    </section>
  );
}
