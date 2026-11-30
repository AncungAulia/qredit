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

/** The bar lets go of the edges as soon as the page has scrolled this far. */
const DETACH_AT = 20;

/** Whether the page has scrolled off the top, and which section is in the middle of the screen. */
function useNavState() {
  const [detached, setDetached] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      setDetached(window.scrollY > DETACH_AT);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    check();
    window.addEventListener("scroll", onScroll, { passive: true });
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
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      sectionWatch.disconnect();
    };
  }, []);
  return { detached, active };
}

/**
 * One navigation bar, fixed to the viewport, that changes shape (as on the FindIT site). At the top of the page it is
 * clear and full width with white text over the sky. As soon as the page scrolls it lets go of the edges: it draws in
 * from both sides, drops 12 px from the top, shrinks to 60 px and rounds into the floating glass pill of the
 * NavStates design (1200 px wide on desktop, the page less 16 or 10 px on tablet and phone), all in one 300 ms ease;
 * its text turns dark and the link of the section in view is text-primary. On a phone only the wordmark and Open app
 * remain (no menu).
 */
export function Nav() {
  const { detached, active } = useNavState();
  return (
    <header>
      <nav
        aria-label="Main"
        data-detached={detached || undefined}
        className={cn(
          "fixed left-1/2 z-40 flex -translate-x-1/2 items-center justify-between",
          "transition-[top,width,height,padding,border-radius,background-color,box-shadow] duration-300 ease-[var(--ease-out)]",
          detached
            ? "top-3 h-[60px] w-[min(calc(100%-20px),1200px)] rounded-[30px] bg-[#fdfdfccc] pr-2.5 pl-[22px] shadow-[0_12px_32px_rgba(11,42,74,0.12),inset_0_0_0_1px_rgba(255,255,255,0.9)] backdrop-blur-[24px] md:w-[min(calc(100%-32px),1200px)]"
            : "top-0 h-[84px] w-[min(100%,1440px)] rounded-none bg-transparent px-4 shadow-none md:h-[100px] md:px-8 xl:px-14",
        )}
      >
        <a
          href="#top"
          className={cn("rounded-sm transition-colors duration-300", detached ? "text-text-primary" : "text-white")}
          aria-label="Qredit, back to the top"
        >
          <Wordmark art={LOGO_ART} className={cn("w-auto transition-[height] duration-300", detached ? "h-5" : "h-[22px]")} />
        </a>
        <ul
          className={cn(
            "absolute left-1/2 hidden -translate-x-1/2 items-center transition-[gap] duration-300 md:flex",
            detached ? "gap-8" : "gap-9",
          )}
        >
          {LINKS.map((l) => {
            const current = detached && l.href === `#${active}`;
            return (
              <li key={l.label}>
                <a
                  href={l.href}
                  aria-current={current ? "true" : undefined}
                  className={cn(
                    "text-sm font-medium transition-colors duration-300",
                    !detached && "text-white/90 hover:text-white",
                    detached && (current ? "text-text-primary" : "text-text-secondary hover:text-text-primary"),
                  )}
                >
                  {l.label}
                </a>
              </li>
            );
          })}
        </ul>
        <LinkButton
          href={appUrl()}
          className={cn("px-4 text-sm transition-[height,background-color,transform] duration-300", detached ? "h-10" : "h-10 md:h-11 md:px-5 md:text-[15px]")}
        >
          Open app
        </LinkButton>
      </nav>
    </header>
  );
}
