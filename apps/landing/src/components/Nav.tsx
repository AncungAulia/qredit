"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { LOGO_ART } from "@/config/wordmark";
import { appUrl, PROOF_URL } from "@/config/site";
import { LinkButton } from "@/components/LinkButton";
import { Wordmark } from "@/components/Wordmark";
import { linkTarget } from "@/lib/links";
import { cn } from "@/lib/utils";

const LINKS = [
  { label: "How it works", href: "#how" },
  { label: "Businesses", href: "#businesses" },
  { label: "Rules", href: "#rules" },
  { label: "Proof", href: PROOF_URL },
];
const SECTIONS = LINKS.filter((l) => l.href.startsWith("#")).map((l) => l.href.slice(1));

/** Timing when the bar lets go of the edges (scrolling down): quick, on a soft ease. */
const LET_GO = {
  "--nav-shape-time": "400ms",
  "--nav-shape-ease": "cubic-bezier(0.32, 0.72, 0, 1)",
  "--nav-fade-time": "300ms",
  "--nav-fade-ease": "ease-out",
} as CSSProperties;
/** Timing when it settles back at the top: slower, and every part on the same curve, so they finish together. */
const SETTLE = {
  "--nav-shape-time": "500ms",
  "--nav-shape-ease": "cubic-bezier(0.65, 0, 0.35, 1)",
  "--nav-fade-time": "500ms",
  "--nav-fade-ease": "cubic-bezier(0.65, 0, 0.35, 1)",
} as CSSProperties;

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
 * from both sides and settles 12 px from the top as the floating pill of the NavStates design (1200 px wide on
 * desktop, the page less 16 or 10 px on tablet and phone).
 *
 * Only the shape moves (top, width and padding); the logo, links and button keep their size, so nothing swells.
 * Going down it lets go quickly (400 ms on a soft ease, the glass fading in over 300 ms). Coming back to the top it
 * settles slower and as one: shape, glass and text colour all share 500 ms on an ease-in-out, so the glass fades away
 * while the pill widens instead of vanishing ahead of it. The glass (white, blur, edge and shadow) is a layer of its own that is always there and only fades
 * in, so it never flashes on in one frame. The text colour eases from white to dark, and the link of the section in
 * view is text-primary. On a phone only the wordmark and Open app remain (no menu).
 */
export function Nav() {
  const { detached, active } = useNavState();
  return (
    <header>
      <nav
        aria-label="Main"
        data-detached={detached || undefined}
        style={detached ? LET_GO : SETTLE}
        className={cn(
          "fixed left-1/2 z-40 flex h-16 -translate-x-1/2 items-center justify-between",
          "transition-[top,width,padding] duration-(--nav-shape-time) ease-(--nav-shape-ease)",
          detached
            ? "top-3 w-[min(calc(100%-20px),1200px)] pr-2.5 pl-[22px] md:w-[min(calc(100%-32px),1200px)]"
            : "top-[18px] w-[min(100%,1440px)] px-4 md:px-8 xl:px-14",
        )}
      >
        {/* The glass: always in place behind the bar, it only fades, so it never switches on in a single frame. */}
        <span
          aria-hidden
          className={cn(
            "absolute inset-0 -z-10 rounded-full bg-[#fdfdfccc] shadow-[0_12px_32px_rgba(11,42,74,0.12)] ring-1 ring-white/90 backdrop-blur-[24px]",
            "transition-opacity duration-(--nav-fade-time) ease-(--nav-fade-ease)",
            detached ? "opacity-100" : "opacity-0",
          )}
        />
        <a
          href="#top"
          className={cn("rounded-sm transition-colors duration-(--nav-fade-time) ease-(--nav-fade-ease)", detached ? "text-text-primary" : "text-white")}
          aria-label="Qredit, back to the top"
        >
          <Wordmark art={LOGO_ART} className="h-[22px] w-auto" />
        </a>
        <ul className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-9 md:flex">
          {LINKS.map((l) => {
            const current = detached && l.href === `#${active}`;
            return (
              <li key={l.label}>
                <a
                  href={l.href}
                  {...linkTarget(l.href)}
                  aria-current={current ? "true" : undefined}
                  className={cn(
                    "text-sm font-medium transition-colors duration-(--nav-fade-time) ease-(--nav-fade-ease)",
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
        <LinkButton href={appUrl()} className="h-10 px-4 text-sm md:h-11 md:px-5 md:text-[15px]">
          Open app
        </LinkButton>
      </nav>
    </header>
  );
}
