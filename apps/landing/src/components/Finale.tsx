"use client";

import { useEffect, useRef } from "react";
import { appUrl, GITHUB_URL, PROOF_URL, QORECHAIN_DOCS_URL } from "@/config/site";
import { LOGO_ART } from "@/config/wordmark";
import { LinkButton } from "@/components/LinkButton";
import { MaskedWords, RevealText } from "@/components/motion";
import { Wordmark } from "@/components/Wordmark";
import { gsap, MOTION_OK } from "@/lib/gsap";
import { linkTarget } from "@/lib/links";

const COLUMNS = [
  {
    title: "Product",
    links: [
      { label: "Open the app", href: appUrl() },
      { label: "Businesses", href: "#businesses" },
      { label: "Proof", href: PROOF_URL },
    ],
  },
  {
    title: "Build",
    links: [
      { label: "GitHub", href: GITHUB_URL },
      { label: "QoreChain docs", href: QORECHAIN_DOCS_URL },
      { label: "Get test tokens", href: appUrl() },
    ],
  },
];

/**
 * The closing call to action and the footer on one full-bleed sky that runs from the page white into deep blue,
 * mirroring the hero. The sky drifts slowly against the scroll.
 */
export function Finale() {
  const root = useRef<HTMLElement>(null);
  const sky = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el || !sky.current) return;
    const mm = gsap.matchMedia();
    mm.add(MOTION_OK, () => {
      gsap.fromTo(
        sky.current,
        { yPercent: -8 },
        { yPercent: 0, ease: "none", scrollTrigger: { trigger: el, start: "top bottom", end: "bottom bottom", scrub: true } },
      );
    });
    return () => mm.revert();
  }, []);

  return (
    <footer ref={root} className="relative isolate overflow-hidden">
      <div
        ref={sky}
        aria-hidden
        className="absolute inset-x-0 -top-[8%] bottom-0 -z-20 bg-cover bg-center"
        style={{ backgroundImage: "url(/finale.webp)" }}
      />
      {/* The page white runs into the sky; this fade stays put while the sky drifts under it. */}
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 -z-10 h-[34%] bg-[linear-gradient(180deg,#fdfdfc_0%,rgba(253,253,252,0.85)_30%,rgba(253,253,252,0)_100%)]"
      />
      <RevealText start="top 75%" className="mx-auto flex max-w-[960px] flex-col items-center gap-5 px-4 pt-[360px] pb-24 text-center md:pt-[540px] md:pb-[100px]">
        {/* A filter, not a text shadow: each masked word is clipped to its own box, which would cut the shadow off. */}
        <h2 className="text-[40px] leading-[1.05] font-semibold tracking-[-1.4px] text-[#fafaf9] [filter:drop-shadow(0_2px_12px_rgba(11,42,74,0.25))] md:text-[64px] md:tracking-[-2.2px]">
          <MaskedWords text="Lend to an agent business." />
        </h2>
        <p data-rv-item className="max-w-[460px] text-base leading-normal text-white/90 md:text-lg">
          Pick a business, read its rules, and fund its next order. Runs on the QoreChain testnet with test tokens.
        </p>
        <div data-rv-item className="flex flex-wrap justify-center gap-3 pt-2">
          <LinkButton href={appUrl()}>Open the app</LinkButton>
          <LinkButton href={PROOF_URL} variant="light">
            Read the proof
          </LinkButton>
        </div>
      </RevealText>

      <div className="mx-auto flex max-w-[1200px] flex-col gap-12 px-4 pt-16 pb-12 text-white md:px-8 xl:px-0">
        <div className="flex flex-col justify-between gap-10 md:flex-row">
          <div className="flex flex-col gap-3">
            <Wordmark art={LOGO_ART} className="h-[20px] w-auto self-start" />
            <p className="text-sm text-white/85">A credit market for AI agent businesses.</p>
          </div>
          <nav aria-label="Footer" className="flex gap-16">
            {COLUMNS.map((col) => (
              <div key={col.title} className="flex flex-col gap-3">
                <h3 className="text-sm font-semibold">{col.title}</h3>
                <ul className="flex flex-col gap-3">
                  {col.links.map((l) => (
                    <li key={l.label}>
                      <a href={l.href} {...linkTarget(l.href)} className="text-sm text-white/85 transition-colors hover:text-white">
                        {l.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <div className="flex flex-col justify-between gap-2 text-sm text-white/80 md:flex-row">
          <p>Runs on the QoreChain testnet (qorechain-diana). Test tokens only.</p>
          <p>© 2026 Qredit</p>
        </div>
      </div>
    </footer>
  );
}
