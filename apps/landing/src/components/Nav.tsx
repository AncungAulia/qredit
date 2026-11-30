"use client";

import { useEffect, useState } from "react";
import { LOGO_ART } from "@/config/wordmark";
import { appUrl, PROOF_URL } from "@/config/site";
import { LinkButton } from "@/components/LinkButton";
import { Wordmark } from "@/components/Wordmark";
import { cn } from "@/lib/utils";

const LINKS = [
  { label: "How it works", href: "#how" },
  { label: "Businesses", href: "#businesses" },
  { label: "Rules", href: "#rules" },
  { label: "Proof", href: PROOF_URL },
];
const SECTIONS = LINKS.filter((l) => l.href.startsWith("#")).map((l) => l.href.slice(1));

/** Height of the floating bar plus its 12 px gap from the top: the hero counts as gone once it is above this line. */
const BAR_LINE = 72;

/** Whether the hero has scrolled away, and which section is in the middle of the screen. */
function useNavState() {
  const [past, setPast] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    const hero = document.getElementById("top");
    const heroWatch = new IntersectionObserver(([entry]) => setPast(!entry.isIntersecting), {
      rootMargin: `-${BAR_LINE}px 0px 0px 0px`,
    });
    if (hero) heroWatch.observe(hero);
    // A section is active while it crosses a thin band in the middle of the viewport.
    const sectionWatch = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setActive(e.target.id);
          else setActive((current) => (current === e.target.id ? null : current));
        }
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    for (const id of SECTIONS) {
      const el = document.getElementById(id);
      if (el) sectionWatch.observe(el);
    }
    return () => {
      heroWatch.disconnect();
      sectionWatch.disconnect();
    };
  }, []);
  return { past, active };
}

/**
 * The navigation (design: Landing nav over the hero, and NavStates for the scrolled bar). Over the sky it is clear
 * with white text and scrolls away with the hero. Once the hero has gone, a frosted glass bar floats 12 px from the top
 * (1200 px wide on desktop, the page width less 16 px on tablet and 10 px on a phone), crossfading in over 200 ms;
 * the link of the section in view is text-primary. On a phone only the wordmark and Open app remain (no menu).
 */
export function Nav() {
  const { past, active } = useNavState();
  return (
    <header>
      {/* Over the hero: clear, white text, part of the page. */}
      <nav
        aria-label="Main"
        aria-hidden={past || undefined}
        inert={past}
        className={cn(
          "absolute inset-x-0 top-0 z-40 mx-auto flex h-[84px] max-w-[1440px] items-center justify-between px-4 transition-opacity duration-200 ease-out md:h-[100px] md:px-8 xl:px-14",
          past && "opacity-0",
        )}
      >
        <a href="#top" className="rounded-sm text-white" aria-label="Qredit, back to the top">
          <Wordmark art={LOGO_ART} className="h-[22px] w-auto" />
        </a>
        <ul className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-9 md:flex">
          {LINKS.map((l) => (
            <li key={l.label}>
              <a href={l.href} className="text-sm font-medium text-white/90 transition-colors hover:text-white">
                {l.label}
              </a>
            </li>
          ))}
        </ul>
        <LinkButton href={appUrl()} className="h-10 px-4 text-sm md:h-11 md:px-5 md:text-[15px]">
          Open app
        </LinkButton>
      </nav>

      {/* Past the hero: the floating glass bar. */}
      <nav
        aria-label="Main"
        aria-hidden={!past || undefined}
        inert={!past}
        className={cn(
          "fixed inset-x-2.5 top-3 z-40 mx-auto flex h-[60px] max-w-[1200px] items-center justify-between rounded-full bg-[#fdfdfccc] pr-2.5 pl-[22px] shadow-[0_12px_32px_rgba(11,42,74,0.12)] ring-1 ring-white/90 backdrop-blur-[24px] transition-[opacity,transform] duration-200 ease-out md:inset-x-4",
          past ? "opacity-100" : "pointer-events-none -translate-y-2 opacity-0",
        )}
      >
        <a href="#top" className="rounded-sm text-text-primary" aria-label="Qredit, back to the top">
          <Wordmark art={LOGO_ART} className="h-5 w-auto" />
        </a>
        <ul className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-8 md:flex">
          {LINKS.map((l) => {
            const current = l.href === `#${active}`;
            return (
              <li key={l.label}>
                <a
                  href={l.href}
                  aria-current={current ? "true" : undefined}
                  className={cn(
                    "text-sm font-medium transition-colors duration-200 hover:text-text-primary",
                    current ? "text-text-primary" : "text-text-secondary",
                  )}
                >
                  {l.label}
                </a>
              </li>
            );
          })}
        </ul>
        <LinkButton href={appUrl()} className="h-10 px-4 text-sm">
          Open app
        </LinkButton>
      </nav>
    </header>
  );
}
